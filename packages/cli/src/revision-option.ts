import { InvalidArgumentError } from "commander";

/**
 * Reads the revision ID given to --from, --to, --from-revision or --to-revision.
 *
 * `parseInt` reads the digits a value starts with, so `--from 2026-10-01` became revision 2026 and
 * the command read the page's oldest revisions without saying so. Anything but a whole number of
 * 1 or more is refused, and a date gets a hint about where dates go.
 */
export function parseRevisionId(value: string): number {
  const id = /^[1-9]\d*$/.test(value.trim()) ? Number(value) : Number.NaN;
  if (Number.isSafeInteger(id)) return id;
  const hint = /^\d{4}-\d{2}/.test(value.trim())
    ? " This looks like a date. To start from a date, use --since on a command that has it."
    : "";
  throw new InvalidArgumentError(`Use a revision ID, such as 71593043.${hint}`);
}
