/** The options `refract delegation` accepts, kept free of analyzer imports for CLI startup. */

export const WHEN_RULES = {
  weakening: "the edit weakened the claim's certainty",
  strengthening: "the edit strengthened the claim's certainty",
  "direction-changed": "the edit moved certainty in either direction",
  "citation-removed": "a citation was removed",
  any: "every event on this page",
} as const;

export type WhenRule = keyof typeof WHEN_RULES;

export function isWhenRule(value: string): value is WhenRule {
  return Object.hasOwn(WHEN_RULES, value);
}

export class DelegationInputError extends Error {}
