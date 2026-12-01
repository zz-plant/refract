/**
 * Edit summaries, log comments and talk-page summaries name editors: MediaWiki's
 * own revert summaries read "Reverted edits by [[Special:Contributions/X|X]]
 * ([[User talk:X|talk]]) to last revision by Y", and tools write "Revert to
 * revision 123 dated … by X using popups". Events carry no editor identity, so
 * any such text is passed through this before it reaches an event.
 *
 * What is replaced with `[editor]`:
 * - links into the user, user talk and contributions namespaces, with or
 *   without an interwiki prefix (`[[:en:User:X]]`, `[[w:User talk:X|talk]]`),
 *   under any of the names 34 Wikipedia editions give them (`[[Benutzer:X]]`,
 *   `[[Usuario discusión:X]]`, `[[Spezial:Beiträge/X]]`, `[[UT:X]]`), from
 *   editor-namespaces.ts, including a link the 255-character limit on a
 *   summary cut off before its closing brackets;
 * - temporary account names (`~2026-14190-71`), which name a logged-out
 *   editor as an IP address did;
 * - `{{user|X}}`-style user templates;
 * - IPv4 and IPv6 addresses, which name logged-out editors;
 * - the name after "by" when "by" follows edit(s), revision(s) or version(s)
 *   (with or without a revision ID), change(s), or a time of day, as in every default revert summary, and the name before
 *   "moved page" in a move summary;
 * - the editor a revert restored, where a default revert summary names them in
 *   prose rather than a link: "till senaste version av X", "a la última edición
 *   de X", "к версии X", "X による版", "jehož autorem je „X“", and the same for
 *   the other editions' rollback, undo, pending-changes and Twinkle summaries
 *   (RESTORED_TO below), and navigation popups' "… de X usando popups";
 * - a bot's name opening its own summary ("MalarzBOT: poprawki").
 *
 * The rest of the text is kept: the revert pattern, the revision IDs and the
 * reason given. "by" elsewhere ("caused by fire") is left alone, so a name an
 * editor typed into free prose is not caught.
 */

import { CONTRIBUTIONS_ALIASES, SPECIAL_NAMESPACE_NAMES, USER_NAMESPACE_NAMES } from "./editor-namespaces.js";

const EDITOR = "[editor]";

/** Names as one alternation: regex characters escaped, a space or underscore matching either. */
const alternation = (names: readonly string[]) =>
  names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[ _]+")).join("|");

// An optional leading colon and interwiki prefixes: [[:en:User:X]], [[w:de:Benutzer:X]].
const LINK_START = String.raw`\[\[\s*:?(?:[a-z-]{1,12}\s*:\s*)*`;
// The rest of the link, to its closing brackets, or to the end of a summary cut off inside it.
const LINK_REST = String.raw`[^\]]*(?:\]\]|$)`;
// [[User:X]], [[User talk:X|talk]], [[Benutzerin Diskussion:X]], [[UT:X|обс.]]. Captures the
// page after the namespace and the label, so a tool's page in its author's user space keeps its label.
const USER_LINK = new RegExp(
  `${LINK_START}(?:${alternation(USER_NAMESPACE_NAMES)})\\s*:([^\\]|]*)(?:\\|([^\\]]*))?(?:\\]\\]|$)`,
  "giu",
);

/**
 * A user link becomes `[editor]`, except a link to a subpage whose label does not name the user:
 * `[[Benutzer:Aka/Tippfehler|Tippfehler entfernt]]` and `[[Usuario:Benjavalero/Replacer|Replacer]]`
 * name a tool, which is kept, while the user is dropped with the link.
 */
function redactUserLink(_link: string, page: string, label: string | undefined): string {
  const slash = page.indexOf("/");
  if (slash < 0 || label === undefined) return EDITOR;
  const user = page.slice(0, slash).trim().toLowerCase();
  const text = label.trim();
  if (!text || !user || text.toLowerCase().includes(user)) return EDITOR;
  return text;
}
// [[Special:Contributions/X|X]], [[Spezial:Beiträge/X]], [[特:기여/X]]
const CONTRIBUTIONS_LINK = new RegExp(
  `${LINK_START}(?:${alternation(SPECIAL_NAMESPACE_NAMES)})\\s*:\\s*(?:${alternation(CONTRIBUTIONS_ALIASES)})\\s*/${LINK_REST}`,
  "giu",
);
// ~2026-14190-71: a temporary account, MediaWiki's name for a logged-out editor since 2025.
const TEMPORARY_ACCOUNT = /~\d{4}-\d+(?:-\d+)*(?![\d-])/g;

// {{user|X}}, {{userlinks|X}}, {{IP user|…}}: templates whose argument is an editor.
const USER_TEMPLATE = /\{\{\s*(?:user|userlinks|user-multi|ip|iplinks|ip user|vandal|noping|ping|u)\s*\|[^{}]*\}\}/giu;

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
// Eight groups, or fewer with "::" standing for the rest. A time of day such
// as 04:35:51 has neither, so it is left alone.
const IPV6 =
  /\b(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?)(?![0-9a-f:])/gi;

