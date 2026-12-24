import { sanitizeWikitext } from "./wikitext-parser.js";

/** A parsed MediaWiki or Markdown table with headers and rows. */
export interface ExtractedTable {
  /** Zero-based index of this table in the document. */
  index: number;
  /** Table caption when present (`|+ Caption`). */
  caption?: string;
  /** Column headers (sanitized plain text). */
  headers: string[];
  /** Data rows, each an array of sanitized cell strings aligned to `headers`. */
  rows: string[][];
}

/** One structural change in a table between two revisions. */
export interface TableChange {
  kind: "table_added" | "table_removed" | "row_added" | "row_removed" | "cell_changed";
  /** Table identifier: caption, header signature, or `table#<index>`. */
  tableKey: string;
  /** Row identifier (first cell value or row index) for row/cell changes. */
  rowKey?: string;
  /** Column header (or `col#<index>`) for cell changes. */
  column?: string;
  before?: string;
  after?: string;
}

/** Split a wikitable line on `sep` (`||` or `!!`) outside `[[...]]` and `{{...}}`. */
function splitTableCells(line: string, sep: string): string[] {
  const cells: string[] = [];
  let start = 0;
  let braces = 0;
  let links = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charCodeAt(i);
    if (ch === 123 && line.charCodeAt(i + 1) === 123) {
      braces++;
      i++;
    } else if (ch === 125 && line.charCodeAt(i + 1) === 125 && braces > 0) {
      braces--;
      i++;
    } else if (ch === 91 && line.charCodeAt(i + 1) === 91) {
      links++;
      i++;
    } else if (ch === 93 && line.charCodeAt(i + 1) === 93 && links > 0) {
      links--;
      i++;
    } else if (braces === 0 && links === 0 && line.startsWith(sep, i)) {
      cells.push(line.slice(start, i));
      start = i + sep.length;
      i += sep.length - 1;
    }
  }
  cells.push(line.slice(start));
  return cells;
}

/** Strip optional MediaWiki cell attributes (`align="right" | value` -> `value`) outside links/templates. */
function stripCellAttrs(cell: string): string {
  let braces = 0;
  let links = 0;
  for (let i = 0; i < cell.length; i++) {
    const ch = cell.charCodeAt(i);
    if (ch === 123 && cell.charCodeAt(i + 1) === 123) {
      braces++;
      i++;
    } else if (ch === 125 && cell.charCodeAt(i + 1) === 125 && braces > 0) {
      braces--;
      i++;
    } else if (ch === 91 && cell.charCodeAt(i + 1) === 91) {
      links++;
      i++;
    } else if (ch === 93 && cell.charCodeAt(i + 1) === 93 && links > 0) {
      links--;
      i++;
    } else if (braces === 0 && links === 0 && ch === 124) {
      return cell.slice(i + 1);
    }
  }
  return cell;
}

function parseWikitables(text: string): ExtractedTable[] {
  const tables: ExtractedTable[] = [];
  if (!text.includes("{|")) return tables;

  let pos = 0;
  while (pos < text.length) {
    const open = text.indexOf("{|", pos);
    if (open < 0) break;
    let depth = 1;
    let i = open + 2;
    let close = -1;
    while (i < text.length - 1) {
      if (text[i] === "{" && text[i + 1] === "|") {
        depth++;
        i += 2;
      } else if (text[i] === "|" && text[i + 1] === "}") {
        depth--;
        if (depth === 0) {
          close = i;
          break;
        }
        i += 2;
      } else {
        i++;
      }
    }
    if (close < 0) break;

    const body = text.slice(open + 2, close);
    const lines = body.split(/\r?\n/);
    let caption: string | undefined;
    const headers: string[] = [];
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let hasHeaderRow = false;

    const flushRow = () => {
      if (currentRow.length === 0) return;
      rows.push(currentRow);
      currentRow = [];
    };

    // Skip opening table attribute line (index 0)
    for (let l = 1; l < lines.length; l++) {
      const trimmed = lines[l].trim();
      if (!trimmed) continue;
      if (trimmed.startsWith("|+")) {
        caption = sanitizeWikitext(stripCellAttrs(trimmed.slice(2)));
      } else if (trimmed.startsWith("|-")) {
        flushRow();
      } else if (trimmed.startsWith("!")) {
        const rawCells = splitTableCells(trimmed.slice(1), "!!");
        const cleaned = rawCells.map((c) => sanitizeWikitext(stripCellAttrs(c)));
        if (!hasHeaderRow && rows.length === 0 && currentRow.length === 0) {
          headers.push(...cleaned);
        } else {
          currentRow.push(...cleaned);
        }
      } else if (trimmed.startsWith("|")) {
        hasHeaderRow = true;
        const rawCells = splitTableCells(trimmed.slice(1), "||");
        for (const c of rawCells) {
          currentRow.push(sanitizeWikitext(stripCellAttrs(c)));
        }
      }
    }
    flushRow();

    if (headers.length > 0 || rows.length > 0) {
      tables.push({
        index: tables.length,
        ...(caption ? { caption } : {}),
        headers,
        rows,
      });
    }
    pos = close + 2;
  }

  return tables;
}

