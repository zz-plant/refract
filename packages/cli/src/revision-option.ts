import { InvalidArgumentError } from "commander";

/**
 * Parses a revision-ID option value (--from, --to, --from-revision, --to-revision).
 *
 * `parseInt` read the leading digits of anything, so `--from 2026-10-01` became revision 2026
 * and the command read the page's oldest revisions instead of failing. A revision ID is a
 * positive integer and nothing else; a date is refused with a pointer to where dates go.
 */
export function parseRevisionId(value: string): number {
  const trimmed = value.trim();
  if (/^[1-9]\d*$/.test(trimmed)) {
    const id = Number(trimmed);
    if (Number.isSafeInteger(id)) return id;
  }
  const hint = /^\d{4}-\d{2}-\d{2}/.test(trimmed)
    ? " This looks like a date: pass a revision ID (a page's history lists them), or use --since where the command offers it."
    : "";
  throw new InvalidArgumentError(`expected a revision ID, a positive integer such as 1389622666.${hint}`);
}
