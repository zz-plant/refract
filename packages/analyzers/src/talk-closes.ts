/**
 * How a talk-page discussion was closed, read from the talk page's wikitext at one revision: the section under a
 * heading, the closing box a closer puts at its top ({{closed rfc top}}, {{archive top}}, {{atop}} and the like),
 * the date on the closer's signature, the question the discussion opened with, and a short excerpt of the closing
 * statement. English Wikipedia's signature format. Pure: no network, no clock.
 *
 * Talk text is signed. An excerpt never carries an editor's name: the signature is cut off, user links, pings and
 * timestamps are taken out, and a sentence that still holds a name collected from the text's signatures, user links
 * or pings is dropped rather than changed, so what is quoted is the closer's own words. Nothing here judges a close.
 */

import { linkSpans, readLinks, replaceLinks } from "./wikitext-parser.js";

/** The closing box at the top of a section. */
export interface ClosingBox {
  /** The closing statement, signature included; empty when the box carries none. */
  statement: string;
  /** Where the box ends in the section. */
  end: number;
}

export interface ClosingExcerpt {
  text: string;
  /** The excerpt is part of a longer statement. */
  cut: boolean;
}

export interface ClosingExcerptOptions {
  /** Names never to quote, folded and lower-cased; by default those collected from `context`. */
  avoid?: ReadonlySet<string>;
  /** The text names are collected from when `avoid` isn't given, such as the section; by default the statement. */
  context?: string;
  /** Words quoted at most (default 50). */
  maxWords?: number;
}

/** Text folded for comparison: compatibility forms, one kind of quote and hyphen, single spaces, lower case. */
export function fold(s: string): string {
  return (
    s
      .normalize("NFKC")
      .replace(/­/g, "")
      .replace(/[‐‑]/g, "-")
      // A hyphen or en dash between letters reads as a space: "far-right" and "far right" fold alike.
      .replace(/(?<=[\p{L}\p{N}])[-–](?=[\p{L}\p{N}])/gu, " ")
      .replace(/[‘’‛]/g, "'")
      .replace(/[“”‟]/g, '"')
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
  );
}

/**
 * Bold and italic quotes and tags taken out in one pass, left to right, as `/'''?|<[^>]+>/g` would, without
 * a regular expression that reads as an HTML filter: this is a matching key, never shown.
 */
function quotesAndTagsOut(s: string): string {
  let out = "";
  let tags = true;
  let i = 0;
  while (i < s.length) {
    if (s[i] === "'" && s[i + 1] === "'") {
      i += s[i + 2] === "'" ? 3 : 2;
      continue;
    }
    if (tags && s[i] === "<") {
      const close = s.indexOf(">", i + 1);
      if (close < 0) tags = false;
      else if (close > i + 1) {
        i = close + 1;
        continue;
      }
    }
    out += s[i];
    i++;
  }
  return out;
}

/** Each link as its label, or as its page name when it has none. */
const linkLabels = (s: string) => readLinks(s, (start, pipe, close) => (pipe >= 0 && pipe < close ? pipe + 1 : start));

const headingKey = (s: string) =>
  quotesAndTagsOut(linkLabels(fold(s)))
    .replace(/[_\s]+/g, " ")
    .trim()
    .toLowerCase();

const LINE_BREAK = /[\n\r\u2028\u2029]/;

/**
 * A heading line's level and title, read as `/^(={2,6})\s*(.+?)\s*\1\s*$/` reads them, without the
 * backtracking that pattern does on long runs of spaces; null for any other line.
 */
function headingLine(line: string): { level: number; title: string } | null {
  let lead = 0;
  while (lead < 6 && line[lead] === "=") lead++;
  const body = line.trimEnd();
  for (let level = lead; level >= 2; level--) {
    if (body.length < 2 * level + 1 || !body.endsWith("=".repeat(level))) continue;
    const mid = body.slice(level, body.length - level);
    const title = mid.trim();
    if (title) {
      if (!LINE_BREAK.test(title)) return { level, title };
      continue;
    }
    for (let k = mid.length - 1; k >= 0; k--) if (!LINE_BREAK.test(mid[k])) return { level, title: mid[k] };
  }
  return null;
}

/**
 * The text under a heading (level 2 to 6), down to the next heading at its level or above; null when no heading
 * matches. Headings match folded, with links and bold read as their words.
 */
