/**
 * A fragment of wikitext as plain text: comments and references removed,
 * list templates reduced to their items and every other template removed,
 * links reduced to their labels, bold and italic markers dropped, line breaks
 * and whitespace runs as single spaces.
 *
 * Each step is a forward scan. The regexes these replace, such as
 * /<!--[\s\S]*?-->/ and /\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/, were retried from
 * every opener in text that never closed one, which took time quadratic in
 * its length; `refract field` passes values read from wiki revisions here.
 */
export function sanitizeWikitext(value: string): string {
  const withoutMarkup = replaceExternalLinks(
    replaceWikilinks(removeTemplates(expandListTemplates(removeRefTags(removeComments(value, " "), " ")), " ")),
  );
  return withoutMarkup
    .replaceAll("'''", "")
    .replaceAll("''", "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^· /, "");
}

/**
 * Templates whose arguments are the words a reader sees, one list item each.
 * plainlist and flatlist take one argument holding a "*" list. Matched by
 * name without regard to case, with "_" as a space.
 */
const LIST_TEMPLATES = new Set([
  "blist",
  "bulleted list",
  "ubl",
  "ubil",
  "unbulleted list",
  "plainlist",
  "plain list",
  "flatlist",
  "hlist",
]);

/** Longer than any name in LIST_TEMPLATES or "nowrap", so a template's name is read in bounded time. */
const LONGEST_KEPT_NAME = 24;

/** Lists nested deeper than this are left to removeTemplates, so no input can exhaust the call stack. */
const DEEPEST_LIST = 16;

/**
 * Each list template replaced by its items, each after " · ", and each
 * {{nowrap|…}} by its text. Removing them with every other template, as
 * removeTemplates does, emptied an infobox value such as
 * "Ongoing<br>{{blist|Strait of Hormuz crisis|…}}" down to "Ongoing", so an
 * item added or removed read as a change to markup alone.
 *
 * Named arguments, such as class= and style=, set layout and are dropped: an
 * argument is named when it has an "=" outside the templates and links inside
 * it, as MediaWiki reads it. Within an argument, each line is an item, with
 * its "*" or "#" markers removed. Every other template is left as it stands,
 * for removeTemplates. Braces are paired in one scan, so each template's text
 * is read once however deeply lists nest, and pairing follows removeTemplates:
 * an opener that never closes, and a closer with no opener, stay as text.
 * Lists nested more than DEEPEST_LIST deep are removed, as they were before.
 */
function expandListTemplates(text: string): string {
  if (!text.includes("{{")) return text;
  const closeOf = new Map<number, number>();
  const openers: number[] = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === "{" && text[i + 1] === "{") {
      openers.push(i);
      i++;
    } else if (text[i] === "}" && text[i + 1] === "}" && openers.length > 0) {
      closeOf.set(openers.pop() as number, i);
      i++;
    }
  }

  type Arg = { from: number; to: number; named: boolean; lines: number[] };

  // The template's top-level arguments, from just after its "{{" to its "}}".
  const splitArgs = (from: number, to: number): Arg[] => {
    const args: Arg[] = [];
    let current: Arg = { from, to, named: false, lines: [] };
    let links = 0;
    for (let i = from; i < to; i++) {
      const close = text[i] === "{" && text[i + 1] === "{" ? closeOf.get(i) : undefined;
      if (close !== undefined) {
        i = close + 1;
      } else if (text[i] === "[" && text[i + 1] === "[") {
        links++;
        i++;
      } else if (text[i] === "]" && text[i + 1] === "]" && links > 0) {
        links--;
        i++;
      } else if (links === 0 && text[i] === "|") {
        current.to = i;
        args.push(current);
        current = { from: i + 1, to, named: false, lines: [] };
      } else if (links === 0 && text[i] === "=") {
        current.named = true;
      } else if (links === 0 && text[i] === "\n") {
        current.lines.push(i);
      }
    }
    args.push(current);
    return args;
  };

  const expand = (from: number, to: number, depth: number): string | undefined => {
    if (depth > DEEPEST_LIST) return undefined;
    let nameEnd = from;
    while (nameEnd < to && text[nameEnd] !== "|" && nameEnd - from <= LONGEST_KEPT_NAME) nameEnd++;
    if (nameEnd - from > LONGEST_KEPT_NAME) return undefined;
    const name = text.slice(from, nameEnd).replaceAll("_", " ").replace(/\s+/g, " ").trim().toLowerCase();
    const isList = LIST_TEMPLATES.has(name);
    if (!isList && name !== "nowrap") return undefined;
    const positional = splitArgs(from, to)
      .slice(1)
      .filter((arg) => !arg.named);
    if (!isList) return positional[0] ? render(positional[0].from, positional[0].to, depth) : " ";
    const items: string[] = [];
    for (const arg of positional) {
      let start = arg.from;
      for (const end of [...arg.lines, arg.to]) {
        // A list nested as the item brings its own leading separator.
        const item = render(start, end, depth)
          .replace(/^\s*[*#]+/, "")
          .trim()
          .replace(/^· /, "");
        if (item) items.push(item);
        start = end + 1;
      }
    }
    return `${items.map((item) => ` · ${item}`).join("")} `;
  };

  const render = (from: number, to: number, depth: number): string => {
    let out = "";
    let at = from;
    for (let i = from; i < to - 1; i++) {
      const close = text[i] === "{" && text[i + 1] === "{" ? closeOf.get(i) : undefined;
      if (close === undefined) continue;
      const expanded = expand(i + 2, close, depth + 1);
      if (expanded !== undefined) {
        out += text.slice(at, i) + expanded;
        at = close + 2;
      }
      i = close + 1;
    }
    return out + text.slice(at, to);
  };

  return render(0, text.length, 0);
}

/** Remove each `<!-- … -->`, putting `replacement` where it stood; an opener with no `-->` after it stays. */
export function removeComments(text: string, replacement: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const open = text.indexOf("<!--", at);
    if (open < 0) break;
    const close = text.indexOf("-->", open + 4);
    if (close < 0) break;
    out += text.slice(at, open) + replacement;
    at = close + 3;
  }
  return out + text.slice(at);
}

