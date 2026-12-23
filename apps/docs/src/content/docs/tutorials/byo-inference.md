---
title: "Tutorial: BYO-inference with real models"
description: "Replace Refract's default mechanical heuristics with a model at any BYO-inference boundary. Compare model output against the default, and audit which path…"
---

## Goal

Replace Refract's default mechanical heuristics with a model at any BYO-inference
boundary. Compare model output against the default, and audit which path was taken.

## What BYO-inference means

Every analyzer threshold is a judgment call: what counts as a revert, how similar two
sentences must be to count as "modified," how much activity counts as a spike. The
built-in rules work offline, and at any of 5 typed boundaries you can use a model
instead.

The `source` field of each result shows which one was used:
`"default"` or `"model"`.

## Step 1: See the default heuristics

Run a classification without a model:

```bash
refract classify revert --input '{"comment":"reverted vandalism"}'
```

Output:
```json
{
  "boundary": "revert",
  "output": { "isRevert": true },
  "confidence": 0.85,
  "source": "default"
}
```

`source: "default"` means the built-in rule was used: the comment
matches one of the six patterns `refract analyze` uses for `revert_detected`
(`revert…`, `undid revision`, `rvv`, `rollback`, `restore…`, `[[WP:ROLLBACK]]`). No API call was made. The `confidence` of a default result is a fixed
number per rule, not a measurement.

## Step 2: Plug in a model

Set your API key and endpoint:

```bash
export REFRACT_INFERENCE_API_KEY="sk-..."
export REFRACT_INFERENCE_ENDPOINT="https://api.openai.com/v1/chat/completions"
export REFRACT_INFERENCE_MODEL="gpt-4o-mini"
```

A model is called only when an API key is set, by the variable or by `--api-key`.
Without one, you get the default rule, even if you set `--endpoint` and `--model`.

Or pass the endpoint and model as flags:

```bash
refract classify revert \
  --input '{"comment":"reverted vandalism"}' \
  --endpoint https://api.openai.com/v1/chat/completions \
  --model gpt-4o-mini
```

Output:
```json
{
  "boundary": "revert",
  "output": { "isRevert": true },
  "source": "model",
  "answer": "yes",
  "model": "gpt-4o-mini-2024-07-18"
}
```

`source: "model"` means the model classified the boundary. `answer` is its reply,
word for word, and `model` is the model name the endpoint returned, so you can check
the result against the actual reply. A model result has no `confidence`, because the
prompt asks only for an answer and no number comes back with it.

The reply must begin with an answer the prompt allows (`yes`, `**No**.` and
`major_addition` do; `I think yes` does not). Otherwise `output` is empty and
`note` gives the reason.

## Step 3: Try different providers

Refract works with any OpenAI-compatible API:

### DeepSeek

```bash
refract classify revert \
  --input '{"comment":"rv unexplained removal"}' \
  --endpoint https://api.deepseek.com/v1/chat/completions \
  --model deepseek-chat
```

### Local Ollama

```bash
# Start Ollama locally
ollama serve

# Run with a local model
refract classify revert \
  --input '{"comment":"undo previous edit"}' \
  --endpoint http://localhost:11434/v1/chat/completions \
  --model llama3 \
  --api-key ollama   # Ollama ignores the value, but Refract needs one to call a model
```

### Anthropic (via proxy)

```bash
refract classify revert \
  --input '{"comment":"rvv"}' \
  --endpoint https://your-anthropic-proxy/v1/chat/completions \
  --model claude-3-haiku
```

Any endpoint with a `chat/completions` API works, so you can switch providers whenever
you like.

## Step 4: Compare model vs default

Run the same classification with and without a model and compare:

```bash
# Default
refract classify sentence_similarity \
  --input '{"before":"Earth is the third planet from the Sun","after":"Earth orbits the Sun as the third planet"}'

# Model
refract classify sentence_similarity \
  --input '{"before":"Earth is the third planet from the Sun","after":"Earth orbits the Sun as the third planet"}' \
  --model gpt-4o-mini
```

The default applies the word-overlap ratio sentence events use (threshold 0.8),
so its results match `refract analyze`, and it returns `isSameClaim` and `matchRatio`.
The model goes by meaning and returns only `isSameClaim`, with no ratio. Each result
has its `source`, so you can tell them apart.

## Step 5: Audit which path was taken

`refract classify` classifies one input at a time. `refract analyze` and
`refract export` never call a model: their events come from the mechanical rules,
and they do not record a classification.

The audit trail is the classification result. Save it next to the input:

```bash
refract classify revert \
  --input '{"comment":"rv unexplained removal"}' \
  --model gpt-4o-mini > classification.json
```

`"source": "model"` in that file means the result came from the model. `"source": "default"`
means it came from the built-in rule, which is also what you get when no API key is set.

## Step 6: Use the MCP server for agent-driven classification

AI coding agents can call `refract classify` via the MCP server's sampling capability.
The agent's host LLM classifies the boundary, and the result includes `source: "model"`
for auditability:

```bash
refract mcp
```

Connect any MCP client and ask:

> "Classify the most recent edit to the ChatGPT page — is it a revert, a major addition,
> or a minor edit? Use the model for classification."

The agent calls the `classify` tool via MCP, the host LLM classifies, and the
result carries `source: "model"`.

## The 5 BYO-inference boundaries

| Boundary | Default (mechanical) | Model question |
|---|---|---|
| `revert` | The six `revert_detected` patterns: `revert…`, `undid revision`, `rvv`, `rollback`, `restore…`, `[[WP:ROLLBACK]]` | "Is this edit comment a revert?" |
| `sentence_similarity` | Word-overlap ratio (0.8) | "Are these two sentences the same claim?" |
| `heuristic` | Size thresholds + comment patterns | "What kind of edit is this?" |
| `template_signal` | Name-to-type lookup | "What policy signal does this template represent?" |
| `activity_spike` | Count at or above the `threshold` in the input | "Is this a meaningful spike in talk activity?" |

## Next steps

- [MCP agent tutorial](mcp-agent.md) — connect AI coding agents to Refract
- [CLI classify reference](../cli.md#refract-classify) — all boundaries and flags
- [Concepts: BYO-inference](../concepts.md#configurable-heuristics--byo-inference-boundaries) — architectural rationale
