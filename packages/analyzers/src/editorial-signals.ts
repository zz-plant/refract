import type { DeterministicFact, EvidenceEvent, EvidenceLayer, Revision } from "@refract-org/evidence-graph";
import { redactEditorIdentity } from "@refract-org/evidence-graph";
import type { TemplateType } from "./index.js";
import type { ProtectionLogRecord } from "./protection-tracker.js";
import { revertDetector } from "./revert-detector.js";
import type { ParsedContent } from "./structural-diffs.js";
import { buildParamChangeEvents, templateTracker } from "./template-tracker.js";

function templateTypeToPolicyDimension(type: TemplateType): string | null {
  switch (type) {
    case "citation":
      return "verifiability";
    case "neutrality":
      return "npov";
    case "blp":
      return "blp";
    case "dispute":
      return "due_weight";
    case "protection":
      return "protection";
    default:
      return null;
  }
}

/** Detect reverts, template changes, parameter changes, and protection log events. */
export function detectEditorialSignals(
  before: Revision,
  after: Revision,
  beforeParsed: ParsedContent,
  afterParsed: ParsedContent,
  isBrief: boolean,
  extraFacts: DeterministicFact[],
  protectionLogs: readonly ProtectionLogRecord[] = [],
  revertPatterns?: RegExp[],
  restoredRevisionId?: number,
): EvidenceEvent[] {
  const events: EvidenceEvent[] = [];

  const templateChanges = templateTracker.diffTemplates(beforeParsed.templates, afterParsed.templates);
  const isRevRevert = revertDetector.isRevert(after.comment, revertPatterns ? { patterns: revertPatterns } : undefined);

  for (const tpl of templateChanges) {
    if (tpl.type === "unchanged") continue;

    if (tpl.template.type === "protection") {
      events.push({
        eventType: "protection_changed",
        fromRevisionId: before.revId,
        toRevisionId: after.revId,
        section: "body",
        before: tpl.type === "removed" ? tpl.template.name : "",
        after: tpl.type === "added" ? tpl.template.name : "",
        deterministicFacts: [
          { fact: "protection_changed", detail: `name=${tpl.template.name} type=${tpl.type}` },
          ...extraFacts,
        ],
        layer: "policy_coded",
        timestamp: after.timestamp,
      });
      continue;
    }

    const policyDimension = templateTypeToPolicyDimension(tpl.template.type);
    const layer: EvidenceLayer = policyDimension ? "policy_coded" : "observed";
    events.push({
      eventType: tpl.type === "added" ? "template_added" : "template_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "body",
      before: "",
      after: isBrief ? "" : tpl.template.name,
      deterministicFacts: [
        { fact: "template_changed", detail: `name=${tpl.template.name} type=${tpl.type}` },
        ...(policyDimension
          ? [
              {
                fact: "policy_signal",
                detail: `dimension=${policyDimension} signal=${tpl.template.name.toLowerCase().replace(/\s+/g, "_")}`,
              },
            ]
          : []),
        ...extraFacts,
      ],
      layer,
      timestamp: after.timestamp,
    });
  }

  const paramChangeEvents = buildParamChangeEvents(
    beforeParsed.templates,
    afterParsed.templates,
    before.revId,
    after.revId,
    after.timestamp,
  );
  events.push(...paramChangeEvents);

  // A revert is found by its edit summary, by its text being identical to an
  // earlier revision's (restoredRevisionId), or both; one event either way,
  // with a fact for each basis that held.
  if (isRevRevert || restoredRevisionId !== undefined) {
    const redactedComment = !isBrief || isRevRevert ? redactEditorIdentity(after.comment) : "";
    events.push({
      eventType: "revert_detected",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "",
      before: "",
      after: isBrief ? "" : redactedComment,
      deterministicFacts: [
        ...(isRevRevert ? [{ fact: "revert_detected", detail: redactedComment }] : []),
        ...(restoredRevisionId !== undefined
          ? [{ fact: "identity_revert", detail: `restores=${restoredRevisionId}` }]
          : []),
        { fact: "policy_signal", detail: "dimension=edit_warring signal=revert_detected" },
        ...extraFacts,
      ],
      layer: "policy_coded",
      timestamp: after.timestamp,
    });
  }

  if (protectionLogs.length > 0) {
    const fromTs = new Date(before.timestamp).getTime();
    const toTs = new Date(after.timestamp).getTime();
    for (let i = 0; i < protectionLogs.length; i++) {
      const log = protectionLogs[i];
      const ts = new Date(log.timestamp).getTime();
      if (ts <= fromTs || ts > toTs) continue;
      events.push({
        eventType: "protection_changed",
        fromRevisionId: before.revId,
        toRevisionId: after.revId,
        section: "",
        before: "",
        after: log.action,
        deterministicFacts: [
          { fact: "protection_log_event", detail: `action=${log.action} logId=${log.logId}` },
          ...(log.level ? [{ fact: "protection_level", detail: `level=${log.level}` }] : []),
          ...(log.reasonCategory ? [{ fact: "protection_reason", detail: `category=${log.reasonCategory}` }] : []),
          ...(log.comment ? [{ fact: "protection_summary", detail: redactEditorIdentity(log.comment) }] : []),
          ...extraFacts,
        ],
        layer: "policy_coded",
        timestamp: log.timestamp,
      });
    }
  }

  return events;
}