/** The next index at or after `from` where `needle`, lowercase ASCII, starts in `text` in any case. */
function indexOfIgnoreCase(text: string, needle: string, from: number): number {
  const first = needle[0];
  for (let i = text.indexOf(first, from); i >= 0; i = text.indexOf(first, i + 1)) {
    if (text.slice(i, i + needle.length).toLowerCase() === needle) return i;
  }
  return -1;
}

/**
 * Remove each `<ref …>…</ref>` whose opening tag has no "/", and each
 * self-closing `<ref …/>`, as /<ref[^>/]*?>[\s\S]*?<\/ref>/gi and
 * /<ref[^>]*\/>/gi did, in any case.
 */
function removeRefTags(text: string, replacement: string): string {
  let out = "";
  let at = 0;
  let from = 0;
  // Cached across openers, so no stretch of text is searched twice: the ">"
  // ending the current tag, the last "/" before it, and the next "</ref>"
  // (-1 once none is left).
  let gt = -1;
  let lastSlash = -1;
  let closeRef = -2;
  for (;;) {
    const open = indexOfIgnoreCase(text, "<ref", from);
    if (open < 0) break;
    if (gt < open + 4) {
      gt = text.indexOf(">", open + 4);
      if (gt < 0) break;
      lastSlash = -1;
      for (let k = gt - 1; k >= open + 4; k--) {
        if (text[k] === "/") {
          lastSlash = k;
          break;
        }
      }
    }
    let end = -1;
    if (gt - 1 >= open + 4 && text[gt - 1] === "/") end = gt + 1;
    else if (lastSlash < open + 4) {
      if (closeRef !== -1 && closeRef < gt + 1) closeRef = indexOfIgnoreCase(text, "</ref>", gt + 1);
      if (closeRef >= 0) end = closeRef + 6;
    }
    if (end < 0) {
      from = open + 4;
      continue;
    }
    out += text.slice(at, open) + replacement;
    at = from = end;
  }
  return out + text.slice(at);
}

/**
 * `[[target|label]]` as its label and `[[target]]` as its target, as
 * /\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g did: the link runs to its first "]",
 * which must be followed by another, and the label is what follows the first
 * "|" unless nothing does.
 */
function replaceWikilinks(text: string): string {
  let out = "";
  let at = 0;
  let close = -1;
  for (let open = text.indexOf("[[", 0); open >= 0; open = text.indexOf("[[", open + 1)) {
    if (open < at) continue;
    // Every opener before the same "]" shares it, so it is found once for all of them.
    if (close < open + 2) close = text.indexOf("]", open + 2);
    if (close < 0) break;
    if (close === open + 2 || text[close + 1] !== "]") continue;
    const inner = text.slice(open + 2, close);
    const pipe = inner.indexOf("|");
    out += text.slice(at, open) + (pipe >= 0 && pipe < inner.length - 1 ? inner.slice(pipe + 1) : inner);
    at = close + 2;
    open = close + 1;
  }
  return out + text.slice(at);
}

/**
 * `[https://… label]` as its label, as /\[https?:\/\/[^\s\]]+\s*([^\]]*)\]/g
 * did: the URL runs to the first whitespace and the label from there to the
 * first "]".
 */
function replaceExternalLinks(text: string): string {
  let out = "";
  let at = 0;
  let close = -1;
  for (let open = text.indexOf("[http", 0); open >= 0; open = text.indexOf("[http", open + 1)) {
    if (open < at) continue;
    const scheme = text.startsWith("[https://", open) ? 9 : text.startsWith("[http://", open) ? 8 : 0;
    if (!scheme) continue;
    const urlStart = open + scheme;
    if (close < urlStart) close = text.indexOf("]", urlStart);
    if (close < 0) break;
    // Checked before slicing: openers that share a "]" would otherwise copy the same text again and again.
    if (close === urlStart || /\s/.test(text[urlStart])) continue;
    const body = text.slice(urlStart, close);
    let urlEnd = 0;
    while (urlEnd < body.length && !/\s/.test(body[urlEnd])) urlEnd++;
    let labelStart = urlEnd;
    while (labelStart < body.length && /\s/.test(body[labelStart])) labelStart++;
    out += text.slice(at, open) + body.slice(labelStart);
    at = close + 1;
    open = close;
  }
  return out + text.slice(at);
}

/**
 * Remove every balanced `{{…}}`, nested ones included, putting `replacement`
 * where each outermost one stood.
 *
 * One pass of /\{\{[^{}]*?\}\}/ removed only templates with none inside them,
 * so a template that held another kept its own braces and parameters: an
 * infobox with a {{start date}} in it came through whole as prose, and its
 * "| result = …" lines became sentences. Repeating the regex until nothing
 * changes would take one pass per level of nesting. This is one scan: each
 * "{{" marks where the output stood, and its matching "}}" cuts the output
 * back to that mark. An opener that never closes, and a closer with no opener,
 * stay as text, with any balanced templates inside them still removed.
 */
