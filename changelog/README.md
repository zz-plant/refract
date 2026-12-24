# Changes waiting for a release

Each change that a user would notice has a file here until the next release. Separate files let two pull requests describe their changes without editing the same lines of `CHANGELOG.md`.

Add one file with your pull request, named for the change, such as `revision-option.md`:

```markdown
### Fixed
- **`--from` and `--to` accept only a revision ID** (#144). A date used to be read as its leading digits; now it is refused, and the message suggests `--since`.
```

- The headings are `### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed` and `### Security`. A file can have more than one.
- Start each item with what changed, in bold, then say what it means for someone using it. Name the package when it isn't the CLI.
- Text above the first heading goes at the top of the release's section. Use it for something every upgrader has to know.
- A change that only affects this repository, such as a test or a workflow, doesn't need a file.

`bun scripts/changelog.ts` prints the section these files make. `bun scripts/release.ts` writes that section into `CHANGELOG.md` and deletes the files.
