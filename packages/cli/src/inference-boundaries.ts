import type { InferenceBoundary } from "@refract-org/evidence-graph";

/** The classification boundaries `refract classify` accepts. */
export const INFERENCE_BOUNDARIES = [
  "revert",
  "sentence_similarity",
  "heuristic",
  "template_signal",
  "activity_spike",
] as const satisfies readonly InferenceBoundary[];