export function removeTemplates(text: string, replacement: string): string {
  if (!text.includes("{{")) return text;
  // Chunks of output; a mark is how many chunks stood before its "{{", so
  // cutting back is setting the array's length, and each chunk is written once.
  const parts: string[] = [];
  const marks: number[] = [];
  let from = 0;
  let nextOpen = text.indexOf("{{");
  let nextClose = text.indexOf("}}");
  while (nextOpen >= 0 || (marks.length > 0 && nextClose >= 0)) {
    if (nextOpen >= 0 && (nextClose < 0 || nextOpen < nextClose)) {
      if (nextOpen > from) parts.push(text.slice(from, nextOpen));
      marks.push(parts.length);
      parts.push("{{");
      const pos = nextOpen + 2;
      nextOpen = text.indexOf("{{", pos);
      if (nextClose >= 0 && nextClose < pos) nextClose = text.indexOf("}}", pos);
      from = pos;
    } else if (marks.length === 0) {
      // A closer with no opener is ordinary text; skip it without copying.
      const pos = nextClose + 2;
      nextClose = text.indexOf("}}", pos);
      if (nextOpen >= 0 && nextOpen < pos) nextOpen = text.indexOf("{{", pos);
    } else {
      if (nextClose > from) parts.push(text.slice(from, nextClose));
      parts.length = marks.pop() as number;
      if (replacement) parts.push(replacement);
      const pos = nextClose + 2;
      nextClose = text.indexOf("}}", pos);
      if (nextOpen >= 0 && nextOpen < pos) nextOpen = text.indexOf("{{", pos);
      from = pos;
    }
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts.join("");
}

/**
 * The names a wiki gives its category namespace: the canonical English one,
 * which every wiki accepts, then the local names of the editions Refract is
 * tested against. Matched without regard to case. To cover another edition,
 * add the name its wiki uses.
 */
const CATEGORY_NAMESPACE_NAMES: readonly string[] = [
  "Category",
  "Kategorie", // German
  "Catégorie", // French
  "カテゴリ", // Japanese
];

const CATEGORY_TAG_OPENER = new RegExp(`\\[\\[\\s*(?:${CATEGORY_NAMESPACE_NAMES.join("|")})\\s*:`, "giu");
const INTERLANGUAGE_OPENER = /\[\[[a-z][a-z0-9_-]*:/g;

/**
 * The names a wiki gives its file namespace, as CATEGORY_NAMESPACE_NAMES does
 * for categories: the canonical "File" and its old alias "Image", which every
 * wiki accepts, then local names. To cover another edition, add its names.
 */
const FILE_NAMESPACE_NAMES: readonly string[] = [
  "File",
  "Image",
  "Datei", // German
  "Bild", // German, old alias
  "Fichier", // French
  "Archivo", // Spanish
  "Imagen", // Spanish, old alias
  "ファイル", // Japanese
  "画像", // Japanese, old alias
];

const FILE_LINK_OPENER = new RegExp(`^\\[\\[\\s*(?:${FILE_NAMESPACE_NAMES.join("|")})\\s*:`, "iu");

/**
 * Remove each embedded file, `[[File:X.svg|thumb|caption]]`, whole: its
 * options and caption, links inside the caption included.
 *
 * The link patterns in stripMarkup read a link as running to its first "]",
 * so a caption holding a link was cut short there: "[[Datei:A.svg|mini|Das A im
 * Kreis: ein [[Anarchistische Symbolik|Symbol]]]]" became the prose line
 * "mini|Das A im Kreis: ein [[Anarchistische Symbolik|Symbol]]", and the
 * caption of every image in a lead joined it. Brackets are paired in one scan,
 * as expandListTemplates pairs braces, so nested captions take linear time. A
 * file link that never closes stays as text. A visible link to a file page,
 * `[[:File:X.svg]]`, has a leading colon and stays, as [[:Category:X]] does.
 */
function removeFileLinks(text: string): string {
  if (!text.includes("[[")) return text;
  const openers: number[] = [];
  const ranges: Array<[number, number]> = [];
  let nextOpen = text.indexOf("[[");
  let nextClose = text.indexOf("]]");
  while (nextOpen >= 0 || nextClose >= 0) {
    if (nextOpen >= 0 && (nextClose < 0 || nextOpen < nextClose)) {
      openers.push(nextOpen);
      const pos = nextOpen + 2;
      nextOpen = text.indexOf("[[", pos);
      if (nextClose >= 0 && nextClose < pos) nextClose = text.indexOf("]]", pos);
    } else if (openers.length > 0) {
      const start = openers.pop() as number;
      const colon = text.indexOf(":", start + 2);
      if (colon >= 0 && colon < start + 24 && FILE_LINK_OPENER.test(text.slice(start, start + 24))) {
        ranges.push([start, nextClose]);
      }
      const pos = nextClose + 2;
      nextClose = text.indexOf("]]", pos);
      if (nextOpen >= 0 && nextOpen < pos) nextOpen = text.indexOf("[[", pos);
    } else {
      // An unmatched closer advances by one character, so overlapping "]]]"
      // is scanned as the original loop scanned it.
      const pos = nextClose + 1;
      nextClose = text.indexOf("]]", pos);
      if (nextOpen >= 0 && nextOpen < pos) nextOpen = text.indexOf("[[", pos);
    }
  }
  if (ranges.length === 0) return text;
  if (ranges.length > 1) ranges.sort((a, b) => a[0] - b[0]);
  let out = "";
  let at = 0;
  for (let r = 0; r < ranges.length; r++) {
    const [open, close] = ranges[r];
    if (open < at) continue;
    out += text.slice(at, open);
    at = close + 2;
  }
  return out + text.slice(at);
}

/** What a tag holds between "<" and ">": "/" or not, a name, and attributes or a closing "/". */
const TAG_SHAPE = /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*|\/)?$/;

/**
 * Remove each HTML or extension tag, such as `<br />`, `<span class="x">` or
 * `</sup>`: "<", an optional "/", a letter, and no "<" before the closing ">".
 *
 * /<[^>]+>/ read any "<" as a tag and deleted the text up to the next ">".
 * English Wikipedia's Pluto infobox ends `| flattening = <1%<ref … />` and
 * `}}`, and no ">" comes after the reference until the "Name" section, so the
 * pattern deleted the infobox's closing braces and the whole lead with them;
 * the infobox, left unclosed, came through as prose. A "<" not followed by a
 * letter, as in "<1%" or "a < b", is text, as it is to MediaWiki.
 *
 * Removing a tag can join the text either side into another, as
 * "<scr<b>ipt>" becomes "<script>", so the output is scanned as it is
 * written: each "<" no ">" has followed waits on a stack, and at each ">" the
 * text since the latest of them is removed if it is a tag. The output is what
 * removing tags until none is left would give, in one linear pass.
 */
function removeHtmlTags(text: string): string {
  let nextLt = text.indexOf("<");
  if (nextLt < 0) return text;
  let nextGt = text.indexOf(">");
  if (nextGt < 0) return text;

  const parts: string[] = [];
  const opens: number[] = [];
  let from = 0;
  while (nextLt >= 0 || nextGt >= 0) {
    let index: number;
    let isLt: boolean;
    if (nextLt >= 0 && (nextGt < 0 || nextLt < nextGt)) {
      index = nextLt;
      isLt = true;
      nextLt = text.indexOf("<", index + 1);
    } else {
      index = nextGt;
      isLt = false;
      nextGt = text.indexOf(">", index + 1);
    }
    if (index > from) parts.push(text.slice(from, index));
    from = index + 1;
    if (isLt) {
      opens.push(parts.length);
      parts.push("<");
      continue;
    }
    // Nothing after the latest "<" is a "<" or ">", so each character is tested once.
    const open = opens.pop();
    if (open !== undefined && TAG_SHAPE.test(parts.slice(open).join(""))) {
      parts.length = open;
      continue;
    }
    opens.length = 0;
    parts.push(">");
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts.join("");
}

export interface SectionOffset {
  charOffset: number;
  section: string;
}

export interface StrippedWikitext {
  /** The page's prose: markup removed, and a paragraph break where each heading stood. */
  text: string;
  /**
   * Where each section's prose starts, as an offset into `text` once it is
   * lowercased and its whitespace runs are single spaces, which is the form
   * findSectionForText searches. Starts with "(lead)" at 0.
   */
  sections: SectionOffset[];
}

// Same pattern as sectionDiffer.extractSections, so a sentence's section is
// named as its section event names it. The title is matched whole and trimmed
// after: as \s*([^=]+?)\s*, the spaces on a line of "=" and spaces could be
// split between three quantifiers, which took time cubic in the line's length.
const HEADING_LINE = /^(=+)([^=]+)\1$/;

// Stands in for a heading line while the markup around it is removed. NUL
// cannot occur in a page's text, and any in the input is dropped first.
const HEADING_MARK = "\u0000";
const HEADING_MARKS = new RegExp(`${HEADING_MARK}(\\d+)${HEADING_MARK}`);

/**
 * Strip a page to prose and record where each section's prose starts in it.
 *
 * A heading is a boundary, not prose. Left in the text, "==Planetary status=="
 * opened the sentence after it; removed without a trace, the last line of one
 * section would run into the first of the next. Each heading therefore becomes
 * a paragraph break, and the offsets are taken in the stripped text: measured
 * in the wikitext, as they once were, they ran ahead of it by the markup
 * removed so far and put sentences under a later heading.
 *
 * A heading inside a comment or a template goes with it and opens no section.
 */
export function stripWikitextWithSections(wikitext: string): StrippedWikitext {
  const sections: SectionOffset[] = [];
  const blocks: string[] = [];
  let offset = 0;
  for (const { section, text } of stripWikitextSections(wikitext)) {
    sections.push({ charOffset: offset, section });
    if (!text) continue;
    blocks.push(text);
    offset += normalizeForSearch(text).length + 1;
  }
  return { text: blocks.join("\n\n"), sections };
}

/** One section of a page as prose, in the order the page gives them. */
export interface StrippedSection {
  /** The heading's text as written, trimmed; "(lead)" for the prose before the first heading. */
  section: string;
  /** 1 for the lead; otherwise the number of "=" on each side of the heading, so 2 for "== History ==". */
  level: number;
  /** The section's own prose, stripped as stripWikitext strips a page. Its subsections are entries of their own. */
  text: string;
}

/**
 * A page's prose section by section: the lead first, then one entry per
 * heading, each with the prose up to the next heading. Joined with blank
 * lines, the nonempty texts are stripWikitext's output. As there, a heading
 * inside a comment or a template goes with it and opens no section.
 */
export function stripWikitextSections(wikitext: string): StrippedSection[] {
  const headings: Array<{ section: string; level: number }> = [];
  // Pages saved before about 2004 often have Windows line ends. Left in, the "\r" after a heading's
  // closing "==" kept it from being read as a heading, so the whole page read as its lead.
  const unix = wikitext.includes("\r") ? wikitext.replace(/\r\n?/g, "\n") : wikitext;
  const cleaned = unix.includes(HEADING_MARK) ? unix.replaceAll(HEADING_MARK, "") : unix;
  let marked = cleaned;
  if (cleaned.charCodeAt(0) === 61 || cleaned.includes("\n=")) {
    const lines = cleaned.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.charCodeAt(0) !== 61) continue;
      const match = HEADING_LINE.exec(line);
      if (!match) continue;
      headings.push({ section: match[2].trim(), level: match[1].length });
      lines[i] = `${HEADING_MARK}${headings.length - 1}${HEADING_MARK}`;
    }
    if (headings.length > 0) marked = lines.join("\n");
  }

  const stripped = stripMarkup(marked);
  const block = (part: string) => part.replace(/\n{3,}/g, "\n\n").trim();
  if (headings.length === 0) {
    return [{ section: "(lead)", level: 1, text: block(stripped) }];
  }
  // split() with one capture group alternates prose and heading index.
  const parts = stripped.split(HEADING_MARKS);
  const sections: StrippedSection[] = [{ section: "(lead)", level: 1, text: block(parts[0]) }];
  for (let i = 2; i < parts.length; i += 2) sections.push({ ...headings[Number(parts[i - 1])], text: block(parts[i]) });
  return sections;
}

/** A page's prose: markup and headings removed, with a paragraph break where each heading stood. */
export function stripWikitext(wikitext: string): string {
  return stripWikitextWithSections(wikitext).text;
}

/** The prose before a page's first heading: its lead, stripped as stripWikitext strips the page. */
export function stripLead(wikitext: string): string {
  return stripWikitextSections(wikitext)[0].text;
}

/**
 * The prose of the section with this heading, its subsections included, as
 * paragraphs; null when the page has no such heading. Headings are compared
 * as a reader sees them: markup removed, without regard to case, and with "_"
 * as a space, so "Planetary_status" finds "== ''Planetary'' status ==". The
 * first matching heading wins. "(lead)" names the lead.
 */
export function stripSection(wikitext: string, heading: string): string | null {
  const key = (title: string) => sanitizeWikitext(title.replaceAll("_", " ")).toLowerCase();
  const wanted = key(heading);
  const sections = stripWikitextSections(wikitext);
  const start = sections.findIndex((s) => key(s.section) === wanted);
  if (start < 0) return null;
  // The lead has no subsections: every heading ends it.
  const { level } = sections[start];
  let end = start + 1;
  while (start > 0 && end < sections.length && sections[end].level > level) end++;
  return sections
    .slice(start, end)
    .map((s) => s.text)
    .filter(Boolean)
    .join("\n\n");
}

function normalizeForSearch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ");
}