export function talkSection(wikitext: string, heading: string): string | null {
  const want = headingKey(heading);
  const lines = wikitext.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = headingLine(lines[i]);
    if (!m || headingKey(m.title) !== want) continue;
    const { level } = m;
    const out: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const n = headingLine(lines[j]);
      if (n && n.level <= level) break;
      out.push(lines[j]);
    }
    return out.join("\n").trim();
  }
  return null;
}

// --- Names -----------------------------------------------------------------------------------------

const USER_LINK_HEAD = /^\[\[\s*(?:user(?:[ _]talk)?|special:contrib(?:ution)?s|u|ut)\s*[:/]([^|/#]+)/i;

/**
 * The names user links carry ([[User:…]], [[User talk:…]], [[Special:Contributions/…]]), spaces and all, read
 * left to right in one pass: a link runs from its [[ to the first ], which must be followed by another.
 */
function userLinkNames(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  let close = -1;
  for (;;) {
    const open = text.indexOf("[[", from);
    if (open < 0) return out;
    if (close < open + 2) close = text.indexOf("]", open + 2);
    if (close < 0) return out;
    if (text[close + 1] !== "]") {
      from = close + 1;
      continue;
    }
    const m = USER_LINK_HEAD.exec(text.slice(open, close));
    if (m) {
      out.push(m[1]);
      from = close + 2;
    } else from = open + 1;
  }
}
const PING =
  /\{\{\s*(?:ping|re|reply ?to|replyto|u|user|yo|mention|noping|pingt?|tl[ud]|unsigned(?:ip)?|unsigned2|xsign|user0|user link|userlinks)\s*\|([^{}]*)\}\}/gi;
const AT_PING = /(^|[\s(:*#])@\s?([A-Z][\w.-]{2,}(?: [A-Z][\w.-]{2,})?)(?=[:,\s])/g;

/** The names a text's signatures, user links and pings carry, folded, three letters or more. Kept internal. */
function signatureNames(text: string): Set<string> {
  const names = new Set<string>();
  const add = (raw: string) => {
    const n = fold(raw.replace(/_/g, " ").trim()).toLowerCase();
    if (n.length >= 3) names.add(n);
  };
  for (const name of userLinkNames(text)) add(name);
  for (const m of text.matchAll(PING))
    for (const part of m[1].split("|")) {
      const v = part.includes("=") ? "" : part;
      if (v && !/^\d+$/.test(v.trim())) add(v);
    }
  for (const m of text.matchAll(AT_PING)) add(m[2]);
  return names;
}

// --- The closing box -------------------------------------------------------------------------------

/** Templates closers put at the top of a closed discussion. */
const CLOSE_OPENER =
  /\{\{\s*(?:closed[ _]rfc[ _]top|rfc[ _]top|archive[ _]top|atop|discussion[ _]top|dtop|closed[ _]top|close[ _]top|consensus[ _]top|ctop)\s*(?=\||\}\})/iy;

/** Where each template that closes ends, by where its "{{" starts; the end is exclusive. One pass, braces paired. */
function templateEnds(text: string): Map<number, number> {
  const ends = new Map<number, number>();
  const open: number[] = [];
  for (let j = 0; j < text.length - 1; j++) {
    if (text[j] === "{" && text[j + 1] === "{") {
      open.push(j);
      j++;
    } else if (text[j] === "}" && text[j + 1] === "}") {
      const start = open.pop();
      if (start !== undefined) ends.set(start, j + 2);
      j++;
    }
  }
  return ends;
}

/** A template's parameters split at its own pipes, not those inside nested templates or links. */
function params(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let j = 0; j < body.length; j++) {
    const two = body.slice(j, j + 2);
    if (two === "{{" || two === "[[") {
      depth++;
      cur += two;
      j++;
    } else if ((two === "}}" || two === "]]") && depth > 0) {
      depth--;
      cur += two;
      j++;
    } else if (body[j] === "|" && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += body[j];
  }
  out.push(cur);
  return out;
}

/**
 * Whether a parameter is written "name=value", read as `/^\s*[\w ]+\s*=/` reads it, without the backtracking that
 * pattern does on a long run of spaces. A name of nothing but spaces counts, as it did there.
 */
function isNamedParam(param: string): boolean {
  const equals = param.indexOf("=");
  if (equals < 0) return false;
  const key = param.slice(0, equals);
  const name = key.trim();
  return name ? /^[\w ]+$/.test(name) : key.includes(" ");
}

/** Where each closed HTML comment starts and ends, end exclusive: a template inside one is hidden. */
function commentSpans(s: string): [number, number][] {
  const out: [number, number][] = [];
  for (let from = 0; ; ) {
    const open = s.indexOf("<!--", from);
    const close = open < 0 ? -1 : s.indexOf("-->", open + 4);
    if (close < 0) return out;
    out.push([open, close + 3]);
    from = close + 3;
  }
}

/** HTML comments taken out, as `/<!--[\s\S]*?-->/g` would, in one pass: an unclosed comment is left as it is. */
function uncommented(s: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const open = s.indexOf("<!--", from);
    const close = open < 0 ? -1 : s.indexOf("-->", open + 4);
    if (close < 0) return out + s.slice(from);
    out += s.slice(from, open);
    from = close + 3;
  }
}

const TIMESTAMP = /(\d{1,2}):(\d{2}),? (\d{1,2}) ([A-Z][a-z]+) (\d{4}) \(UTC\)/g;
const STAMP = new RegExp(TIMESTAMP.source);
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * The closing box at the top of a section, above its first signature; null when it has none. A box further down
 * closes a side thread, not the discussion.
 */
export function closingBox(section: string): ClosingBox | null {
  const hidden = commentSpans(section);
  const ends = templateEnds(section);
  let c = 0;
  for (let i = section.indexOf("{{"); i >= 0; i = section.indexOf("{{", i + 2)) {
    while (c < hidden.length && hidden[c][1] <= i) c++;
    if (c < hidden.length && hidden[c][0] <= i) {
      i = hidden[c][1] - 2;
      continue;
    }
    const end = ends.get(i);
    if (end === undefined) return null;
    CLOSE_OPENER.lastIndex = i;
    if (!CLOSE_OPENER.test(section)) continue;
    if (STAMP.test(uncommented(section.slice(0, i)))) return null;
    const rest = params(section.slice(i + 2, end - 2)).slice(1);
    const named = rest.find((p) => /^\s*(?:result|1)\s*=/i.test(p));
    const unnamed = rest.find((p) => !isNamedParam(p));
    const statement = (named ? named.replace(/^\s*(?:result|1)\s*=/i, "") : (unnamed ?? "")).trim();
    return { statement, end };
  }
  return null;
}

/** The last signature date in a text, as YYYY-MM-DD; null when it has none. */
export function signatureDate(text: string): string | null {
  const all = [...text.matchAll(TIMESTAMP)];
  const m = all.at(-1);
  if (!m) return null;
  const month = MONTHS.indexOf(m[4]);
  if (month < 0) return null;
  return `${m[5]}-${String(month + 1).padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

/**
 * The discussion's opening question: the section's words after the closing box, up to the first signature, or its
 * first 2,000 characters when it has none. Comments go first: bots leave dated ones above the question.
 */
export function openingQuestion(section: string, box: ClosingBox | null): string {
  const after = uncommented(section.slice(box?.end ?? 0));
  const at = after.search(STAMP);
  return at >= 0 ? after.slice(0, at) : after.slice(0, 2000);
}

// --- The excerpt -----------------------------------------------------------------------------------

const USER_LINK_OPENER = /\[\[\s*(?:user(?:[ _]talk)?|special:contrib(?:ution)?s|u|ut)\s*[:/]/gi;

/** What may sit between the links of one signature: spaces, brackets and separators, as in "A (talk · contribs)". */
const SIGNATURE_GLUE = /^[\s()[\]|·•/–—-]*$/;

/**
 * A statement with its signature cut off: from the first user link of the signature before its last timestamp,
 * when the signature starts within 400 characters of it. The signature's links run together, joined only by spaces,
 * brackets and separators, so "[[User:A|A]] ([[User talk:A|talk]])" goes whole. A link further back is something the
 * closer cited, and stays. A statement with no timestamp has no signature to cut, and comes back as it is.
 */
export function withoutSignature(statement: string): string {
  const last = [...statement.matchAll(TIMESTAMP)].at(-1);
  if (last?.index === undefined) return statement;
  const upTo = last.index;
  const links = [...linkSpans(statement.slice(0, upTo), USER_LINK_OPENER)];
  let k = links.length - 1;
  if (k < 0 || upTo - links[k][0] >= 400) return statement.slice(0, upTo);
  while (k > 0) {
    const [start, end] = links[k - 1];
    if (!SIGNATURE_GLUE.test(statement.slice(end, links[k][0])) || upTo - start >= 400) break;
    k--;
  }
  return statement.slice(0, links[k][0]);
}

/** References taken out, as `/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi` would, in one pass. */
function referencesOut(text: string): string {
  const closing = /<\/ref>/gi;
  let out = "";
  let at = 0;
  let gt = -2;
  let end = -2;
  for (const { index: open } of text.matchAll(/<ref/gi)) {
    if (open < at) continue;
    const start = open + 4;
    if (gt !== -1 && gt < start) gt = text.indexOf(">", start);
    if (gt > start && text[gt - 1] === "/") {
      out += text.slice(at, open);
      at = gt + 1;
      continue;
    }
    if (end !== -1 && end < start + 6) {
      closing.lastIndex = start;
      end = closing.test(text) ? closing.lastIndex : -1;
    }
    if (end < 0) continue;
    out += text.slice(at, open);
    at = end;
  }
  return out + text.slice(at);
}

/**
 * External links as their words, "[https://… label]" as "label" and a bare "[https://…]" as nothing, read as
 * `/\[https?:\/\/\S+\s+([^\]]+)\]/g` and then `/\[https?:\/\/\S+\]/g` read them, without the backtracking those do on many
 * openings before a long run of spaces. The first pass takes an address to the next space, brackets included.
 */
function externalLinksOut(text: string): string {
  const lastClose = text.lastIndexOf("]");
  const labelled = replaceAddresses(text, (_, addressEnd) => {
    let label = addressEnd;
    while (label < text.length && /\s/.test(text[label])) label++;
    if (label === addressEnd || label > lastClose) return null;
    const close = text.indexOf("]", label);
    // With nothing but spaces before the "]", the last of two or more is the label.
    if (close === label) label--;
    return label > addressEnd ? { words: text.slice(label, close), end: close + 1 } : null;
  });
  return replaceAddresses(labelled, (addressStart, addressEnd) => {
    const close = labelled.slice(addressStart, addressEnd).lastIndexOf("]");
    return close > 0 ? { words: "", end: addressStart + close + 1 } : null;
  });
}

/**
 * Replace what begins at each "[http://" or "[https://" by what `read` makes of it; null leaves it. `read` gets where
 * the address starts after the "//" and where its run of non-spaces ends. Every opening in a run `read` turned down
 * would be turned down too, so the search goes on after the run.
 */
function replaceAddresses(
  text: string,
  read: (addressStart: number, addressEnd: number) => { words: string; end: number } | null,
): string {
  const opening = /\[https?:\/\//g;
  let out = "";
  let at = 0;
  for (let m = opening.exec(text); m; m = opening.exec(text)) {
    const start = opening.lastIndex;
    let end = start;
    while (end < text.length && !/\s/.test(text[end])) end++;
    const link = end > start ? read(start, end) : null;
    if (link) {
      out += text.slice(at, m.index) + link.words;
      at = link.end;
    }
    opening.lastIndex = link ? link.end : end;
  }
  return out + text.slice(at);
}

/** Markup taken out, inline quotes kept as their words, bold marked ⟦…⟧ so the decision can be found. */
function plain(text: string): string {
  let s = referencesOut(uncommented(text));
  // Inline quotes keep their words; every other template goes, innermost first. The words start at a character that
  // isn't a space, so a run of spaces in a quote that never closes is read one way only.
  for (let k = 0; k < 4; k++)
    s = s
      .replace(/\{\{\s*(?:tq|tqq|tqi|xt|green|q)\s*\|\s*(?:1\s*=\s*)?(?!\s)([^{}|]*)(?:\|[^{}]*)?\}\}/gi, "$1")
      .replace(/\{\{[^{}]*\}\}/g, " ");
  s = replaceLinks(s, USER_LINK_OPENER, "⟨u⟩")
    .replace(TIMESTAMP, "")
    .replace(/'''''(.+?)'''''/g, "⟦$1⟧")
    .replace(/'''(.+?)'''/g, "⟦$1⟧")
    .replace(/''/g, "");
  s = externalLinksOut(linkLabels(s));
  // A tag needs a ">", so what follows the last one holds none.
  const tagged = s.lastIndexOf(">") + 1;
  return (s.slice(0, tagged).replace(/<\/?[a-z][^>]*>/gi, " ") + s.slice(tagged))
    .replace(/^[:*#;]+\s*/gm, "")
    .replace(/(?<![ \t])[ \t]*(?:--|—|–)\s*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

const sentences = (s: string) =>
  s
    .split(/(?<=[.!?][”"’'⟧]?)\s+(?=[⟦“"‘'(A-Z0-9])/)
    .map((x) => x.trim())
    .filter(Boolean);
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const ENDS_IN_WORD = /[\p{L}\p{N}]$/u;
const STARTS_WITH_WORD = /^[\p{L}\p{N}]/u;

/**
 * Whether a text holds one of the names as whole words. The names are read together (Aho and Corasick's automaton), so
 * the time grows with the text and not with the text times the names: a page can hold thousands of both.
 */
function nameFinder(names: ReadonlySet<string>): (text: string) => boolean {
  // Each state is a beginning of a name: the characters that lead on from it, the state of its longest ending that also
  // begins a name, the length of the name it completes, and the nearest such ending that completes one.
  const next: Map<string, number>[] = [new Map()];
  const fallback = [0];
  const length = [0];
  const shorter = [0];
  for (const name of names) {
    let state = 0;
    for (let i = 0; i < name.length; i++) {
      let to = next[state].get(name[i]);
      if (to === undefined) {
        to = next.push(new Map()) - 1;
        fallback.push(0);
        length.push(0);
        shorter.push(0);
        next[state].set(name[i], to);
      }
      state = to;
    }
    length[state] = name.length;
  }
  const step = (from: number, char: string): number => {
    let state = from;
    for (;;) {
      const to = next[state].get(char);
      if (to !== undefined) return to;
      if (state === 0) return 0;
      state = fallback[state];
    }
  };
  const queue = [...next[0].values()];
  for (let q = 0; q < queue.length; q++) {
    const state = queue[q];
    for (const [char, to] of next[state]) {
      fallback[to] = step(fallback[state], char);
      shorter[to] = length[fallback[to]] ? fallback[to] : shorter[fallback[to]];
      queue.push(to);
    }
  }
  return (text) => {
    let state = 0;
    for (let i = 0; i < text.length; i++) {
      state = step(state, text[i]);
      let found = length[state] ? state : shorter[state];
      if (!found || STARTS_WITH_WORD.test(text.slice(i + 1, i + 3))) continue;
      for (; found; found = shorter[found]) {
        const start = i + 1 - length[found];
        if (!ENDS_IN_WORD.test(text.slice(Math.max(0, start - 2), start))) return true;
      }
    }
    return false;
  };
}

/**
 * A short excerpt of a closing statement: its bold sentences (at most two), else the last that names a consensus,
 * else the first, capped at `maxWords` words. A sentence holding a name to avoid, a user link or the word "User:" is
 * never quoted. Null when nothing is left, or less than 12 characters.
 */
export function closingExcerpt(statement: string, options: ClosingExcerptOptions = {}): ClosingExcerpt | null {
  const hasName = nameFinder(options.avoid ?? signatureNames(options.context ?? statement));
  const maxWords = options.maxWords ?? 50;
  const all = sentences(plain(withoutSignature(statement))).filter(
    (s) => !s.includes("⟨u⟩") && !hasName(fold(s)) && !/\buser(?: talk)?\s*:/i.test(s),
  );
  if (!all.length) return null;
  const bold = all.filter((s) => s.includes("⟦"));
  const consensus = all.filter((s) => /\bconsensus\b/i.test(s));
  const picked = bold.length ? bold.slice(0, 2) : consensus.length ? [consensus[consensus.length - 1]] : [all[0]];
  let text = picked.join(" ").replace(/[⟦⟧]/g, "").replace(/\s+/g, " ").trim();
  let cut = picked.length < all.length;
  if (wordCount(text) > maxWords) {
    text = `${text
      .split(/\s+/)
      .slice(0, maxWords)
      .join(" ")
      .replace(/[,;:]$/, "")}…`;
    cut = true;
  }
  return text.length >= 12 ? { text, cut } : null;
}
