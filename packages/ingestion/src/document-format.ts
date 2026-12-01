/**
 * Documents that are not wikitext, put in the form the analyzers read.
 *
 * The analyzers read wikitext: a section starts at a line of `== Heading ==`,
 * and a list item at `* `. A rendered page or a Markdown file read as it is
 * gives them tags and `##` marks to treat as prose, so its sentence events
 * quote markup and every change lands in the lead. `normalizeDocument` writes
 * the document's headings as wikitext headings and its list items as wikitext
 * list items, and drops what a reader does not see.
 *
 * The output is a function of the input alone: no clock, locale or network,
 * so a document normalizes to the same bytes on every run and machine. Link
 * targets are not kept, only link text; a document's references, if it marks
 * any, are not recognized as citations.
 */

/** How a document's text is marked up. */
export type DocumentFormat = "wikitext" | "html" | "markdown" | "text";

/**
 * The format a file's name says it is in, ignoring a trailing `.gz`: `.html`,
 * `.htm`, `.xhtml` are HTML; `.md`, `.markdown` Markdown; `.txt`, `.text`
 * plain text; anything else, `.wiki` included, is read as wikitext, unchanged.
 */
export function documentFormatOf(path: string): DocumentFormat {
  const name = path.toLowerCase().replace(/\.gz$/, "");
  if (/\.(x?html?)$/.test(name)) return "html";
  if (/\.(md|markdown|mdown|mkd)$/.test(name)) return "markdown";
  if (/\.(txt|text)$/.test(name)) return "text";
  return "wikitext";
}

/** A document's text in the form the analyzers read. Wikitext and plain text keep their content. */
export function normalizeDocument(content: string, format: DocumentFormat): string {
  // One line ending and no byte-order mark, whatever machine wrote the file.
  const text = content.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  switch (format) {
    case "html":
      return tidy(htmlToWikitext(text));
    case "markdown":
      return tidy(markdownToWikitext(text));
    default:
      return text;
  }
}