const REF_OPENER = /<ref\b/gi;
const REF_CLOSER = /<\/ref\s*>/gi;

/** Remove each `<ref …/>`, as `/<ref\b[^>]*\/\s*>/gi` does, reading the text once however many never close. */
function removeEmptyRefs(text: string): string {
  let out = "";
  let at = 0;
  let gt = -1;
  let empty = false;
  for (const { index: open } of text.matchAll(REF_OPENER)) {
    if (open < at) continue;
    const start = open + 4;
    if (gt < start) {
      gt = text.indexOf(">", start);
      if (gt < 0) break;
      let last = gt - 1;
      while (last >= start && /\s/.test(text[last])) last--;
      empty = last >= start && text[last] === "/";
    }
    if (!empty) continue;
    out += text.slice(at, open);
    at = gt + 1;
  }
  return out + text.slice(at);
}

/** Remove each `<ref …>…</ref>`, as `/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi` does, stopping where no closing tag is left. */
function removeRefsWithText(text: string): string {
  let out = "";
  let at = 0;
  for (const { index: open } of text.matchAll(REF_OPENER)) {
    if (open < at) continue;
    const gt = text.indexOf(">", open + 4);
    if (gt < 0) break;
    REF_CLOSER.lastIndex = gt + 1;
    if (!REF_CLOSER.test(text)) break;
    out += text.slice(at, open);
    at = REF_CLOSER.lastIndex;
  }
  return out + text.slice(at);
}

