/**
 * The text inside each `[[…]]` link that begins with `opening`, up to the first `]`, which has to be
 * the start of `]]`. `accepts` can turn down a link by its text's start and end, and the search then
 * goes on from inside it.
 *
 * A regular expression reads the same links, but on text with many openings and no close it starts
 * over at each one, and a page of a few hundred kilobytes takes seconds. This reads the text once.
 */
export function* linkTexts(
  text: string,
  opening: RegExp,
  accepts: (start: number, end: number) => boolean,
): Generator<string> {
  const openings = new RegExp(opening.source, opening.flags.includes("g") ? opening.flags : `${opening.flags}g`);
  let close = -1;
  for (let match = openings.exec(text); match; match = openings.exec(text)) {
    const start = match.index + match[0].length;
    if (close < start) close = text.indexOf("]", start);
    if (close === -1) return;
    if (text[close + 1] !== "]") {
      // Every opening before this bracket ends at it too.
      openings.lastIndex = close + 1;
    } else if (accepts(start, close)) {
      yield text.slice(start, close);
      openings.lastIndex = close + 2;
    } else {
      openings.lastIndex = match.index + 1;
    }
  }
}
