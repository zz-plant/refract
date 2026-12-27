---
title: "Integrations"
description: "Refract's output is standard NDJSON, so it works with anything that reads JSON. This page lists the tools it works with and where to start with each."
---

Refract's output is standard NDJSON, so it works with anything that reads JSON. This page lists the tools it works with and where to start with each.

## By pattern

| Pattern | Best for | Start here |
|---|---|---|
| **CLI pipeline** | Shell scripts, cron jobs, CI/CD | [CLI reference](cli.md) |
| **SDK (TypeScript)** | Node.js apps, custom analyzers | [SDK reference](sdk.md) |
| **SDK (Python)** | Jupyter, pandas, data science | [Python SDK tutorial](tutorials/python-sdk.md) |
| **MCP server** | AI coding agents (Claude Code, Cursor, VS Code) | [MCP agent tutorial](tutorials/mcp-agent.md) |
| **Direct NDJSON** | DuckDB, SQL, shell pipelines | [Analytics with DuckDB](analytics.md) |
| **HTTP/webhook** | Slack, email, custom alerting | [Scheduled monitoring tutorial](tutorials/scheduled-monitoring.md) |

## By tool

### Databases and query engines

| Tool | How | Docs |
|---|---|---|
| **DuckDB** | Query NDJSON directly: `SELECT * FROM 'events.jsonl'` | [Analytics](analytics.md) |
| **SQLite** | `@refract-org/persistence` uses `node:sqlite` (Node 22.5+ or Bun). Stores revisions, claims, checkpoints and events with FTS5 search. | [SDK](sdk.md) |
| **PostgreSQL / D1** | Reference DDL with indexes for production ingestion. | [Downstream](downstream.md#production-ingestion) |
| **ClickHouse** | Columnar analytics on event streams. Query NDJSON via `file()` table function. | [Downstream](downstream.md#complementary-technologies) |

### AI and ML

| Tool | How | Docs |
|---|---|---|
| **LangChain** | `clients/python/src/refract_langchain.py` — loads events as `Document` objects with stability metadata for provenance-aware RAG. | [RAG tutorial](tutorials/rag-provenance.md) |
| **LlamaIndex** | Load events as nodes, use stability score as metadata filter. | [RAG tutorial](tutorials/rag-provenance.md) |
| **Vercel AI SDK** | Use stability signals as reranking features in retrieval chains. | [RAG tutorial](tutorials/rag-provenance.md) |
| **OpenAI / DeepSeek / Ollama** | Plug any OpenAI-compatible endpoint into `refract classify` at BYO-inference boundaries. | [BYO-inference tutorial](tutorials/byo-inference.md) |
| **MCP clients** | Claude Code, VS Code, Cursor, Claude Desktop connect via `refract mcp`. | [MCP agent tutorial](tutorials/mcp-agent.md) |

### Model evaluation

| Tool | How | Docs |
|---|---|---|
| **Temporal leakage detection** | `refract_eval.build_leakage_benchmark()` — find claims that appeared after a model's cutoff | [Model evaluation tutorial](tutorials/model-evaluation.md) |
| **Retrieval quality scoring** | `refract_eval.score_retrieval_quality()` — score passages by stability | [RAG tutorial](tutorials/rag-provenance.md) |
| **Provenance hallucination** | `refract_eval.check_provenance()` — verify if a source ever existed | [Model evaluation tutorial](tutorials/model-evaluation.md) |
| **Benchmark submission** | Standard 10-page benchmark, submission format, reproducibility requirements | [BENCHMARK.md](https://github.com/zz-plant/refract/blob/main/BENCHMARK.md) |
| **Colab notebook** | Ready-to-run notebook — install `refract-py` from git (or PyPI once published) plus the CLI, and go | [notebooks/model-evaluation.ipynb](notebooks/model-evaluation.ipynb) |

### Notebooks and visualization

| Tool | How | Docs |
|---|---|---|
| **Jupyter** | `refract-py` → pandas DataFrame → matplotlib/Altair. | [Python SDK tutorial](tutorials/python-sdk.md) |
| **Observable Framework** | [Data loader recipe](./sdk.md#observable-framework-data-loader). | [Notebooks](notebooks.md) |
| **Marimo** | Reactive notebook runtime for live event stream analysis. | [Notebooks](notebooks.md) |
| **Mermaid / Graphviz** | `refract visualize --format mermaid` produces diagrams. | [CLI](cli.md#refract-visualize) |

### Monitoring and alerting

| Tool | How | Docs |
|---|---|---|
| **Cron / systemd timers** | `refract cron` — one-shot re-observation for scheduled monitoring. | [Scheduled monitoring tutorial](tutorials/scheduled-monitoring.md) |
| **GitHub Actions** | `.github/workflows/observe.yml` — daily scheduled observation with auto-commit. | [Scheduled monitoring tutorial](tutorials/scheduled-monitoring.md) |
| **Slack** | `--notify-slack` posts Block Kit-formatted messages with event summaries. | [Scheduled monitoring tutorial](tutorials/scheduled-monitoring.md) |
| **Email** | `--notify-email` sends SMTP alerts. | [Scheduled monitoring tutorial](tutorials/scheduled-monitoring.md) |
| **Webhooks** | `--notify-webhook` POSTs JSON event summaries to any endpoint. | [Scheduled monitoring tutorial](tutorials/scheduled-monitoring.md) |

### Infrastructure

| Tool | How | Docs |
|---|---|---|
| **Docker** | `Dockerfile` in the refract repo. `docker build -t refract .` | [Install](install.md) |
| **AWS Lambda** | Run `refract cron` in a Lambda function with a 15-minute timeout. | [Cron](cron.md) |
| **Cloudflare Workers** | Import the library packages in a Worker (`nodejs_compat`); the CLI cannot run there. Store events in D1, export to R2. | [Cron: serverless](cron.md#serverless-platforms) |
| **Private wikis** | Bearer token, basic auth, OAuth2. `--api-key`, `--api-user`, `--api-password`. | [Private wiki tutorial](tutorials/private-wiki.md) |

### Knowledge graphs and semantic web

| Tool | How | Docs |
|---|---|---|
| **RDF / SPARQL** | Convert `wikilink_added`/`category_added` events into triples. | [Downstream](downstream.md#complementary-technologies) |
| **Neo4j** | Build an evolving entity graph where each edge has a revision timestamp. | [Downstream](downstream.md#complementary-technologies) |
| **Vector databases** | Store claim embeddings alongside stability metadata for filtered retrieval. | [RAG tutorial](tutorials/rag-provenance.md) |

## Production patterns

### Adapter pattern

Keep all your Refract imports in one file:

```typescript
// adapter.ts — single import boundary
export type { EvidenceEvent, FactProvenance } from '@refract-org/evidence-graph';
export { sectionDiffer, citationTracker } from '@refract-org/analyzers';
export { computeCertaintyProfile, computeDirectionSignal, extractQuantitativeFindings } from '@refract-org/analyzers';
```

If nothing else imports from `@refract-org/*` directly, you only have one file to change when you upgrade.

### Batch processing

```bash
refract analyze --pages-file topics.txt --depth detailed -c
```

Use this to work through hundreds of pages. The cache saves you from fetching them again. Add `refract export` for structured output.

### Scheduled re-observation

```bash
refract cron pages.txt --interval 24 -c --notify-slack
```

Run this on a schedule to get a Slack message when something has changed since the last run.

### Hashed export

```bash
refract export "Page" --bundle > bundle.json
```

The bundle includes a SHA-256 hash of its contents. It isn't signed, so send the hash separately to anyone who needs to check that the file matches. `--manifest` gives a Merkle root over the event hashes instead.

## Complementary technologies

There's a longer list of compatible tools in the [downstream integration](downstream.md#complementary-technologies) reference.