/**
 * Where each link that begins with `opener` starts and ends, end exclusive. `opener` has the "g" flag and matches no
 * "]": the link runs to the first "]", which has to be the start of "]]". A pattern for the whole link would search
 * the rest of the text again from every opener that never closes; here each search picks up where the last one ended.
 */
export function* linkSpans(text: string, opener: RegExp): Generator<[number, number]> {
  let at = 0;
  let close = -1;
  for (const match of text.matchAll(opener)) {
    if (match.index < at) continue;
    const start = match.index + match[0].length;
    if (close < start) close = text.indexOf("]", start);
    if (close < 0) return;
    if (text[close + 1] !== "]") continue;
    at = close + 2;
    yield [match.index, at];
  }
}

/** The text with each link that begins with `opener` replaced, by nothing unless `replacement` is given. */
export function replaceLinks(text: string, opener: RegExp, replacement = ""): string {
  let out = "";
  let at = 0;
  for (const [open, end] of linkSpans(text, opener)) {
    out += text.slice(at, open) + replacement;
    at = end;
  }
  return out + text.slice(at);
}

/**
 * Each link as the words a reader sees: "[[page]]" as "page", then "[[page|label]]" as "label". Two passes, because
 * a link around another ends at the first "]]", and reading the plain ones first keeps what is left of the outer one
 * a link. As in linkSpans, the positions are carried from one opener to the next, so unclosed links and long runs
 * of "|" take linear time.
 */
