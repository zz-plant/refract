---
title: "Export formats: bundles and manifests"
description: "An evidence bundle contains the input revisions and output events for a page observation, with a SHA-256 hash (bundleHash) of the rest of the bundle. The…"
---

## Evidence bundle (`--bundle`)

An evidence bundle contains the input revisions and output events for a page observation, with a SHA-256 hash (`bundleHash`) of the rest of the bundle. The hash is not a signature: it catches a copy that was damaged or edited without recomputing it, but anyone who edits the bundle can recompute it. To detect deliberate edits, send or publish the hash separately from the file.

```bash
refract export "Earth" --bundle > earth-bundle.json
```

```json
{
  "format": "refract-evidence-bundle/v1",
  "generatedAt": "2025-05-15T10:00:00.000Z",
  "pageTitle": "Earth",
  "revisionRange": { "from": 1289400000, "to": 1290100000 },
  "inputRevisions": [ ... ],
  "outputEvents": [ ... ],
  "attribution": { "pageTitle": "Earth", "license": "CC BY-SA 4.0", ... },
  "bundleHash": "a1b2c3d4e5f6..."
}
```

Use bundles to pass events together with the revisions they were derived from. The browser viewer accepts both `refract-evidence-bundle/v1` and `refract-verification-bundle/v1` files, labels the integrity value each carries, and rejects unknown `format` values instead of guessing. JSON Schema for both bundles, the replay manifest, events, run receipts and review reports is published in `@refract-org/evidence-graph/schemas/*.json` (also served as MCP resources).

## Replay manifest (`--manifest`)

A replay manifest is a Merkle tree of event hashes that lets you verify the exact set of events without sending the full payload. Each event's hash is a leaf in the tree; the root hash represents the complete observation.

![Merkle tree verification](merkle-tree.svg)

```bash
refract export "Earth" --manifest > earth-manifest.json
```

```json
{
  "format": "refract-replay-manifest/v1",
  "generatedAt": "2025-05-15T10:00:00.000Z",
  "pageTitle": "Earth",
  "analyzerVersions": { "refract": "0.5.17" },
  "inputRevisionHashes": [ ... ],
  "outputEventHashes": [ "0737234eb11ab883", ... ],
  "merkleRoot": "abc...",
  "manifestHash": "def..."
}
```

Each event hash is the event's `createEventIdentity` (or its `eventId`, if it carries one): the first 16 hex characters of a SHA-256 over its type, revision IDs, section, before and after text, timestamp and facts. The same Refract version over the same revision range (`--from`, `--to`) gives the same event hashes and the same `merkleRoot`; `manifestHash` also covers `generatedAt`, so it differs between runs.

Use manifests when you need lightweight integrity verification — for example, checking whether an observation has changed without re-downloading all events. The `@refract-org/evidence-graph` package exports `createReplayManifest`, `buildMerkleTree`, `getMerkleProof`, and `verifyMerkleProof` for programmatic use.

## Verification bundle with Merkle proofs (`--proof`)

A verification bundle puts three things in one JSON file:

1. The replay manifest (input revision hashes, analyzer versions, event hashes, their Merkle root, and the manifest hash).
2. The events.
3. A Merkle inclusion proof for each event hash: the leaf hash, the sibling hashes up the tree, and the root they produce.

```bash
refract export "Earth" --proof > earth-proof.json
```

```json
{
  "format": "refract-verification-bundle/v1",
  "exportedAt": "2026-09-26T00:00:00Z",
  "manifest": {
    "pageTitle": "Earth",
    "merkleRoot": "a3b4c5...",
    "manifestHash": "d6e7f8...",
    "inputRevisionHashes": [ ... ],
    "outputEventHashes": [ ... ]
  },
  "events": [ ... ],
  "proofs": [
    {
      "leafHash": "e1...",
      "leafIndex": 0,
      "siblings": [ ... ],
      "rootHash": "a3b4c5..."
    }
  ],
  "attribution": { "pageTitle": "Earth", "license": "CC BY-SA 4.0", ... }
}
```

### Checking a bundle

`refract verify` checks a bundle offline:

```bash
refract verify earth-proof.json

# Also write the result as an HTML file
refract verify earth-proof.json --html receipt.html
```

It recomputes the manifest hash and recomputes the Merkle root from the manifest's event hashes. It rehashes each event the way the export did and compares the result with the hash listed at the event's index; if an event carries an `eventId`, its content must hash to that ID. It checks that each listed hash has one proof, for that hash and index, that hashes up to the manifest's Merkle root. It reports each failure with its index and exits 1 if any check fails. `receipt.html` is a single HTML file with the result, the manifest's hashes, and a row per event showing its hash check and its proof check.

Up to 0.5.17, `verify` did not rehash the events or compare a proof's root with the manifest's, so a bundle with an edited event, a missing proof, or a proof ending at another root passed.

What it does not check:

- The bundle's and the events' `attribution` (the page, its links and license), and event fields outside the event hash: `layer`, `claimId`, `schemaVersion`, the semantic enrichment fields (`editMagnitude`, `contentChange`, `keyTerms`, `certaintyProfile`, `directionSignal`, `quantitativeFindings`), each fact's `provenance` and `sourceSpan`, and `modelInterpretation`. Edits to them pass.
- That the events are what Refract derives from the page's revisions. The bundle holds only the revisions' hashes.
- Who made the bundle, unless it is signed and you pass `--public-key`. Without a signature, anyone who edits the bundle can recompute every hash, and a pass shows only that it is internally consistent. To detect edits, check a signature, compare its Merkle root with one you received separately, or re-run the same Refract version over the same revision range and compare roots.

### Signed bundles

`--sign-key` adds an Ed25519 signature over the bundle's `manifestHash`. The
manifest hash covers the input revision hashes, the analyzer versions, the
event hashes and their Merkle root, so a bundle that verifies and carries a
signature made with your key shows that whoever holds the key published
exactly these events.

```bash
openssl genpkey -algorithm ed25519 -out refract-key.pem
openssl pkey -in refract-key.pem -pubout -out refract-key.pub.pem

refract export "Earth" --proof --sign-key refract-key.pem > earth-proof.json
refract verify earth-proof.json --public-key refract-key.pub.pem
```

```json
"signature": {
  "algorithm": "ed25519",
  "signs": "manifestHash",
  "keyId": "f4eb478111e3f75c",
  "publicKey": "MCowBQYDK2VwAyEA…",
  "value": "…"
}
```

`keyId` is the first 16 hex characters of SHA-256 over the public key's SPKI
DER encoding. The bundle carries its public key, which says which key signed it
and nothing about whose key that is. Publish the public key somewhere readers
already trust, and verify with `--public-key`: `verify` then fails a bundle that
is unsigned, signed with another key, or changed after signing. Without
`--public-key`, a signature is checked against the key the bundle carries,
which catches a manifest changed after signing but not a bundle re-signed with
someone else's key. The signature covers what the manifest covers and nothing
more: the fields listed above as outside the event hash are not signed either.
`signVerificationBundle` and `verifyBundleSignature` are exported from
`@refract-org/evidence-graph`.
