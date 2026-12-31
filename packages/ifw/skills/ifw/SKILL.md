---
name: ifw
description: Create, edit and check info.yaml metadata (and .ifw.yaml defaults) for an instrument firmware or tool repo, using the ifw CLI. Load it when the user wants to add or fix that file, asks about ifw, instrument-firmware, info.yaml or an x-<site> block, or wants the project listed on a firmware catalog site.
---

# ifw: info.yaml for instrument firmware and tools

`info.yaml` is a metadata file in a firmware or tool repo, one per entry. Sites and tools read it from the repo. The `ifw` CLI creates, checks, fixes and publishes it.

This skill is a pointer. The author guide is the source of truth, and it wins over anything written here:

- The author guide is at https://ifw-wg.org/guides/writing-info-yaml/index.md, as Markdown. Read it before writing or editing the file. If you can't reach it, follow the rules below and `ifw schema`, and tell the user.
- `ifw schema` prints the JSON Schema for `info.yaml`; `ifw schema ifw` prints the one for `.ifw.yaml`.
- `ifw vocabulary` lists the `features` terms, with their definitions and former names. `ifw vocabulary update` gets the newest.

`ifw` is the npm package `instrument-firmware`. Use `ifw` if it is on PATH; if it is not, run `npx instrument-firmware <command>`, or ask the user how they run it.

## Rules

- Never run `ifw publish` unless the user explicitly asks for it in this conversation. It changes public things under their GitHub account: a topic on their repo, or an issue on a site's repo. `ifw publish --dry-run` and `ifw publish <site> --dry-run` are safe and show what would happen.
- Never write facts the repo or its forge already holds (the repo URL, releases, dates, asset hashes). Consumers read them from there.
- Never guess field names, allowed values or shapes. Read them from `ifw schema`. Do not copy them into notes, comments or other files; they change.
- Facts only. Top-level fields hold what anyone reading the repo would write the same way. No "best", "stable", "easy" in `summary`, `description` or `tags`.
- Do not invent versions, URLs, licences, authors, device slugs or test results. If the repo does not say, ask the user or leave a `TODO`. Look up device slugs with `ifw hardware <name>`; if the device is not there, run `ifw hardware update` and look again, then tell the user rather than making one up.
- Never edit an existing `id`.

## The loop

1. No file yet: `ifw init --yes` (add `--for <site>` for a commented site block, and to start from that site's listing when it offers one), then fill in every `TODO` from the repo's README, LICENSE, tags and releases. A value marked `# from <site>: check` came from the site, not the author: check it against the repo, and ask the user about anything the repo can't confirm, before deleting the mark. In a monorepo, run it in the entry's folder: it leaves out what `.ifw.yaml` already sets.
2. Run `ifw fix`. It makes the changes with one right answer: pins the `id`, quotes versions, renames fields from earlier drafts.
3. Run `ifw check --format json`. Each diagnostic has `severity` (`error`, `warning` or `info`), `path`, `line`, `col`, `message`, `source` and, when `ifw fix` can do it, `fixable`. Each file's `resolved` is the entry as consumers see it.
4. Fix every `error`. Act on each `warning` unless the user says otherwise. An `info` is a suggestion; do not delete a block or invent data to silence one.
5. Repeat until `valid` is `true`.

## Publishing

Only when the user asks. Show them the `--dry-run` output first. The file must be committed and pushed, because sites read it from the repo; what gets sent is a pointer, not the file.
