# refract-py

Use [Refract](https://github.com/zz-plant/refract) from Python. This package runs the Refract CLI for you and gives you the changes as dataclasses or DataFrames.

## Install

```bash
pip install "git+https://github.com/zz-plant/refract.git#subdirectory=clients/python"
```

Once the PyPI trusted publisher is registered and a release is published, `pip install refract-py` will work too.

That installs the adapter; it still needs the Refract CLI. Pick one:

- `npm install -g @refract-org/cli@0.16.3` (Node.js 20+; pin the version you want)
- a standalone binary from the [GitHub releases](https://github.com/zz-plant/refract/releases) (macOS, Linux, Windows; no Node.js needed)
- set `REFRACT_BINARY=/path/to/refract` or pass `Refract(binary="/path/to/refract")`

Python 3.10+ is required. The adapter uses `REFRACT_BINARY` when set, then looks for `refract` on PATH, then falls back to `npx @refract-org/cli`, which may download the CLI. Install the CLI explicitly when you need a controlled version. Fetching source histories requires network access. The wheel is tested on Linux, macOS and Windows.

For pandas, install pandas alongside the adapter:

```bash
pip install pandas
```

## Async use

`AsyncRefract` has the same methods and arguments as `Refract`, but runs the CLI with `asyncio.create_subprocess_exec` so several pages can be analyzed at once:

```python
import asyncio
from refract import AsyncRefract

async def main():
    client = AsyncRefract()
    pages = await asyncio.gather(
        client.analyze("Bitcoin", depth="brief"),
        client.analyze("Ethereum", depth="brief"),
    )
    print([len(events) for events in pages])

asyncio.run(main())
```

A call still has a 120-second timeout, raising `asyncio.TimeoutError` after killing the CLI process. `subprocess.TimeoutExpired` remains the sync timeout.

## Inspect a bounded history

```python
from refract import Refract

r = Refract()
# "from" is a Python keyword, so pass revision bounds through a dictionary.
bounds = {"from": "369361755", "to": "369393212"}
events = r.analyze("Bitcoin", depth="detailed", **bounds)
for event in events:
    print(event.eventType, event.fromRevisionId, event.toRevisionId)
    print(event.before, event.after)
```

The kwargs become CLI flags; values should be strings. `analyze` defaults to `depth="brief"`, the latest 20 revisions. Without bounds, `detailed` and `forensic` read the whole history, and the adapter stops the CLI after 120 seconds with `subprocess.TimeoutExpired`. This span compares two Wikipedia revisions from 2010-06-21. Look for `citation_removed` and compare it with the diff on Wikipedia. A citation change on its own doesn't show whether a statement is supported.

Use `Refract(binary="/absolute/path/to/refract")` to select an installed CLI. A built core entry point also works: `Refract(binary="/absolute/path/to/refract/packages/cli/dist/src/cli.js")` runs it with Node.

## Work with rows

```python
df = r.analyze("Bitcoin", depth="detailed", as_frame=True, **bounds)
print(df.groupby("event_type").size())

events = r.export("Bitcoin", format="ndjson", **bounds)
```

`as_frame=True` creates flattened rows with event type, revision IDs, section, timestamp, event ID, schema version, layer, and the first fact with its detail and analyzer name and version. The event ID is filled for `export` and empty for `analyze`, whose `--json` output has no `eventId`. The analyzer columns are empty because the CLI attaches no provenance to facts today. Rows have no `before` or `after` text. An empty result has no rows and may have no columns. The dataclasses expose selected event fields; they do not retain every enrichment field from the original NDJSON. Keep the original CLI export when you need the complete record.

## LangChain and evaluation modules

The wheel ships two more modules. `refract_langchain` loads events as LangChain documents. Use Python 3.11 or later for it. On 3.10, pip picks an older LangChain that depends on `orjson`, which has security bugs with no fixed release, so the `langchain` extra leaves LangChain out there.

```bash
pip install langchain-core
```

```python
from refract_langchain import RefractLoader

loader = RefractLoader(page="Bitcoin", depth="brief", min_stability=0.5)
for doc in loader.load():
    print(doc.metadata["event_type"], doc.metadata["stability_score"])
```

The loader takes `page`, `depth`, `api_url` and `min_stability`, not revision bounds. `brief` reads the latest 20 revisions. `detailed` and `forensic` read the page's whole history, so keep those for a short page. `stability_score` is set by event type: removed sentences 0.0, reverts and edit clusters 0.2, modified sentences 0.5, first-seen sentences 0.9, everything else 0.8. `min_stability` drops documents below the value you pass.

`refract_eval` maps exported events to model-evaluation records, with `build_leakage_benchmark("events.jsonl", cutoff="2024-06-01")` and `check_provenance("events.jsonl", "example.org")`. See the [Python SDK guide](https://zz-plant.github.io/refract/python-sdk/) for more.

## Review workflow

The core `review` command has a separate saved-report format and acknowledgment loop. This adapter currently wraps `analyze` and `export`; it does not provide a review method. Use the CLI and the [review guide](https://zz-plant.github.io/refract/review/) for that workflow.

`RefractError` is raised for nonzero CLI exits. A page with no revisions is not one: the CLI exits zero and the result is an empty list. An analysis event list alone does not describe complete source coverage. For coverage-sensitive review, retain and inspect the core review report instead.

## Data integrations

| Tool | Interface |
|---|---|
| pandas / Jupyter | Dataclasses and flattened DataFrames from the methods above |
| DuckDB | Read original CLI NDJSON with `SELECT * FROM read_json_auto('events.ndjson')` |
| Browser viewer | Open original CLI NDJSON in [apps/ui](../../apps/ui/README.md) |

Event contracts and captured examples live with the engine in this repository. The former `refract-py.git` installation URL stays at its archived version; use the subdirectory target above for current development.

## Development

```bash
python -m pip install -e . pytest hatch
python -m pytest tests/ -v
hatch build
```

Build the core CLI at the repository root before running contract tests, or set `REFRACT_CLI` to a built `cli.js`. CI tests the installed wheel on Python 3.10, 3.12, 3.13 and 3.14 on Linux, and on Python 3.12 on macOS and Windows, against the CLI built from the same commit.

## License

AGPL-3.0.
