import type { EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import type { AuthConfig } from "@refract-org/ingestion";
import { attributionLines } from "../attribution.js";
import { runAnalyze } from "./analyze.js";

const CLAIM_EVENT_TYPES = new Set([
  "sentence_first_seen",
  "sentence_removed",
  "sentence_modified",
  "sentence_reintroduced",
]);

const EVENT_COLORS: Record<string, string> = {
  sentence_first_seen: "#4caf50",
  sentence_reintroduced: "#8bc34a",
  sentence_removed: "#f44336",
  citation_added: "#00bcd4",
  citation_removed: "#e91e63",
  citation_replaced: "#ff5722",
};

export async function runVisualize(
  pageTitle: string,
  format: string,
  showAll?: boolean,
  apiUrl?: string,
  auth?: AuthConfig,
): Promise<void> {
  const { events, revisions, attribution } = await runAnalyze(
    pageTitle,
    "detailed",
    undefined,
    undefined,
    undefined,
    false,
    apiUrl,
    undefined,
    undefined,
    auth,
  );

  if (events.length === 0) {
    console.log("No changes to draw.");
    return;
  }

  const sortedRevs = [...revisions].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const filteredEvents = showAll ? events : events.filter((e) => CLAIM_EVENT_TYPES.has(e.eventType));

  if (filteredEvents.length === 0) {
    console.log(
      showAll ? "No changes to draw." : "No sentence changes to draw. Add --all to draw every kind of change.",
    );
    return;
  }

  if (format === "dot") {
    for (const line of attributionLines(attribution)) console.log(`// ${line}`);
    printDot(sortedRevs, filteredEvents);
  } else {
    // Mermaid takes comments after the line that names the diagram, not before it.
    printMermaid(
      sortedRevs,
      filteredEvents,
      attributionLines(attribution).map((line) => `%% ${line}`),
    );
  }
}

function eventLabel(event: EvidenceEvent): string {
  const label = event.eventType.replace(/_/g, " ");
  const text = event.after ? event.after.slice(0, 60) : event.before.slice(0, 60);
  if (text) return `${label}: ${text}${text.length >= 60 ? "..." : ""}`;
  return label;
}

function printMermaid(revisions: Revision[], events: EvidenceEvent[], comments: readonly string[]): void {
  console.log("graph LR");
  for (const comment of comments) console.log(comment);
  console.log();

  const labels: string[] = [];

  for (let i = 0; i < revisions.length; i++) {
    const r = revisions[i];
    const nodeId = `R${r.revId}`;
    const date = r.timestamp.slice(0, 10);
    labels.push(`  ${nodeId}["rev ${r.revId}<br/>${date}"]`);
  }

  for (let i = 0; i < revisions.length - 1; i++) {
    const from = revisions[i];
    const to = revisions[i + 1];
    const revEvents = events.filter((e) => e.fromRevisionId === from.revId && e.toRevisionId === to.revId);
    if (revEvents.length === 0) {
      labels.push(`  R${from.revId} --> R${to.revId}`);
    } else {
      const subgraphId = `SG${from.revId}`;
      labels.push(`  subgraph ${subgraphId}["rev ${from.revId} → rev ${to.revId}"]`);
      for (const ev of revEvents) {
        const evId = `E${ev.fromRevisionId}_${ev.toRevisionId}_${ev.eventType.replace(/[^a-z]/g, "_")}`;
        const color = EVENT_COLORS[ev.eventType] ?? "#999";
        const label = eventLabel(ev).replace(/"/g, "#quot;");
        labels.push(`    ${evId}["${label}"]`);
        labels.push(`    style ${evId} fill:${color},stroke:#333,stroke-width:1px`);
      }
      labels.push(`  end`);
      if (i < revisions.length - 2) {
        const nextRev = revisions[i + 1];
        labels.push(`  ${subgraphId} --> R${nextRev.revId}`);
      }
    }
  }

  for (const r of revisions) {
    labels.push(`  style R${r.revId} fill:#e3f2fd,stroke:#1565c0,stroke-width:2px`);
  }

  console.log(labels.join("\n"));
}

function printDot(revisions: Revision[], events: EvidenceEvent[]): void {
  console.log("digraph {");
  console.log("  rankdir=LR;");
  console.log('  node [shape=box, style="rounded,filled", fillcolor="#e3f2fd"];');
  console.log();

  for (const r of revisions) {
    const date = r.timestamp.slice(0, 10);
    console.log(`  "rev_${r.revId}" [label="rev ${r.revId}\\n${date}"];`);
  }

  for (let i = 0; i < revisions.length - 1; i++) {
    const from = revisions[i];
    const to = revisions[i + 1];
    const revEvents = events.filter((e) => e.fromRevisionId === from.revId && e.toRevisionId === to.revId);

    if (revEvents.length === 0) {
      console.log(`  "rev_${from.revId}" -> "rev_${to.revId}";`);
    } else {
      const evLabels = revEvents.map((e) => eventLabel(e).replace(/"/g, '\\"'));
      const label = evLabels.join("\\n");
      const color = EVENT_COLORS[revEvents[0].eventType] ?? "#999";
      console.log(
        `  "rev_${from.revId}" -> "rev_${to.revId}" [label="${label}", color="${color}", fontcolor="${color}"];`,
      );
    }
  }

  console.log("}");
}
