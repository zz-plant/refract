import type { EvidenceEvent } from "@refract-org/evidence-graph";
import type { Template, TemplateChange, TemplateTracker, TemplateType } from "./index.js";

const TEMPLATE_TYPE_MAP: Record<string, TemplateType> = {
  "citation needed": "citation",
  cn: "citation",
  citation: "citation",
  cite: "citation",
  fact: "citation",
  unreferenced: "citation",
  refimprove: "citation",
  "need citation": "citation",
  "primary sources": "citation",
  npov: "neutrality",
  pov: "neutrality",
  undue: "neutrality",
  blp: "blp",
  "blp sources": "blp",
  "living persons": "blp",
  disputed: "dispute",
  dispute: "dispute",
  contradict: "dispute",
  inconsistent: "dispute",
  cleanup: "cleanup",
  "copy edit": "cleanup",
  tone: "cleanup",
  wikify: "cleanup",
  merge: "cleanup",
  split: "cleanup",
  pp: "protection",
  protected: "protection",
  "pp-protected": "protection",
  "semi-protected": "protection",
};

/**
 * The default TemplateTracker: extracts each revision's templates with their parameters,
 * classifies each by kind, and diffs two revisions' templates into added, removed and unchanged.
 */
export const templateTracker: TemplateTracker = {
  /** Extract all unique templates from wikitext, classifying each by type. */
  extractTemplates(wikitext: string): Template[] {
    const templates: Template[] = [];
    const seen = new Set<string>();
    let nextOpen = wikitext.indexOf("{{");
    let nextClose = wikitext.indexOf("}}");
    let depth = 0;
    let start = -1;

    while (nextOpen >= 0 || nextClose >= 0) {
      if (nextOpen >= 0 && (nextClose < 0 || nextOpen < nextClose)) {
        if (depth === 0) {
          start = nextOpen;
        }
        depth++;
        const pos = nextOpen + 2;
        nextOpen = wikitext.indexOf("{{", pos);
        if (nextClose >= 0 && nextClose < pos) nextClose = wikitext.indexOf("}}", pos);
      } else {
        depth--;
        if (depth === 0 && start >= 0) {
          const raw = wikitext.slice(start, nextClose + 2);
          const inner = raw.slice(2, -2).trim();
          const firstBar = inner.indexOf("|");
          const firstName =
            firstBar >= 0
              ? inner.slice(0, firstBar).trim()
              : (() => {
                  const nl = inner.indexOf("\n");
                  return nl >= 0 ? inner.slice(0, nl).trim() : inner.trim();
                })();
          const name = firstName.toLowerCase().replace(/\s+/g, " ");

          const key = name;
          if (!seen.has(key)) {
            seen.add(key);
            const params = firstBar >= 0 ? parseParams(inner.slice(firstBar + 1)) : undefined;
            templates.push({
              name: firstName,
              type: classifyTemplate(name),
              params,
            });
          }
        }
        const pos = nextClose + 2;
        nextClose = wikitext.indexOf("}}", pos);
        if (nextOpen >= 0 && nextOpen < pos) nextOpen = wikitext.indexOf("{{", pos);
      }
    }

    return templates;
  },

  diffTemplates(before: Template[], after: Template[]): TemplateChange[] {
    const changes: TemplateChange[] = [];
    const beforeMap = new Map<string, Template>();
    const afterMap = new Map<string, Template>();

    for (const t of before) beforeMap.set(t.name.toLowerCase(), t);
    for (const t of after) afterMap.set(t.name.toLowerCase(), t);

    for (const [name, t] of afterMap) {
      if (!beforeMap.has(name)) {
        changes.push({ type: "added", template: t });
      } else {
        changes.push({ type: "unchanged", template: t });
      }
    }

    for (const [name, t] of beforeMap) {
      if (!afterMap.has(name)) {
        changes.push({ type: "removed", template: t });
      }
    }

    return changes;
  },
};