function linksToLabels(text: string): string {
  return readLinks(
    readLinks(text, (start, pipe, close) => (close > start && (pipe < 0 || pipe > close) ? start : -1)),
    // A page name and a label are at least a character each, and either can be a "|".
    (_, pipe, close) => (pipe >= 0 && pipe < close - 1 ? pipe + 1 : -1),
    1,
  );
}

/**
 * Replace each "[[…]]" that holds no "]" by its text from where `labelStart` says the label begins; -1 leaves the
 * link as it is. `labelStart` gets where the link's text starts, the first "|" at least `skip` characters into it
 * (-1 when the page has none) and where its text ends.
 */
export function readLinks(
  text: string,
  labelStart: (start: number, pipe: number, close: number) => number,
  skip = 0,
): string {
  let out = "";
  let at = 0;
  let close = -1;
  let pipe = -2;
  for (let open = text.indexOf("[["); open >= 0; open = text.indexOf("[[", open + 1)) {
    const start = open + 2;
    if (close < start) close = text.indexOf("]", start);
    if (close < 0) break;
    if (text[close + 1] !== "]") continue;
    if (pipe !== -1 && pipe < start + skip) pipe = text.indexOf("|", start + skip);
    const label = labelStart(start, pipe, close);
    if (label < 0) continue;
    out += text.slice(at, open) + text.slice(label, close);
    at = close + 2;
    open = close + 1;
  }
  return out + text.slice(at);
}

function stripMarkup(wikitext: string): string {
  let text = wikitext;
  if (text.includes("<!--")) {
    text = removeComments(text, "");
  }
  if (text.includes("<")) {
    text = removeEmptyRefs(text);
    text = removeRefsWithText(text);
    text = removeHtmlTags(text);
  }
  if (text.includes("{{")) {
    // French Wikipedia writes an apostrophe before bold text as {{'}}, which
    // renders "'"; removed with the other templates, L{{'}}'''anarchisme'''
    // read "Lanarchisme".
    text = text.replaceAll("{{'}}", "'");
    if (text.includes(TEMPLATE_MARK)) text = text.replaceAll(TEMPLATE_MARK, "");
    text = withoutEmptiedBrackets(removeTemplates(text, TEMPLATE_MARK));
  }
  if (text.includes("[[")) {
    text = removeFileLinks(text);
  }
  // "[https://example.org Report]" reads "Report"; a bare "[https://example.org]" renders as a footnote
  // number and reads as nothing. Left in, Ceres's 2004 lead read "960 × 932 km[http://nssdc…], and".
  if (text.includes("[http")) text = replaceExternalLinks(text);
  if (text.includes("''")) {
    text = text.replace(/'''(.+?)'''/g, "$1");
    text = text.replace(/''(.+?)''/g, "$1");
  }
  if (text.includes("[[")) {
    // A category tag is page metadata, not prose. Left in, its name joined the next
    // sentence. A visible link to a category, [[:Category:X]], has its own syntax.
    text = replaceLinks(text, CATEGORY_TAG_OPENER);
    // An interlanguage link points at another edition of the wiki; its label is a
    // language code, not prose. Left in, "de:Pluto (Zwergplanet)" landed in sentence
    // events. A visible interlanguage link, [[:de:Pluto]], keeps its leading colon and
    // stays; namespaces such as [[Wikipedia:Notability]] are capitalised, not codes.
    text = replaceLinks(text, INTERLANGUAGE_OPENER);
    text = linksToLabels(text);
  }
  return decodeEntities(text);
}

// Stands in for a removed template while the brackets around it are tidied. Like HEADING_MARK, it
// cannot occur in a page's text, and any in the input is dropped first. (U+0001 and U+0002 are the
// citation tracker's reference marks, which have to come through stripping.)
const TEMPLATE_MARK = "\u0003";
const INNERMOST_BRACKET = /\(([^()]*)\)/g;
// Built from TEMPLATE_MARK, as HEADING_MARKS is from HEADING_MARK, so no control character is written in a pattern.
const ONLY_SEPARATORS = new RegExp(`^[\\s,;${TEMPLATE_MARK}]*$`);
// What follows a word with no space before it: punctuation, closing brackets and line ends.
const CLOSES_UP = /[\s,.;:!?)\]}،؛。、，]/u;
// Text ending in a space, or in a space or opening bracket, before any marks a removed bracket left.
const SPACE_BEFORE = new RegExp(`[ \\t]${TEMPLATE_MARK}*$`);
// The space at the end of text, before any marks a removed bracket left, so a second removal can take it back.
const TRAILING_SPACE = new RegExp(`[ \\t]+(${TEMPLATE_MARK}*)$`);
const NO_SPACE_AFTER = new RegExp(`[\\s([]${TEMPLATE_MARK}*$`);
const LEADING_EMPTIED = new RegExp(`^[ \\t${TEMPLATE_MARK}]*${TEMPLATE_MARK}[ \\t${TEMPLATE_MARK}]*[,;][ \\t]*`);
const TRAILING_EMPTIED = new RegExp(`[ \\t]*[,;][ \\t${TEMPLATE_MARK}]*${TEMPLATE_MARK}[ \\t${TEMPLATE_MARK}]*$`);

/**
 * Brackets as a reader sees them once the templates in them are gone. A lead's pronunciation and
 * translations are templates ("'''Fascism''' ({{IPA|…}}) is"), so removing them left "Fascism () is"
 * and "Nazism ( ; ), the common name". A bracket that held only templates and separators goes, with
 * the spaces before it; a separator left at either end of a bracket by a removed template goes too,
 * so "({{IPA|…}}; Swazi: Umbuso)" reads "(Swazi: Umbuso)". Brackets that held no template stay.
 */
