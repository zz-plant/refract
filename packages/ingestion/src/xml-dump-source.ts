import { spawn } from "node:child_process";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { pipeline } from "node:stream";
import { createGunzip } from "node:zlib";
import type { HiddenField, Revision } from "@refract-org/evidence-graph";
import type { RevisionOptions, RevisionSource } from "./index.js";

function decodeXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  let out = text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  if (out.includes("&#")) {
    out = out
      .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(parseInt(n, 10)))
      .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
  }
  return out;
}

/** Titles compare with underscores as spaces, as MediaWiki stores them. */
function sameTitle(a: string, b: string): boolean {
  return a.replace(/_/g, " ").trim() === b.replace(/_/g, " ").trim();
}

// The readers below scan with indexOf rather than lazy regexes. Patterns such
// as /<page>([\s\S]*?)<\/page>/, /<comment>([\s\S]*?)<\/comment>/ and
// /<contributor>[\s\S]*?<username>…/ were retried from every opener in text
// that never closed one, which took time quadratic in its length. Each scan
// here only moves forward.

/** The text between the first `open` at or after `from` and the next `close`, and the index after `close`. */
function between(text: string, open: string, close: string, from = 0): { inner: string; end: number } | undefined {
  const start = text.indexOf(open, from);
  if (start < 0) return undefined;
  const stop = text.indexOf(close, start + open.length);
  if (stop < 0) return undefined;
  return { inner: text.slice(start + open.length, stop), end: stop + close.length };
}

function extractPageXml(text: string, title: string): string | null {
  for (let page = between(text, "<page>", "</page>"); page; page = between(text, "<page>", "</page>", page.end)) {
    const pageTitle = between(page.inner, "<title>", "</title>");
    if (pageTitle && sameTitle(decodeXmlEntities(pageTitle.inner), title)) return page.inner;
  }
  return null;
}

/** The editor a revision's <contributor> names: its <username>, or the <ip> of a logged-out edit. */
function readContributor(xml: string): { user?: string; isIp: boolean } {
  const block = between(xml, "<contributor>", "</contributor>")?.inner;
  if (block === undefined) return { isIp: false };
  const username = between(block, "<username>", "</username>")?.inner;
  if (username !== undefined) return { user: username, isIp: block.includes("<ip>") };
  const ip = between(block, "<ip>", "</ip>")?.inner;
  return { user: ip, isIp: ip !== undefined };
}

/** The first <text …> tag: its attributes, whether it closes itself, and where it ends. */
function readTextTag(xml: string): { attrs: string; selfClosing: boolean; end: number } | undefined {
  let from = 0;
  for (;;) {
    const open = xml.indexOf("<text", from);
    if (open < 0) return undefined;
    const next = xml[open + 5];
    // "<textarea" or similar is not a <text> tag.
    if (next !== undefined && /[A-Za-z0-9_:-]/.test(next)) {
      from = open + 5;
      continue;
    }
    const gt = xml.indexOf(">", open + 5);
    if (gt < 0) return undefined;
    const inside = xml.slice(open + 5, gt).trimEnd();
    const selfClosing = inside.endsWith("/");
    return { attrs: selfClosing ? inside.slice(0, -1) : inside, selfClosing, end: gt + 1 };
  }
}

/** One <revision> element's inner XML as a Revision, or undefined when it has no ID or timestamp. */
function parseRevision(xml: string, pageTitle: string, pageId: number): Revision | undefined {
  const idMatch = xml.match(/<id>(\d+)<\/id>/);
  const ts = between(xml, "<timestamp>", "</timestamp>")?.inner;
  if (!idMatch || ts === undefined) return undefined;

  const revId = parseInt(idMatch[1], 10);

  const parentMatch = xml.match(/<parentid>(\d+)<\/parentid>/);
  const commentRaw = between(xml, "<comment>", "</comment>")?.inner;
  const comment = commentRaw !== undefined ? decodeXmlEntities(commentRaw) : "";
  const { user, isIp } = readContributor(xml);

  // A revision whose text was deleted is exported as <text … deleted="deleted" />.
  // Read as empty text, it looked like the page being blanked.
  const textTag = readTextTag(xml);
  const textHidden = textTag ? /\bdeleted\s*=/.test(textTag.attrs) : false;
  const closeAt = textTag && !textTag.selfClosing ? xml.indexOf("</text>", textTag.end) : -1;
  const content = textTag && closeAt >= 0 ? decodeXmlEntities(xml.slice(textTag.end, closeAt)) : "";
  const hidden: HiddenField[] = [
    ...(textHidden ? (["text"] as const) : []),
    ...(/<comment\s+deleted\s*=/.test(xml) ? (["summary"] as const) : []),
    ...(/<contributor\s+deleted\s*=/.test(xml) ? (["editor"] as const) : []),
  ];
  const bytes = textTag?.attrs.match(/\bbytes\s*=\s*"(\d+)"/);

  return {
    revId,
    ...(parentMatch ? { parentId: parseInt(parentMatch[1], 10) } : {}),
    ...(textHidden || !textTag ? { contentAvailable: false } : {}),
    ...(hidden.length > 0 ? { hidden } : {}),
    pageId,
    pageTitle,
    timestamp: ts,
    ...(user !== undefined ? { user: decodeXmlEntities(user) } : {}),
    // A logged-out edit names an <ip> rather than a <username>.
    ...(user !== undefined && isIp ? { actorClass: "ip" as const } : {}),
    comment,
    content,
    size: bytes ? parseInt(bytes[1], 10) : Buffer.byteLength(content, "utf8"),
    minor: /<minor\s*\/>/.test(xml),
  };
}