function classifyTemplate(name: string): TemplateType {
  return TEMPLATE_TYPE_MAP[name] ?? "other";
}

function parseParams(raw: string): Record<string, string> {
  const params: Record<string, string> = {};
  const parts = splitParams(raw);
  let unnamedIndex = 1;

  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex >= 0) {
      params[part.slice(0, eqIndex).trim()] = part.slice(eqIndex + 1).trim();
    } else {
      params[String(unnamedIndex)] = part.trim();
      unnamedIndex++;
    }
  }

  return params;
}

function splitParams(raw: string): string[] {
  const parts: string[] = [];
  let segStart = 0;
  let braceDepth = 0;
  let linkDepth = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    if (ch === 123 && raw.charCodeAt(i + 1) === 123) {
      braceDepth++;
      i++;
    } else if (ch === 125 && raw.charCodeAt(i + 1) === 125 && braceDepth > 0) {
      braceDepth--;
      i++;
    } else if (ch === 91 && raw.charCodeAt(i + 1) === 91 && linkDepth === 0) {
      linkDepth++;
      i++;
    } else if (ch === 93 && raw.charCodeAt(i + 1) === 93 && linkDepth > 0) {
      linkDepth--;
      i++;
    } else if (ch === 124 && braceDepth === 0 && linkDepth === 0) {
      parts.push(raw.slice(segStart, i).trim());
      segStart = i + 1;
    }
  }

  const tail = raw.slice(segStart).trim();
  if (tail) {
    parts.push(tail);
  }

  return parts;
}

export interface ParamChange {
  templateName: string;
  paramName: string;
  oldValue?: string;
  newValue?: string;
}

/**
 * Parameters added, removed or changed in templates present in both revisions, matched by template
 * name regardless of case.
 */
export function diffTemplateParams(before: Template[], after: Template[]): ParamChange[] {
  const changes: ParamChange[] = [];
  const beforeMap = new Map<string, Template>();
  const afterMap = new Map<string, Template>();

  for (const t of before) beforeMap.set(t.name.toLowerCase(), t);
  for (const t of after) afterMap.set(t.name.toLowerCase(), t);

  for (const [name, afterTmpl] of afterMap) {
    const beforeTmpl = beforeMap.get(name);
    if (!beforeTmpl || (!beforeTmpl.params && !afterTmpl.params)) continue;
    if (!beforeTmpl.params || !afterTmpl.params) continue;

    const beforeParams = normalizeParams(beforeTmpl.params);
    const afterParams = normalizeParams(afterTmpl.params);
    const allKeys = new Set([...Object.keys(beforeParams), ...Object.keys(afterParams)]);

    for (const key of allKeys) {
      const oldVal = beforeParams[key];
      const newVal = afterParams[key];

      if (oldVal === undefined && newVal !== undefined) {
        changes.push({ templateName: afterTmpl.name, paramName: key, newValue: newVal });
      } else if (oldVal !== undefined && newVal === undefined) {
        changes.push({ templateName: afterTmpl.name, paramName: key, oldValue: oldVal });
      } else if (oldVal !== newVal) {
        changes.push({ templateName: afterTmpl.name, paramName: key, oldValue: oldVal, newValue: newVal });
      }
    }
  }

  return changes;
}

/**
 * A template_parameter_changed event for each parameter diffTemplateParams finds between two
 * revisions' templates.
 */
export function buildParamChangeEvents(
  beforeTemplates: Template[],
  afterTemplates: Template[],
  fromRevId: number,
  toRevId: number,
  timestamp: string,
): EvidenceEvent[] {
  const changes = diffTemplateParams(beforeTemplates, afterTemplates);

  return changes.map((c) => ({
    eventType: "template_parameter_changed" as EvidenceEvent["eventType"],
    fromRevisionId: fromRevId,
    toRevisionId: toRevId,
    section: "body",
    before: c.oldValue ?? "",
    after: c.newValue ?? "",
    deterministicFacts: [
      {
        fact: "template_parameter_changed",
        detail: `template=${c.templateName} param=${c.paramName}${c.oldValue !== undefined ? ` old=${c.oldValue.slice(0, 100)}` : ""}${c.newValue !== undefined ? ` new=${c.newValue.slice(0, 100)}` : ""}`,
      },
    ],
    layer: "observed",
    timestamp,
  }));
}

