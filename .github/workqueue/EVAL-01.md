---
id: EVAL-01
status: proposed
priority: high
dependencies: []
packages: ["eval"]
layer: L3
effort: medium
---

# EVAL-01: Check the evaluation's labels against their sources

## What

Open the source behind each of the five labels in `packages/eval/src/ground-truth.ts`, and correct or delete every label the source doesn't support. Do the same for `packages/eval/manual-labels.json`, or delete that file.

## Why

`refract eval --ground-truth builtin` scores the analyzers against these labels, so a wrong label makes the score meaningless. Some look like placeholders:

- `darth-vader-lightsaber-merge` links to `oldid=12345`.
- `manual-labels.json` says it is unverified, was filled in from Refract's own classifier, and is read by nothing. Its revision IDs go up in steps of a hundred.

## Where to look

- `packages/eval/src/ground-truth.ts`, and `packages/eval/src/__tests__/ground-truth.test.ts`
- `validateAgainstGroundTruth` in `packages/eval/src/index.ts`, for how a label is used

## Steps

1. For each label, find the discussion or log entry it describes. Compare the date, the outcome and the section.
2. Replace the link with one to a fixed revision or log entry.
3. Delete a label that has no source, and say so in the pull request.
4. Find a real example for each one deleted, so there are still at least five.

## Limits

- A label records something people decided in public. Never write one from Refract's output.
- This needs access to Wikipedia and Fandom.

## Done when

- [ ] Every label links to a fixed revision or log entry that says what the label says
- [ ] `manual-labels.json` is checked and used, or gone
- [ ] `bun run ci` passes
