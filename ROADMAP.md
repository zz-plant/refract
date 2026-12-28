# Roadmap

Refract 0.15 is a deterministic observation engine for versioned public knowledge. It reads MediaWiki wikis, XML dumps, Wayback snapshots, Git histories and dated copies, and emits typed, reproducible events with provenance. The CLI, MCP server, Python adapter, viewer and docs are all in this repository.

## What is next

- **Real-world review fit.** The `review` workflow shipped in 0.6.0; the next step is learning from repeated reviews of sources people already depend on. Tell us how it goes in [discussions](https://github.com/zz-plant/refract/discussions).
- **Passage and citation context.** Open issues cover [phrase history in a section](https://github.com/zz-plant/refract/issues/112), [citations attached to one sentence](https://github.com/zz-plant/refract/issues/111), and [talk-page activity around a revision](https://github.com/zz-plant/refract/issues/110).
- **Distribution.** Publish the Python adapter to PyPI, make the MCP server easy to launch from agent clients and directories, and add package-manager installs such as Homebrew and winget.
- **Evidence people can compare.** Publish benchmark results and a reusable event corpus so researchers and model-evaluation teams can check Refract against alternatives without running a full history first.
- **A 1.0 compatibility promise.** Keep the package matrix and schemas stable, and document what a 1.0 release will guarantee.

## How to help

- Browse the scoped tasks in [`.github/workqueue/`](./.github/workqueue/); `status: proposed` items need a decision before starting, so ask in a discussion first.
- Look for [good first issues](https://github.com/zz-plant/refract/labels/good%20first%20issue), or open a [discussion](https://github.com/zz-plant/refract/discussions) about what you would like Refract to observe.
- Read [CONTRIBUTING.md](./CONTRIBUTING.md) and [ARCHITECTURE.md](./ARCHITECTURE.md) before changing code.

## Shipped work

Released changes are in the [changelog](./CHANGELOG.md). See [COMPATIBILITY.md](./COMPATIBILITY.md) for the version matrix and [docs/events.md](./docs/events.md) for the event taxonomy.