function normalizeParams(params: Record<string, string>): Record<string, string | undefined> {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, val] of Object.entries(params)) {
    const nk = key.toLowerCase().trim();
    if (val === "") continue;
    normalized[nk] = val;
  }
  return normalized;
}

/** One occurrence of a template in wikitext, preserving repeated instances of the same template name. */
export interface TemplateInstance extends Template {
  /** Zero-based occurrence index among templates with the same normalized name. */
  occurrence: number;
  /** Deterministic instance key (`<normalizedName>#<occurrence>`). */
  instanceKey: string;
}

/**
 * Extract every top-level template occurrence in wikitext, including repeated templates
 * of the same name (unlike `templateTracker.extractTemplates`, which keeps only the first).
 */
export function extractAllTemplates(wikitext: string): TemplateInstance[] {
  if (!wikitext.includes("{{")) return [];
  const instances: TemplateInstance[] = [];
  const counts = new Map<string, number>();
  let i = 0;
  let depth = 0;
  let start = -1;

  while (i < wikitext.length) {
    if (wikitext[i] === "{" && wikitext[i + 1] === "{") {
      if (depth === 0) start = i;
      depth++;
      i += 2;
      continue;
    }
    if (wikitext[i] === "}" && wikitext[i + 1] === "}") {
      depth--;
      if (depth === 0 && start >= 0) {
        const inner = wikitext.slice(start + 2, i).trim();
        const firstBar = inner.indexOf("|");
        const firstName =
          firstBar >= 0
            ? inner.slice(0, firstBar).trim()
            : (() => {
                const nl = inner.indexOf("\n");
                return nl >= 0 ? inner.slice(0, nl).trim() : inner.trim();
              })();
        const normalized = firstName.toLowerCase().replace(/\s+/g, " ");
        const occurrence = counts.get(normalized) ?? 0;
        counts.set(normalized, occurrence + 1);
        const params = firstBar >= 0 ? parseParams(inner.slice(firstBar + 1)) : undefined;
        instances.push({
          name: firstName,
          type: classifyTemplate(normalized),
          params,
          occurrence,
          instanceKey: `${normalized}#${occurrence}`,
        });
      }
      i += 2;
      continue;
    }
    i++;
  }

  return instances;
}

/**
 * Diff parameters across all matched template instances (including 2nd..Nth repeated templates)
 * keyed by `instanceKey`.
 */
export function diffAllTemplateParams(
  before: readonly TemplateInstance[],
  after: readonly TemplateInstance[],
): Array<ParamChange & { instanceKey: string }> {
  const changes: Array<ParamChange & { instanceKey: string }> = [];
  const beforeMap = new Map<string, TemplateInstance>();
  for (const t of before) beforeMap.set(t.instanceKey, t);

  for (const afterTmpl of after) {
    const beforeTmpl = beforeMap.get(afterTmpl.instanceKey);
    if (!beforeTmpl?.params || !afterTmpl.params) continue;
    const beforeParams = normalizeParams(beforeTmpl.params);
    const afterParams = normalizeParams(afterTmpl.params);
    const allKeys = new Set([...Object.keys(beforeParams), ...Object.keys(afterParams)]);
    for (const key of allKeys) {
      const oldVal = beforeParams[key];
      const newVal = afterParams[key];
      if (oldVal !== newVal) {
        changes.push({
          instanceKey: afterTmpl.instanceKey,
          templateName: afterTmpl.name,
          paramName: key,
          ...(oldVal !== undefined ? { oldValue: oldVal } : {}),
          ...(newVal !== undefined ? { newValue: newVal } : {}),
        });
      }
    }
  }

  return changes;
}