// The name after "by": runs until a word or mark that ends it.
const NAME = String.raw`(?!\[editor\])[^\n()\[\]:;,|]+?`;
const NAME_END = String.raw`(?=\s+(?:using|to|with|via|per|and|from|on|as|in|at)\b|\s*[()\[\]:;,|]|\s+[-–—]\s|\s*$)`;
const BY_EDITOR = new RegExp(
  String.raw`(\b(?:edits?|(?:revisions?|versions?|rev\.?|changes?|contributions?)(?:\s+\d+)?|\d{1,2}:\d{2}(?::\d{2})?(?:\s*\(UTC\))?)\s+by\s+)${NAME}${NAME_END}`,
  "giu",
);
// A name in prose: not a redaction already, not starting with a digit or space, and stopping at
// punctuation, quotes or brackets. Names can hold spaces ("Lost in subtitles").
const PROSE_NAME = String.raw`(?!\[editor\])[^\s\d()\[\]|;:,.!?„“”"«»][^\n()\[\]|;:,!?„“”"«»]*?`;
// Where such a name ends: punctuation, a bracket, a quote, the end, or a word that follows it.
const PROSE_END = String.raw`(?=\s*(?:[.;:,!?()\[\]„“”"«»]|$)|\s+(?:wiederhergestellt|tramite|using|usando|via|with|z dnia|برگردانده|برگردانی|انجام|بود)(?![\p{L}]))`;

/**
 * Words that come right before the editor a default revert summary says it restored, by edition,
 * from MediaWiki:Revertpage, Undo-summary, the pending-changes rejection and Twinkle's rollback as
 * they read on each wiki in 2026. English's "to last version by X" is caught by BY_EDITOR.
 */
const RESTORED_TO = [
  String.raw`(?:senaste|sista) version(?:en)? av`, // sv
  String.raw`última (?:edición|versión|revisión|revisão|versão) de`, // es, pt
  String.raw`(?:edición|edição|revisión|revisão|versión|versão) \d+ de`, // es, pt
  String.raw`نسخة \d+ من`, // ar, pending changes
  String.raw`آخر نسخة بواسطة`, // ar
  String.raw`نسخه[ٔی]? \d+ توسط`, // fa, pending changes
  String.raw`autorstwa`, // pl: "authored by"
  String.raw`до зробленого`, // uk
  String.raw`відновлено версію \d+`, // uk, pending changes
  String.raw`к версии`, // ru
  String.raw`revisi (?:terakhir|\d+) oleh`, // id
  String.raw`jehož autorem je`, // cs, which quotes the name: „X“
  String.raw`versione (?:precedente|\d+(?: datata [\d: -]+)?) di`, // it, rollback and popups
  String.raw`phiên bản cuối của`, // vi
  String.raw`לעריכה האחרונה של`, // he
  String.raw`(?:letzte |die )?Version(?: \d+)? von`, // de
  String.raw`laatste versie van`, // nl
  String.raw`dernière version de`, // fr
  // Navigation popups: "Revertir a la revisión N con fecha de 2019-01-08 15:46:53 de X usando …"
  String.raw`\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)? (?:de|por|par|di|von|by)`,
  String.raw`wersji (?:poprzedzającej wersję )?autora`, // pl popups
  String.raw`به آخرین نسخه توسط`, // fa Twinkle
  String.raw`به نسخهٔ? \d+ از`, // fa
  String.raw`(?:Revertidas|Desfeitas?|Rv\.?) (?:as )?edições de`, // pt: the editor reverted
];
const RESTORED_TO_EDITOR = new RegExp(`((?:${RESTORED_TO.join("|")})\\s+„?)${PROSE_NAME}${PROSE_END}`, "giu");
// Editions that put the editor's name before the words: tr "…, X tarafından değiştirilmiş" and
// Twinkle's "X tarafından yapılmış 1 değişiklik geri alındı", fa "تغییری که X انجام داده بود", ja
// "を X による版へ", ko "편집을 X의 마지막 판으로".
const RESTORED_BEFORE = new RegExp(
  String.raw`((?:^|,|تغییری که|を|을)\s*)${PROSE_NAME}(?=\s*(?:tarafından (?:değiştirilmiş|yapılmış)|انجام داده|による版)|의 마지막 판)`,
  "giu",
);
// A bot that opens its own summary with its name: "MalarzBOT: poprawki", "SeroBOT: …".
const BOT_PREFIX = /^[\p{L}\p{N}_.-]{2,}bot(?=\s*:)/iu;

// "X moved page [[A]] to [[B]]" (and the older "X moved [[A]] to [[B]]").
const MOVER = /^[^\n[\]]+?(?=\s+moved\s+(?:page\s+)?\[\[)/iu;
// What a removed user-talk link leaves behind: "[editor] ([editor])".
const TALK_LEFTOVER = /\(\s*(?:\[editor\]\s*(?:[|·]\s*)?)+\)/gu;
const BARE_TALK = /\(\s*talk(?:\s*[|·]\s*contribs?)?\s*\)/giu;

export function redactEditorIdentity(text: string): string {
  if (!text) return text;
  return text
    .replace(USER_LINK, redactUserLink)
    .replace(CONTRIBUTIONS_LINK, EDITOR)
    .replace(TEMPORARY_ACCOUNT, EDITOR)
    .replace(USER_TEMPLATE, EDITOR)
    .replace(IPV4, EDITOR)
    .replace(IPV6, EDITOR)
    .replace(BY_EDITOR, `$1${EDITOR}`)
    .replace(RESTORED_TO_EDITOR, `$1${EDITOR}`)
    .replace(RESTORED_BEFORE, `$1${EDITOR}`)
    .replace(BOT_PREFIX, EDITOR)
    .replace(MOVER, EDITOR)
    .replace(TALK_LEFTOVER, "")
    .replace(BARE_TALK, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([:;,])/g, "$1")
    .trim();
}