/** A heading line the analyzers recognize: `=` marks either side, no `=` inside. */
function heading(level: number, title: string): string {
  // A heading names its section and is never read as prose, so it is decoded
  // whole, `&amp;` included, in this one pass.
  const clean = decodeEntities(title, false).replace(/=/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const marks = "=".repeat(Math.min(Math.max(level, 1), 6));
  return `\n\n${marks} ${clean} ${marks}\n\n`;
}

// Elements whose content a reader does not see, or that frame every page alike.
const HIDDEN = "script|style|noscript|template|svg|math|iframe|object|canvas|head|nav";
const HIDDEN_ELEMENTS = new RegExp(`<(${HIDDEN})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, "gi");
const BLOCK_TAGS =
  "p|div|section|article|main|header|footer|aside|blockquote|pre|table|thead|tbody|tfoot|ul|ol|dl|figure|figcaption|address|details|summary|form|fieldset";
const BLOCK_BOUNDARY = new RegExp(`<\\/?(?:${BLOCK_TAGS})\\b[^>]*>`, "gi");

// Removing one tag or comment can join the text around it into another, so a single pass is not
// enough: "<<b>script>" loses "<b>" and leaves "<script>", and "<!-<!---->-" leaves "<!--". Each
// removal repeats until nothing changes. Each pass shortens the text, so the loop ends.
// A comment ends at "-->" or, as HTML parsers also accept, "--!>".
const COMMENT = /<!--[\s\S]*?--!?>/g;
const TAG = /<\/?[a-zA-Z][^>]*>/g;

function removeAll(text: string, pattern: RegExp): string {
  let previous: string;
  let current = text;
  do {
    previous = current;
    current = current.replace(pattern, "");
  } while (current !== previous);
  return current;
}

// What is left of a comment that never closed: "<!-<!---->- end" loses "<!---->" and leaves an
// opener with no "-->" after it.
const COMMENT_MARK = /<!--|--!?>/g;

/** Comments, then tags, then any comment opener or closer left over, until none is left. */
function removeMarkup(text: string): string {
  let previous: string;
  let current = text;
  do {
    previous = current;
    current = removeAll(removeAll(removeAll(current, COMMENT), TAG), COMMENT_MARK);
  } while (current !== previous);
  return current;
}

function htmlToWikitext(html: string): string {
  // Decoded before the tags go: no reference decoded here makes a tag, since
  // `&lt;` and `&gt;` are kept, and the headings are then decoded the rest of
  // the way once.
  const markup = decodeEntities(removeAll(html, COMMENT))
    .replace(/<![^>]*>|<\?[^>]*>/g, "")
    .replace(HIDDEN_ELEMENTS, "")
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_match, level: string, inner: string) =>
      heading(Number(level), stripTags(inner)),
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<hr\b[^>]*>/gi, "\n\n")
    .replace(/<li\b[^>]*>/gi, "\n* ")
    .replace(/<(?:dt|dd|tr)\b[^>]*>/gi, "\n")
    .replace(/<\/(?:td|th)\s*>/gi, " ")
    .replace(BLOCK_BOUNDARY, "\n\n");
  return removeMarkup(markup);
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, " ");
}

// Named references decoded here. `&amp;`, `&lt;` and `&gt;` are left for the
// analyzers, which decode them once: decoded here, "&amp;lt;ref&amp;gt;" in a
// page's text would reach them as a <ref> tag.
const NAMED: Record<string, string> = {
  nbsp: " ",
  quot: '"',
  apos: "'",
  ndash: "–",
  mdash: "—",
  minus: "−",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  middot: "·",
  bull: "•",
  deg: "°",
  copy: "©",
  reg: "®",
  trade: "™",
  sect: "§",
  para: "¶",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  times: "×",
  divide: "÷",
  plusmn: "±",
  thinsp: " ",
  shy: "",
};
const KEPT_CODE_POINTS = new Set([0x26, 0x3c, 0x3e]);

const MARKUP: Record<string, string> = { amp: "&", lt: "<", gt: ">" };

/** Character references decoded in one pass; with `keepMarkup`, those for `&`, `<` and `>` stay as written. */
function decodeEntities(text: string, keepMarkup = true): string {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (ref: string, body: string) => {
    if (body[0] !== "#") return NAMED[body] ?? (keepMarkup ? undefined : MARKUP[body]) ?? ref;
    const code =
      body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    if (!Number.isInteger(code) || code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ref;
    return keepMarkup && KEPT_CODE_POINTS.has(code) ? ref : String.fromCodePoint(code);
  });
}

function markdownToWikitext(markdown: string): string {
  const lines = markdown.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n");
  const out: string[] = [];
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (fenceMark && fenceMark[0] === fence[0] && fenceMark.length >= fence.length) fence = undefined;
      else out.push(line);
      continue;
    }
    if (fenceMark) {
      fence = fenceMark;
      continue;
    }
    const atx = line.match(/^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (atx) {
      out.push(heading(atx[1].length, inline(atx[2])));
      continue;
    }
    const next = lines[i + 1];
    if (line.trim() && next !== undefined && /^ {0,3}(=+|-+)\s*$/.test(next) && !/^\s*([-*+]|\d+[.)])\s/.test(line)) {
      out.push(heading(next.trim()[0] === "=" ? 1 : 2, inline(line)));
      i++;
      continue;
    }
    if (/^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push("");
      continue;
    }
    if (/^ {0,3}\[[^\]]+\]:\s*\S+/.test(line)) continue;
    if (/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(line)) continue;
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      const depth = Math.floor(item[1].replace(/\t/g, "  ").length / 2) + 1;
      const mark = /\d/.test(item[2]) ? "#" : "*";
      out.push(`${mark.repeat(Math.min(depth, 6))} ${inline(item[3])}`);
      continue;
    }
    out.push(inline(line.replace(/^ {0,3}>\s?/, "")));
  }
  return out.join("\n");
}

/** Markdown's inline marks removed, keeping the text they mark. */
function inline(text: string): string {
  return decodeEntities(
    removeMarkup(text)
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/(?<![\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1")
      .replace(/(?<![\w_])_(?=\S)([^_\n]*?\S)_(?![\w_])/g, "$1"),
  );
}

/** Each line trimmed, runs of spaces made one, and at most one blank line in a row. */
function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .concat("\n");
}
