/**
 * Markup taken out of a document in one pass over it.
 *
 * A document can be any text, and a pattern such as `<!--[\s\S]*?-->` searches
 * to the end of it again from every opening that nothing closes: a few thousand
 * characters written that way hold it for minutes. Each function here gives
 * what the pattern in its comment gives, and looks for each kind of closing
 * mark once, carrying the place it found from one opening to the next.
 */

/** Finds the first place at or after `from`, for calls whose `from` never goes back; -1 when there is none. */
function forward(find: (from: number) => number): (from: number) => number {
  let found = -2;
  return (from) => {
    if (found !== -1 && found < from) found = find(from);
    return found;
  };
}

const next = (text: string, mark: string) => forward((from) => text.indexOf(mark, from));

/**
 * `text.replace(pattern, by)` for a pattern whose every match ends in one of
 * `ends`. What follows the last of them holds no match, so it is not searched.
 */
export function replaceClosed(text: string, ends: readonly string[], pattern: RegExp, by: string): string {
  let last = 0;
  for (const end of ends) {
    const at = text.lastIndexOf(end);
    if (at >= 0) last = Math.max(last, at + end.length);
  }
  return last === 0 ? text : text.slice(0, last).replace(pattern, by) + text.slice(last);
}

/**
 * `/<(name)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi`: each element with one of the names,
 * up to the first closing tag of that name, replaced by what `by` returns.
 */
export function replaceElements(
  text: string,
  names: readonly string[],
  by: (name: string, inner: string) => string,
): string {
  const opening = new RegExp(`<(${names.join("|")})\\b`, "gi");
  const tagEnd = next(text, ">");
  const closings = new Map(
    names.map((name) => {
      const pattern = new RegExp(`</${name}\\s*>`, "gi");
      let end = 0;
      const find = forward((from) => {
        pattern.lastIndex = from;
        const match = pattern.exec(text);
        end = pattern.lastIndex;
        return match ? match.index : -1;
      });
      return [name, (from: number) => ({ start: find(from), end })] as const;
    }),
  );
  let out = "";
  let at = 0;
  for (const match of text.matchAll(opening)) {
    if (match.index < at) continue;
    const inner = tagEnd(match.index + match[0].length) + 1;
    if (inner === 0) break;
    const name = match[1].toLowerCase();
    const closing = closings.get(name)?.(inner);
    if (!closing || closing.start < 0) continue;
    out += text.slice(at, match.index) + by(name, text.slice(inner, closing.start));
    at = closing.end;
  }
  return out + text.slice(at);
}

/**
 * `/\[([^\]]*)\]\([^)]*\)/g` and its like: bracketed words, then a target in
 * `target`'s marks, replaced by the words. `opening` is `[` or `![`; words are
 * `required` or may be empty.
 */
export function bracketedWords(
  text: string,
  opening: "[" | "![",
  target: "()" | "[]",
  words: "required" | "optional",
): string {
  const wordsEnd = next(text, "]");
  const targetEnd = next(text, target[1]);
  let out = "";
  let at = 0;
  let from = 0;
  for (;;) {
    const open = text.indexOf(opening, from);
    const start = open + opening.length;
    const close = open < 0 ? -1 : wordsEnd(start);
    if (close < 0) return out + text.slice(at);
    from = open + 1;
    if (text[close + 1] !== target[0] || (words === "required" && close === start)) continue;
    const end = targetEnd(close + 2);
    if (end < 0) return out + text.slice(at);
    out += text.slice(at, open) + text.slice(start, close);
    at = end + 1;
    from = at;
  }
}

/** `/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g`: words between a pair of bold marks, without the marks. */
export function withoutBoldMarks(text: string): string {
  const closing = (mark: string) =>
    forward((from) => {
      let at = text.indexOf(mark, from);
      while (at >= 0 && /\s/.test(text[at - 1])) at = text.indexOf(mark, at + 1);
      return at;
    });
  const closings: Record<string, (from: number) => number> = { "**": closing("**"), __: closing("__") };
  const opening = /(?:\*\*|__)(?=\S)/g;
  let out = "";
  let at = 0;
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    const start = match.index + 2;
    const end = closings[match[0]](start + 1);
    if (end < 0) {
      opening.lastIndex = match.index + 1;
      continue;
    }
    out += text.slice(at, match.index) + text.slice(start, end);
    at = end + 2;
    opening.lastIndex = at;
  }
  return out + text.slice(at);
}