function withoutEmptiedBrackets(text: string): string {
  if (!text.includes(TEMPLATE_MARK)) return text;
  // An emptied bracket leaves a mark in its place, so a bracket around it that held nothing else empties in
  // the next pass: "(({{lang|tr|…}}) {{audio|…}})" goes whole, where one pass left "( )".
  for (let pass = 0; pass < 8; pass++) {
    const next = emptyBracketsOnce(text);
    if (next === text) break;
    text = next;
  }
  return text.replaceAll(TEMPLATE_MARK, "");
}

function emptyBracketsOnce(text: string): string {
  let out = "";
  let at = 0;
  for (const match of text.matchAll(INNERMOST_BRACKET)) {
    const inner = match[1];
    if (!inner.includes(TEMPLATE_MARK)) continue;
    const start = match.index ?? 0;
    out += text.slice(at, start);
    at = start + match[0].length;
    if (ONLY_SEPARATORS.test(inner)) {
      const spaced = SPACE_BEFORE.test(out) || text[at] === " " || text[at] === "\t";
      out = out.replace(TRAILING_SPACE, "$1");
      while (text[at] === " " || text[at] === "\t") at++;
      // Keep one space where the bracket stood between spaces, unless what follows sits against the word
      // before it or the bracket opened another: "Fascism () is" reads "Fascism is", "Pluto () (symbol: ♇)"
      // reads "Pluto (symbol: ♇)", and "Nazism ( ; ), the" reads "Nazism, the".
      if (spaced && out && !NO_SPACE_AFTER.test(out) && at < text.length && !CLOSES_UP.test(text[at])) out += " ";
      out += TEMPLATE_MARK;
    } else {
      out += `(${inner.replace(LEADING_EMPTIED, "").replace(TRAILING_EMPTIED, "")})`;
    }
  }
  return out + text.slice(at);
}

/**
 * Named entities found in article prose: the typographic, mathematical and Latin-1 names editors type.
 * Spaces of any width read as a space. Others stay as written; "&times;" was among them, so Ceres's
 * lead read "960 &times; 932 km".
 */
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  ndash: "\u2013",
  mdash: "\u2014",
  minus: "\u2212",
  hellip: "\u2026",
  thinsp: " ",
  ensp: " ",
  emsp: " ",
  times: "\u00d7",
  divide: "\u00f7",
  deg: "\u00b0",
  plusmn: "\u00b1",
  middot: "\u00b7",
  bull: "\u2022",
  prime: "\u2032",
  Prime: "\u2033",
  lsquo: "\u2018",
  rsquo: "\u2019",
  sbquo: "\u201a",
  ldquo: "\u201c",
  rdquo: "\u201d",
  bdquo: "\u201e",
  laquo: "\u00ab",
  raquo: "\u00bb",
  lsaquo: "\u2039",
  rsaquo: "\u203a",
  sup1: "\u00b9",
  sup2: "\u00b2",
  sup3: "\u00b3",
  frac12: "\u00bd",
  frac14: "\u00bc",
  frac34: "\u00be",
  permil: "\u2030",
  micro: "\u00b5",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  sect: "\u00a7",
  para: "\u00b6",
  dagger: "\u2020",
  Dagger: "\u2021",
  euro: "\u20ac",
  pound: "\u00a3",
  yen: "\u00a5",
  cent: "\u00a2",
  larr: "\u2190",
  rarr: "\u2192",
  harr: "\u2194",
  uarr: "\u2191",
  darr: "\u2193",
  asymp: "\u2248",
  ne: "\u2260",
  le: "\u2264",
  ge: "\u2265",
  infin: "\u221e",
  alpha: "\u03b1",
  beta: "\u03b2",
  gamma: "\u03b3",
  delta: "\u03b4",
  pi: "\u03c0",
  mu: "\u03bc",
  sigma: "\u03c3",
  omega: "\u03c9",
  Omega: "\u03a9",
  AElig: "\u00c6",
  Aacute: "\u00c1",
  Acirc: "\u00c2",
  Agrave: "\u00c0",
  Aring: "\u00c5",
  Atilde: "\u00c3",
  Auml: "\u00c4",
  Ccedil: "\u00c7",
  ETH: "\u00d0",
  Eacute: "\u00c9",
  Ecirc: "\u00ca",
  Egrave: "\u00c8",
  Euml: "\u00cb",
  Iacute: "\u00cd",
  Icirc: "\u00ce",
  Igrave: "\u00cc",
  Iuml: "\u00cf",
  Ntilde: "\u00d1",
  Oacute: "\u00d3",
  Ocirc: "\u00d4",
  Ograve: "\u00d2",
  Oslash: "\u00d8",
  Otilde: "\u00d5",
  Ouml: "\u00d6",
  THORN: "\u00de",
  Uacute: "\u00da",
  Ucirc: "\u00db",
  Ugrave: "\u00d9",
  Uuml: "\u00dc",
  Yacute: "\u00dd",
  aacute: "\u00e1",
  acirc: "\u00e2",
  aelig: "\u00e6",
  agrave: "\u00e0",
  aring: "\u00e5",
  atilde: "\u00e3",
  auml: "\u00e4",
  ccedil: "\u00e7",
  eacute: "\u00e9",
  ecirc: "\u00ea",
  egrave: "\u00e8",
  eth: "\u00f0",
  euml: "\u00eb",
  iacute: "\u00ed",
  icirc: "\u00ee",
  igrave: "\u00ec",
  iuml: "\u00ef",
  ntilde: "\u00f1",
  oacute: "\u00f3",
  ocirc: "\u00f4",
  ograve: "\u00f2",
  oslash: "\u00f8",
  otilde: "\u00f5",
  ouml: "\u00f6",
  szlig: "\u00df",
  thorn: "\u00fe",
  uacute: "\u00fa",
  ucirc: "\u00fb",
  ugrave: "\u00f9",
  uuml: "\u00fc",
  yacute: "\u00fd",
  yuml: "\u00ff",
};