const MD_SEPARATOR = /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/;

function splitMarkdownRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function parseMarkdownTables(text: string, startIndex: number): ExtractedTable[] {
  const tables: ExtractedTable[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].includes("|")) continue;
    if (!MD_SEPARATOR.test(lines[i + 1].trim())) continue;
    const headers = splitMarkdownRow(lines[i]);
    const rows: string[][] = [];
    let j = i + 2;
    while (j < lines.length && lines[j].includes("|") && lines[j].trim().length > 0) {
      rows.push(splitMarkdownRow(lines[j]));
      j++;
    }
    tables.push({ index: startIndex + tables.length, headers, rows });
    i = j - 1;
  }
  return tables;
}

/** Extract all MediaWiki (`{| ... |}`) and Markdown pipe tables from a revision's text. */
export function extractTables(text: string): ExtractedTable[] {
  const wikiTables = parseWikitables(text);
  const mdTables = parseMarkdownTables(text, wikiTables.length);
  return [...wikiTables, ...mdTables];
}

function tableKeyOf(table: ExtractedTable): string {
  if (table.caption) return table.caption;
  if (table.headers.length > 0) return table.headers.join(" | ");
  return `table#${table.index}`;
}

/**
 * Diff two lists of extracted tables, emitting deterministic table additions/removals,
 * row additions/removals, and cell-level value changes matched by row key and column header.
 */
export function diffTables(before: readonly ExtractedTable[], after: readonly ExtractedTable[]): TableChange[] {
  const changes: TableChange[] = [];
  const beforeByKey = new Map<string, ExtractedTable>();
  const afterByKey = new Map<string, ExtractedTable>();

  for (const t of before) beforeByKey.set(tableKeyOf(t), t);
  for (const t of after) afterByKey.set(tableKeyOf(t), t);

  for (const [key, afterTable] of afterByKey) {
    const beforeTable = beforeByKey.get(key);
    if (!beforeTable) {
      changes.push({ kind: "table_added", tableKey: key, after: `${afterTable.rows.length} rows` });
      continue;
    }

    const beforeRows = new Map<string, string[]>();
    const afterRows = new Map<string, string[]>();
    for (let idx = 0; idx < beforeTable.rows.length; idx++) {
      const row = beforeTable.rows[idx];
      beforeRows.set(row[0] || `row#${idx}`, row);
    }
    for (let idx = 0; idx < afterTable.rows.length; idx++) {
      const row = afterTable.rows[idx];
      afterRows.set(row[0] || `row#${idx}`, row);
    }

    for (const [rowKey, afterRow] of afterRows) {
      const beforeRow = beforeRows.get(rowKey);
      if (!beforeRow) {
        changes.push({ kind: "row_added", tableKey: key, rowKey, after: afterRow.join(" | ") });
        continue;
      }
      const cols = Math.max(beforeRow.length, afterRow.length);
      for (let c = 0; c < cols; c++) {
        const bVal = beforeRow[c] ?? "";
        const aVal = afterRow[c] ?? "";
        if (bVal !== aVal) {
          const column = afterTable.headers[c] || beforeTable.headers[c] || `col#${c}`;
          changes.push({ kind: "cell_changed", tableKey: key, rowKey, column, before: bVal, after: aVal });
        }
      }
    }

    for (const [rowKey, beforeRow] of beforeRows) {
      if (!afterRows.has(rowKey)) {
        changes.push({ kind: "row_removed", tableKey: key, rowKey, before: beforeRow.join(" | ") });
      }
    }
  }

  for (const [key, beforeTable] of beforeByKey) {
    if (!afterByKey.has(key)) {
      changes.push({ kind: "table_removed", tableKey: key, before: `${beforeTable.rows.length} rows` });
    }
  }

  return changes;
}