/** Whether a revision's timestamp falls inside the dates the options give. */
function inRange(rev: Revision, options?: RevisionOptions): boolean {
  if (options?.start && new Date(rev.timestamp) < options.start) return false;
  if (options?.end && new Date(rev.timestamp) > options.end) return false;
  return true;
}

function extractRevisions(pageXml: string, pageTitle: string, pageId: number, options?: RevisionOptions): Revision[] {
  const revs: Revision[] = [];

  for (
    let revision = between(pageXml, "<revision>", "</revision>");
    revision;
    revision = between(pageXml, "<revision>", "</revision>", revision.end)
  ) {
    const rev = parseRevision(revision.inner, pageTitle, pageId);
    if (!rev || !inRange(rev, options)) continue;
    revs.push(rev);
    if (options?.limit && revs.length >= options.limit) break;
  }

  return revs;
}

/** A dump's bytes, or its text, in pieces of any size. */
export type DumpChunks = AsyncIterable<Uint8Array | string>;

/** A page's opening lines (title, namespace, ID) end at its first revision. Past this much, it is not one. */
const PAGE_HEADER_MAX = 1024 * 1024;

/**
 * A page's revisions from a MediaWiki XML export read as a stream, in the order the export holds
 * them. Other pages are passed over without being kept, and reading stops at the end of the page
 * asked for, so memory holds one revision at a time whatever the size of the dump.
 */
export async function* revisionsFromDumpStream(
  chunks: DumpChunks,
  pageTitle: string,
  options?: RevisionOptions,
): AsyncGenerator<Revision> {
  const decoder = new TextDecoder("utf-8");
  // "seek": before a <page>. "header": inside one, before its first revision. "skip": inside a
  // page that is not the one asked for. "page": inside the one that is.
  let state: "seek" | "header" | "skip" | "page" = "seek";
  let buffer = "";
  /** Where the search for the tag that ends the current piece resumes, so no text is searched twice. */
  let scanFrom = 0;
  let pageId = 0;
  let yielded = 0;

  for await (const chunk of chunks) {
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });

    for (;;) {
      if (state === "seek") {
        const at = buffer.indexOf("<page>");
        if (at < 0) {
          // Keep what could be the start of a "<page>" cut by the chunk's end.
          buffer = buffer.slice(-5);
          break;
        }
        buffer = buffer.slice(at + 6);
        state = "header";
        scanFrom = 0;
      } else if (state === "header") {
        const revisionAt = buffer.indexOf("<revision>", scanFrom);
        const pageEndAt = buffer.indexOf("</page>", scanFrom);
        if (revisionAt < 0 && pageEndAt < 0) {
          if (buffer.length > PAGE_HEADER_MAX) {
            state = "skip";
            continue;
          }
          scanFrom = Math.max(0, buffer.length - 9);
          break;
        }
        const cut = revisionAt < 0 ? pageEndAt : pageEndAt < 0 ? revisionAt : Math.min(revisionAt, pageEndAt);
        const header = buffer.slice(0, cut);
        const title = between(header, "<title>", "</title>");
        buffer = buffer.slice(cut);
        scanFrom = 0;
        if (title && sameTitle(decodeXmlEntities(title.inner), pageTitle)) {
          const idMatch = header.match(/<id>(\d+)<\/id>/);
          pageId = idMatch ? parseInt(idMatch[1], 10) : 0;
          state = "page";
        } else {
          state = "skip";
        }
      } else if (state === "skip") {
        const at = buffer.indexOf("</page>");
        if (at < 0) {
          buffer = buffer.slice(-6);
          break;
        }
        buffer = buffer.slice(at + 7);
        state = "seek";
      } else {
        const revisionAt = buffer.indexOf("<revision>");
        if (revisionAt !== 0) {
          // A revision's text is escaped, so a literal "</page>" before the next revision ends the page.
          const pageEndAt = buffer.indexOf("</page>");
          if (pageEndAt >= 0 && (revisionAt < 0 || pageEndAt < revisionAt)) return;
        }
        if (revisionAt < 0) {
          buffer = buffer.slice(-9);
          break;
        }
        if (revisionAt > 0) {
          buffer = buffer.slice(revisionAt);
          scanFrom = 0;
        }
        const closeAt = buffer.indexOf("</revision>", Math.max(10, scanFrom));
        if (closeAt < 0) {
          scanFrom = Math.max(10, buffer.length - 10);
          break;
        }
        const rev = parseRevision(buffer.slice(10, closeAt), pageTitle, pageId);
        buffer = buffer.slice(closeAt + 11);
        scanFrom = 0;
        if (rev && inRange(rev, options)) {
          yield rev;
          yielded++;
          if (options?.limit && yielded >= options.limit) return;
        }
      }
    }
  }
}