/**
 * Character references as a reader sees them: "&#945;" and "&#x3B1;" read "α", "20&nbsp;seconds" reads
 * "20 seconds". One pass, so "&amp;lt;" stays the text "&lt;". Unknown names and invalid code points stay as written.
 */
function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (whole, dec, hex, name) => {
    if (name) return NAMED_ENTITIES[name] ?? whole;
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

export interface HeadingPosition {
  position: number;
  heading: string;
}

/** Every section heading in the wikitext with its title and character position, in order. */
export function extractHeadingMap(wikitext: string): HeadingPosition[] {
  // A heading is one line that opens with "==" and, after trailing whitespace,
  // closes with "=="; its title is what lies between the runs of "=", trimmed.
  // The runs are stripped by hand rather than by /^==+\s*(.*?)\s*==+\s*$/gm,
  // whose three whitespace-matching quantifiers took time cubic in the length of
  // a line of "==" and spaces, and whose \s could join a heading across lines.
  const headings: HeadingPosition[] = [];
  for (const match of wikitext.matchAll(/^==.*$/gm)) {
    const line = match[0].trimEnd();
    if (line.length < 4 || !line.endsWith("==")) continue;
    let start = 0;
    while (line[start] === "=") start++;
    let end = line.length;
    while (end > start && line[end - 1] === "=") end--;
    headings.push({ position: match.index ?? 0, heading: line.slice(start, end).trim() });
  }
  return headings;
}

/**
 * The heading of the section that contains a character position in the wikitext, or null when it
 * is in the lead.
 */
export function deriveSectionHeading(wikitext: string, position: number): string | null {
  let selected: string | null = null;
  for (const heading of extractHeadingMap(wikitext)) {
    if (heading.position > position) break;
    selected = heading.heading;
  }
  return selected;
}

/**
 * How often the phrases occur in the wikitext, case-insensitively: the total count and how many
 * phrases occur at all.
 */
export function countKeywordMentions(
  wikitext: string,
  phrases: string[],
): { totalMentions: number; matchedPhrases: number } {
  const lowered = wikitext.toLowerCase();
  let totalMentions = 0;
  let matchedPhrases = 0;
  for (const phrase of phrases) {
    const normalized = phrase.trim().toLowerCase();
    if (!normalized) continue;
    let count = 0;
    let fromIndex = 0;
    while (fromIndex < lowered.length) {
      const idx = lowered.indexOf(normalized, fromIndex);
      if (idx === -1) break;
      count++;
      fromIndex = idx + normalized.length;
    }
    totalMentions += count;
    if (count > 0) matchedPhrases += 1;
  }
  return { totalMentions, matchedPhrases };
}

/**
 * The wikitext around the first phrase found, case-insensitively, up to radius characters each
 * side; null when none is found.
 */
export function extractAnchorSnippet(wikitext: string, phrases: string[], radius = 200): string | null {
  const lowered = wikitext.toLowerCase();
  for (const phrase of phrases) {
    const normalized = phrase.trim().toLowerCase();
    if (!normalized) continue;
    const idx = lowered.indexOf(normalized);
    if (idx === -1) continue;
    const start = Math.max(0, idx - radius);
    const end = Math.min(wikitext.length, idx + normalized.length + radius);
    return wikitext.slice(start, end).trim();
  }
  return null;
}

/**
 * The section a piece of plain text sits in: its heading, or "(lead)" before
 * the first heading and when the text is not found. Pass the page's stripped
 * text and its buildSectionCharMap to locate many sentences on one revision
 * without re-stripping it each time.
 */
export function findSectionForText(
  wikitext: string,
  plainText: string,
  preStripped?: string,
  sectionCharMap?: SectionOffset[],
): string {
  const page = preStripped !== undefined && sectionCharMap ? undefined : stripWikitextWithSections(wikitext);
  return sectionLocator({ text: preStripped ?? page?.text ?? "", sections: sectionCharMap ?? page?.sections ?? [] })(
    plainText,
  );
}

/**
 * findSectionForText for many pieces of text on one stripped page. The page is
 * put into its searched form (lowercased, whitespace runs single spaces) on the
 * first lookup and kept. findSectionForText does that on every call, so naming
 * the section of each of a blanked page's 2,000 sentences normalized the whole
 * page 2,000 times, which was most of the time an analysis of such a history took.
 */
export function sectionLocator(page: StrippedWikitext): (plainText: string) => string {
  let searched: string | undefined;
  return (plainText) => {
    searched ??= normalizeForSearch(page.text);
    const targetIdx = searched.indexOf(normalizeForSearch(plainText).trim());

    if (targetIdx < 0) return "(lead)";

    for (let i = page.sections.length - 1; i >= 0; i--) {
      if (page.sections[i].charOffset <= targetIdx) return page.sections[i].section;
    }
    return "(lead)";
  };
}

/**
 * Where each section's prose starts in the page's stripped text, starting with
 * "(lead)" at 0. The offsets are the ones findSectionForText compares against:
 * see StrippedWikitext.sections.
 */
export function buildSectionCharMap(wikitext: string): SectionOffset[] {
  return stripWikitextWithSections(wikitext).sections;
}
