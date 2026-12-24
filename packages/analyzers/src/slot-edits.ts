/**
 * Edits to one slot of a page across its history. A slot is any value read
 * from each revision, such as the first sentence or one passage.
 *
 * `slotEdits` lists the edits that changed the slot's value, whether each one's
 * state was undone, and the edits that put an undone change back.
 * `editStretches` groups those edits into stretches where they came close
 * together. `undoneSlotChanges` finds the changes to a slot that were undone
 * within a window from the slot's own before and after values: the rule
 * `findRevertedStates` applies to whole revisions, applied to the slot.
 *
 * These count what the record shows, not why anyone edited and not whether a
 * change was right. Deterministic and Worker-safe: no network, no Node APIs.
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** The slot's value at one revision. */
export interface SlotRead<T> {
  revId: number;
  /** The value; null when the revision has none (no lead, no matching passage). */
  value: T | null;
  /** The revision couldn't be read. Passed over. */
  missing?: boolean;
  /** The revision is a redirect. Passed over. */
  redirect?: boolean;
}

/** One revision of the page's history, in order. */
export interface SlotRevision<K extends string = string> {
  revId: number;
  timestamp: string;
  /** A number standing for the editor within this page's history, absent when the name is hidden. */
  actor?: number;
  /** What kind of account the actor is, when it is not a registered one (an IP address, a temporary account). */
  actorKind?: K;
}

/** One edit that changed the slot's value, or put an undone change back. */
export interface SlotEdit<K extends string = string> {
  revId: number;
  timestamp: string;
  /** The revision's state was undone (it is in the `reverted` set given). */
  undone: boolean;
  actor?: number;
  actorKind?: K;
  /** The revision just before it in the history, readable or not. */
  parent?: number;
}

/**
 * Every edit that changed the slot's value, in history order, and the edits
 * that put an undone change back. The page's first readable revision is where
 * the value starts, not a change to it. Revisions without a read, missing
 * revisions and redirects are passed over. An edit that brings back the value
 * that stood before an undone change, and is not itself undone, is a restore,
 * not a change.
 *
 * @param reads the slot's value at each revision read, in any order
 * @param history the page's revisions in history order
 * @param reverted revisions whose state was undone, as `findRevertedStates` gives
 * @param options.same when two values count as the same; strict equality by default. Two nulls are the same; a null and a value are not.
 */
export function slotEdits<T, K extends string = string>(
  reads: readonly SlotRead<T>[],
  history: readonly SlotRevision<K>[],
  reverted: ReadonlySet<number>,
  options: { same?: (a: T, b: T) => boolean } = {},
): { edits: SlotEdit<K>[]; restores: SlotEdit<K>[] } {
  const same = options.same ?? ((a: T, b: T) => a === b);
  const eq = (a: T | null, b: T | null) => (a === null || b === null ? a === b : same(a, b));
  const byRev = new Map(reads.map((r) => [r.revId, r]));
  const edits: SlotEdit<K>[] = [];
  const restores: SlotEdit<K>[] = [];
  let started = false;
  let prev: T | null = null;
  let standing: T | null = null;
  let parent: number | undefined;
  for (const m of history) {
    const before = parent;
    parent = m.revId;
    const r = byRev.get(m.revId);
    if (!r || r.missing || r.redirect) continue;
    const value = r.value;
    const undone = reverted.has(m.revId);
    const edit: SlotEdit<K> = {
      revId: m.revId,
      timestamp: m.timestamp,
      undone,
      ...(m.actor ? { actor: m.actor } : {}),
      ...(m.actorKind ? { actorKind: m.actorKind } : {}),
      ...(before ? { parent: before } : {}),
    };
    if (!started) {
      started = true;
      prev = value;
      standing = value;
      continue;
    }
    if (eq(value, prev)) {
      if (!undone) standing = value;
      continue;
    }
    prev = value;
    if (!undone && eq(value, standing)) {
      restores.push(edit);
      continue;
    }
    edits.push(edit);
    if (!undone) standing = value;
  }
  return { edits, restores };
}

/** A stretch of edits close together, with the restores that fall inside it. */
export interface EditStretch<E> {
  edits: E[];
  restores: E[];
}

/**
 * Groups edits into stretches: each edit within `gapDays` of the one before
 * joins its stretch. A stretch is kept when it has `minEdits` or more and, with
 * `requireUndone` (the default), at least one undone. A restore belongs to a
 * stretch from its first edit to `restoreDays` past its last (2 by default:
 * the 48 hours in which an undo counts).
 *
 * @param edits edits in time order, as `slotEdits` gives
 * @param restores restores in time order, as `slotEdits` gives
 */
export function editStretches<E extends { timestamp: string; undone: boolean }>(
  edits: readonly E[],
  restores: readonly E[],
  options: { gapDays: number; minEdits: number; requireUndone?: boolean; restoreDays?: number },
): EditStretch<E>[] {
  const { gapDays, minEdits, requireUndone = true, restoreDays = 2 } = options;
  const groups: E[][] = [];
  for (const e of edits) {
    const last = groups[groups.length - 1];
    if (last && Date.parse(e.timestamp) - Date.parse(last[last.length - 1].timestamp) <= gapDays * DAY_MS) last.push(e);
    else groups.push([e]);
  }
  return groups
    .filter((g) => g.length >= minEdits && (!requireUndone || g.some((e) => e.undone)))
    .map((g) => {
      const from = Date.parse(g[0].timestamp);
      const until = Date.parse(g[g.length - 1].timestamp) + restoreDays * DAY_MS;
      return {
        edits: g,
        restores: restores.filter((r) => Date.parse(r.timestamp) >= from && Date.parse(r.timestamp) <= until),
      };
    });
}

/** A recorded change to a slot, with its value before and after. */
export interface SlotChange<V, I = string> {
  id: I;
  timestamp: string;
  before: V;
  after: V;
}

/**
 * The ids of changes undone within `hours` (48 by default): a change R, the
 * latest change S no more than `hours` after R that puts the slot back as it
 * stood before R, and every change between them. Values are compared by
 * `key` (the value itself by default), so a key that keeps only letters and
 * digits lets a removal undone by a reintroduction count. A change whose key
 * is the same before and after undoes nothing by itself.
 *
 * @param changes the slot's changes, oldest first
 */
export function undoneSlotChanges<V, I>(
  changes: readonly SlotChange<V, I>[],
  options: { hours?: number; key?: (value: V) => unknown } = {},
): Set<I> {
  const hours = options.hours ?? 48;
  const key = options.key ?? ((v: V) => v);
  const undone = new Set<I>();
  for (let i = 0; i < changes.length; i++) {
    const r = changes[i];
    const from = key(r.before);
    if (from === key(r.after)) continue;
    const start = Date.parse(r.timestamp);
    let last = -1;
    for (let j = i + 1; j < changes.length; j++) {
      if (Date.parse(changes[j].timestamp) - start > hours * HOUR_MS) break;
      if (key(changes[j].after) === from) last = j;
    }
    for (let k = i; k <= last; k++) undone.add(changes[k].id);
  }
  return undone;
}