/**
 * A plain file up to this size is read into memory once and kept, so a batch reads it once for
 * every page. A larger one cannot be held as one string, and is read as a stream for each page.
 */
const IN_MEMORY_MAX_BYTES = 256 * 1024 * 1024;

/** Decompressors Refract does not run itself, and the command that writes each to standard output. */
const PIPE_THROUGH: Record<string, string> = {
  ".7z": "7z x -so",
  ".xz": "xz -dc",
  ".zst": "zstd -dc",
};

function extensionOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot < 0 ? "" : path.slice(dot).toLowerCase();
}

/** A .bz2 file's contents, decompressed by the system's bzip2, which is stopped when reading stops. */
async function* bzip2Output(path: string): AsyncGenerator<Uint8Array> {
  const child = spawn("bzip2", ["-dc", "--", path], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (data: Buffer) => {
    if (stderr.length < 2000) stderr += data.toString();
  });
  const ended = new Promise<{ code?: number | null; error?: NodeJS.ErrnoException }>((resolve) => {
    child.on("error", (error) => resolve({ error }));
    child.on("close", (code) => resolve({ code }));
  });
  let readToEnd = false;
  try {
    for await (const chunk of child.stdout) yield chunk as Uint8Array;
    readToEnd = true;
    const { code, error } = await ended;
    if (error?.code === "ENOENT") {
      throw new Error(
        `Reading ${path} needs the bzip2 command, which was not found. Install it, or decompress on the way in: bzip2 -dc ${path} | refract … --dump -`,
      );
    }
    if (error) throw error;
    if (code !== 0) throw new Error(`bzip2 could not read ${path}: ${stderr.trim() || `exit ${code}`}`);
  } finally {
    // Reading stopped at the page asked for: the rest of the file is not decompressed.
    if (!readToEnd) child.kill();
  }
}

/**
 * Revisions from a MediaWiki XML export: a Special:Export file or a database dump, given as a path
 * or as a stream of its uncompressed bytes (such as `process.stdin`).
 *
 * A plain file up to 256 MB is read into memory once, on first use, and kept for later pages, so
 * one instance can serve every page in it. Anything else is read as a stream, one pass per page,
 * holding one revision at a time: a larger file, a `.gz` file (decompressed here), a `.bz2` file
 * (decompressed by the system's `bzip2`), or a stream. A stream can be read once, so it serves one
 * page.
 */
export class XmlDumpRevisionSource implements RevisionSource {
  private input: string | DumpChunks;
  private text: string | undefined;
  private streamRead = false;

  constructor(input: string | DumpChunks) {
    this.input = input;
  }

  async *revisions(pageTitle: string, options?: RevisionOptions): AsyncIterable<Revision> {
    if (this.text === undefined && !this.readsWhole()) {
      yield* revisionsFromDumpStream(this.open(), pageTitle, options);
      return;
    }

    this.text ??= readFileSync(this.input as string, "utf-8");
    const text = this.text;
    const pageXml = extractPageXml(text, pageTitle);
    if (!pageXml) return;

    const idMatch = pageXml.match(/<id>(\d+)<\/id>/);
    const pageId = idMatch ? parseInt(idMatch[1], 10) : 0;

    const revs = extractRevisions(pageXml, pageTitle, pageId, options);
    for (const rev of revs) {
      yield rev;
    }
  }

  /** Whether the input is a plain file small enough to hold in memory. */
  private readsWhole(): boolean {
    if (typeof this.input !== "string") return false;
    const extension = extensionOf(this.input);
    if (extension === ".gz" || extension === ".bz2" || extension in PIPE_THROUGH) return false;
    return statSync(this.input).size <= IN_MEMORY_MAX_BYTES;
  }

  private open(): DumpChunks {
    if (typeof this.input !== "string") {
      if (this.streamRead) {
        throw new Error("A dump read from a stream can be read once, for one page. Save it to a file to read more.");
      }
      this.streamRead = true;
      return this.input;
    }
    const path = this.input;
    const extension = extensionOf(path);
    if (extension in PIPE_THROUGH) {
      throw new Error(
        `Refract decompresses .gz and .bz2 dumps itself. Decompress ${extension} on the way in: ${PIPE_THROUGH[extension]} ${path} | refract … --dump -`,
      );
    }
    if (extension === ".bz2") {
      statSync(path);
      return bzip2Output(path);
    }
    if (extension === ".gz") return pipeline(createReadStream(path), createGunzip(), () => {});
    return createReadStream(path);
  }
}
