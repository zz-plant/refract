---
id: EVAL-02
status: proposed
priority: medium
dependencies: []
packages: ["eval", "cli"]
layer: L3
effort: small
---

# EVAL-02: Run the evaluation on fixed revisions

## What

Make `refract eval` read the revisions a benchmark case names, instead of whatever the page's latest revisions are that day.

## Why

Each case has a `revisionRange`, but all six are set to `0` to `0` and `packages/cli/src/commands/eval.ts` never reads the field. A score can change because someone edited the page, so two scores can't be compared.

## Where to look

- `benchmarkPages()` in `packages/eval/src/index.ts`
- `runEval` in `packages/cli/src/commands/eval.ts`, which calls `runAnalyze(test.pageTitle, "detailed")`

## Steps

1. Pick a range for each case that contains the events it expects.
2. Pass the range to `runAnalyze`.
3. Print the range next to each result.

## Limits

- Don't widen a case's expected events to fit the range. Pick another range.

## Done when

- [ ] Every case has a real range, and a test fails on one that is `0` to `0`
- [ ] Two runs a day apart give the same result
- [ ] `bun run ci` passes
