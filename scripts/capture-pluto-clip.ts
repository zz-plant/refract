/**
 * Draws docs/examples/pluto.svg, the README's opening clip, from the captured Pluto events: one
 * frame for each wording of the article's first sentence on 24 August 2006, at the time it was saved.
 * `--check` fails when the saved drawing no longer matches the events.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { EvidenceEvent } from "@refract-org/evidence-graph";

const examples = new URL("../docs/examples/", import.meta.url);
const output = new URL("pluto.svg", examples);
const events: EvidenceEvent[] = readFileSync(new URL("pluto-events.ndjson", examples), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const pairs: { revisions: { revId: number; timestamp: string }[] }[] = JSON.parse(
  readFileSync(new URL("pluto-revisions.json", examples), "utf8"),
);
const revisions = pairs.flatMap((pair) => pair.revisions);

const first = events[0];
const start = revisions.find((revision) => revision.revId === first.fromRevisionId);
if (!start || first.eventType !== "sentence_removed")
  throw new Error("The Pluto events no longer start with the wording that was replaced");

const wordings = [
  { at: start.timestamp, revision: first.fromRevisionId, text: first.before },
  ...events
    .filter((event) => event.after)
    .map((event) => ({ at: event.timestamp, revision: event.toRevisionId, text: event.after })),
];

const PIVOT = " the ninth and smallest";
const SECONDS = 2.6;
const total = wordings.length * SECONDS;
const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const minutes = (iso: string) => Date.parse(iso) / 60_000;
const from = minutes(wordings[0].at);
const span = minutes(wordings[wordings.length - 1].at) - from;
const x = (iso: string) => Math.round(48 + ((minutes(iso) - from) / span) * 864);

function wrap(text: string, width: number): string[] {
  const lines = [""];
  for (const word of text.split(" ")) {
    const line = lines[lines.length - 1];
    if (line && line.length + word.length + 1 > width) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines;
}

const frames = wordings.map((wording, index) => {
  const cut = wording.text.indexOf(PIVOT);
  if (!wording.text.startsWith("Pluto ") || cut < 0)
    throw new Error(`Revision ${wording.revision} no longer has the sentence this clip follows`);
  const verb = wording.text.slice("Pluto ".length, cut);
  const lines = wrap(wording.text.slice(cut + 1), 88);
  if (lines.length > 4) throw new Error(`Revision ${wording.revision} needs more room than the clip has`);
  return `<g class="f" style="animation-delay:${(index * SECONDS).toFixed(1)}s">
    <text x="48" y="112" font-size="25" fill="#94a3b8"><tspan font-weight="700" fill="#f8fafc">${wording.at.slice(11, 16)}</tspan> UTC</text>
    <text x="912" y="112" text-anchor="end" font-size="18" fill="#94a3b8">revision ${wording.revision}</text>
    <text x="48" y="178" font-size="42" font-weight="700" fill="#f8fafc">Pluto <tspan fill="#fbbf24">${escapeXml(verb)}</tspan></text>
    ${lines.map((line, row) => `<text x="48" y="${222 + row * 30}" font-size="20" fill="#cbd5e1">${escapeXml(line)}</text>`).join("\n    ")}
    <circle cx="${x(wording.at)}" cy="374" r="11" fill="#fbbf24"/>
  </g>`;
});

const share = (100 / wordings.length).toFixed(3);
const fade = (100 / wordings.length + 0.8).toFixed(3);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 440" role="img" aria-labelledby="title desc">
  <title id="title">Wikipedia's first sentence about Pluto, August 24, 2006</title>
  <desc id="desc">In under an hour the wording goes from "Pluto is the ninth and smallest" to "Pluto was considered the ninth and smallest", through ${wordings.length - 2} versions in between.</desc>
  <style>
    .f { opacity: 0; animation: show ${total.toFixed(1)}s linear infinite; }
    @keyframes show { 0% { opacity: 0 } 0.8% { opacity: 1 } ${share}% { opacity: 1 } ${fade}% { opacity: 0 } 100% { opacity: 0 } }
    @media (prefers-reduced-motion: reduce) { .f { animation: none } .f:last-of-type { opacity: 1 } }
  </style>
  <rect width="960" height="440" rx="14" fill="#0f172a"/>
  <g font-family="system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif">
    <text x="48" y="58" font-size="20" fill="#94a3b8">Wikipedia, “Pluto”, first sentence · August 24, 2006</text>
    <path d="M48 374H912" stroke="#475569" stroke-width="3"/>
    ${wordings.map((wording) => `<circle cx="${x(wording.at)}" cy="374" r="6" fill="#64748b"/>`).join("")}
    <text x="48" y="412" font-size="16" fill="#94a3b8">${wordings[0].at.slice(11, 16)}</text>
    <text x="912" y="412" text-anchor="end" font-size="16" fill="#94a3b8">${wordings[wordings.length - 1].at.slice(11, 16)}</text>
    <text x="480" y="412" text-anchor="middle" font-size="16" fill="#94a3b8">Text by Wikipedia contributors, CC BY-SA 4.0</text>
  ${frames.join("\n  ")}
  </g>
</svg>\n`;

if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== svg)
    throw new Error("Stale example: pluto.svg; regenerate with bun scripts/capture-pluto-clip.ts");
  console.log("Checked the Pluto clip.");
} else {
  writeFileSync(output, svg);
  console.log("Drew the Pluto clip.");
}
