<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/ifw-mark-white.svg">
    <img src="logo/ifw-mark-black.svg" alt="IFW" width="360">
  </picture>
</p>

# instrument-firmware

[![npm](https://img.shields.io/npm/v/instrument-firmware?logo=npm&color=cb3837)](https://www.npmjs.com/package/instrument-firmware)
[![CI](https://github.com/ifw-working-group/ifw-core/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ifw-working-group/ifw-core/actions/workflows/ci.yml)
[![Release](https://github.com/ifw-working-group/ifw-core/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/ifw-working-group/ifw-core/actions/workflows/release.yml)
[![GitHub release](https://img.shields.io/github/v/release/ifw-working-group/ifw-core?logo=github&filter=instrument-firmware%40*)](https://github.com/ifw-working-group/ifw-core/releases)
[![Spec: draft](https://img.shields.io/badge/spec-v1%20draft-orange)](info-yaml-v1.md)
[![Licence: MIT, CC BY 4.0, CC0](https://img.shields.io/badge/licence-MIT%20%7C%20CC%20BY%204.0%20%7C%20CC0-blue)](#licence)
[![Discussions](https://img.shields.io/github/discussions/ifw-working-group/ifw-core?logo=github)](https://github.com/ifw-working-group/ifw-core/discussions)

**`info.yaml` is a small metadata file that custom firmware and tool projects for music hardware keep in their own repos.** It states facts about the project (what it runs on, how it installs, what it writes to the device, where the files are), so catalog sites, installers and other tools can read them instead of scraping the README.

**The docs are at [ifw-wg.org](https://ifw-wg.org/)**, with guides for [firmware and tool authors](https://ifw-wg.org/guides/authors/), [brands and device makers](https://ifw-wg.org/guides/brands/), and [sites, installers and tools](https://ifw-wg.org/guides/consumers/).

This repo is the shared home of that format: the spec, its JSON Schemas, the shared hardware lists and `features` vocabulary that files refer to, and `ifw`, the CLI that writes and checks them. It belongs to the [Schema Working Group](GOVERNANCE.md), not to any one site.

> **Status: draft.** The spec, schemas and CLI work end to end, but field names and shapes may still change before v1 is final. Discussion of the overall design is in [RFC 0001](rfcs/0001-shared-schema.md) and [Discussion #15](https://github.com/ifw-working-group/ifw-core/discussions/15).

```yaml
# yaml-language-server: $schema=https://schema.ifw-wg.org/info/v1.json
schema: https://schema.ifw-wg.org/info/v1.json
id: ent_5VRP0NJCM9QH9P6XS69T92HEC4
name: Example Firmware
kind: firmware
summary: Replaces the NTS-1 stock OS with a four-voice wavetable engine.
authors:
  - name: Jane Doe
    url: https://github.com/janedoe
license: GPL-3.0-only
hosts: [korg-nts-1-mk2, korg-nts-1]
features: [wavetable, polyphonic, midi-clock]
install:
  mechanism: [usb-dfu]
  writes: [app-region]
  preserves: [user-data]
artifacts:
  - release_asset: "example-*.bin"
    format: bin
```

A [fuller example](packages/ifw/examples/firmware/info.yaml) shows every core field.

## For firmware and tool authors

You write one `info.yaml` in your repo, and every site that reads the format picks it up. You describe the project once instead of once per site, and the facts stay next to the code, where you can keep them current.

**Get `ifw`.** It is the npm package `instrument-firmware`:

```sh
npm install -g instrument-firmware    # or run any command with `npx instrument-firmware`
```

It needs Node 22 or later. To try an unreleased change, run it [from a pull request or a checkout](packages/ifw/README.md#try-it).

**Then, in your project's repo:**

```sh
ifw init      # writes info.yaml from what the repo already says, with TODO lines for the rest
ifw check     # reports problems with the line they are on
ifw fix       # makes the changes that have one right answer
```

1. Fill in the `TODO` lines, and repeat `ifw check` until there are no errors.
2. Commit and push `info.yaml`.
3. `ifw publish` adds the `instrument-firmware` topic to your GitHub repo, so crawlers find it.
4. If you like, [add a badge](https://ifw-wg.org/guides/authors/#add-a-badge) to your README.

**Read next:**

- [Author guide](packages/ifw/guide/author-guide.md): the steps, the facts-only rule, and the fields people get wrong. `ifw guide` prints it.
- [The spec](info-yaml-v1.md): every field and value list.
- `ifw hardware <name>` finds the slug to write in `hosts`. If your device isn't there, `ifw hardware update` gets the newest [lists](registry/); if it is still missing, [ask for it](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml).
- `ifw vocabulary` lists the `features` terms ([readable list](vocabulary/TERMS.md)); `ifw vocabulary update` gets the newest.
- Using a coding agent? `ifw skills install` adds an [agent skill](packages/ifw/skills/ifw/SKILL.md) that follows the author guide.

## For consumers: catalog sites, installers and tools

Anything that reads `info.yaml` is a consumer. To read the format the way every other consumer does:

| You need | Where it is |
|---|---|
| What each field means | [info-yaml-v1.md](info-yaml-v1.md) |
| Machine-readable structure | [JSON Schemas](schemas/) (draft 2020-12) for `info.yaml`, `.ifw.yaml`, hardware records and the vocabulary |
| What to do with invalid files | [Validation](docs/validation.md): which problems are errors, and the [consumer rules](docs/validation.md#consumer-behaviour-on-errors) for dropping, rejecting and reporting, so a file never shows on one site and not another |
| Those rules as code | `instrument-firmware/core`, [the library](packages/ifw/README.md#the-library-instrument-firmwarecore) in the npm package: parsing, resolution, releases and tolerant ingestion. In another language, the [conformance fixtures](conformance/) show whether yours match |
| The devices `hosts` refers to | [registry/](registry/): manufacturers, devices, families and platforms with permanent ids. `ifw hardware --json` prints them all with references normalised to ids |
| The `features` terms | [vocabulary/features.json](vocabulary/features.json), with a [changelog](vocabulary/CHANGELOG.md) |
| Finding repos | the GitHub topic `instrument-firmware` (spec §4.5), or a repo URL submitted to your site |
| Your own fields | an `x-<site>` block in authors' files, with an optional public schema (spec §3). A pull request adding your site's plugin to [plugins/](plugins/) makes the extension public knowledge, and can add how `ifw publish` asks your site for a listing, a seed for `ifw init`, and checks. Plugins are released on their own version lines, and authors install them with `ifw plugins add <site>` |

Core fields are facts only. Opinions (status, risk, quality) are never written by the author: each site derives its own from the facts. See [spec §1.1](info-yaml-v1.md#11-the-core-test).

If you run a site, an installer or a tool that reads this format, the Working Group wants you in it: see [Governance](GOVERNANCE.md).

## What's in this repo

| Path | What it is |
|---|---|
| [info-yaml-v1.md](info-yaml-v1.md) | The `info.yaml` v1 spec: fields, value lists, extensions, files, identity and the hardware lists |
| [schemas/](schemas/) | JSON Schemas, tested against [test/fixtures/](test/fixtures/) |
| [docs/validation.md](docs/validation.md) | Errors, warnings and how consumers handle them |
| [conformance/](conformance/) | Input repos and release lists, with what every consumer must make of them |
| [registry/](registry/) | The shared hardware lists: manufacturers (`mfr_`), devices (`dev_`), families (`fam_`) and platforms (`plt_`) |
| [vocabulary/](vocabulary/) | The governed `features` vocabulary: each term with a definition and former names |
| [packages/ifw/](packages/ifw/) | `ifw`, the CLI (npm package `instrument-firmware`): `init`, `check`, `fix`, `publish`, `hardware`, with the author guide and agent skill; and `instrument-firmware/core`, the consumer rules as a library |
| [plugins/](plugins/) | Site plugins: each site's extension schema, and optionally its publish automation, seed and checks, released as `ifw-plugin-<name>@<version>` |
| [site/](site/) | The docs site, [ifw-wg.org](https://ifw-wg.org/). Its reference pages are generated from the files above |
| [rfcs/](rfcs/) | RFC 0001, the umbrella for the shared schema: what is settled and what is still open |
| [docs/rfc-0001-differences.md](docs/rfc-0001-differences.md) | Where v1 differs from the RFC 0001 strawman, and why |
| [docs/roadmap.md](docs/roadmap.md) | What is planned but not built yet |

## Contributing

Adding a missing device, proposing a `features` term, fixing a bug in `ifw` and questioning the spec are all welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how for each, and [GOVERNANCE.md](GOVERNANCE.md) says how decisions are made. Questions go in [Discussions](https://github.com/ifw-working-group/ifw-core/discussions). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately, as [SECURITY.md](SECURITY.md) describes.

## Licence

| What | Licence |
|---|---|
| Code, and the site plugins: `packages/`, `plugins/`, `scripts/`, `test/`, `site/` (except its pages), `.github/`, `.claude/` | [MIT](LICENSE) |
| The spec and documentation: `info-yaml-v1.md`, `rfcs/`, `docs/`, the docs site's pages (`site/src/content/`, `site/src/cli/`) and the Markdown files at the root | [CC BY 4.0](LICENSES/CC-BY-4.0.txt) |
| The logo: `logo/` | [CC BY 4.0](LICENSES/CC-BY-4.0.txt) |
| Schemas and data: `schemas/`, `registry/`, `vocabulary/`, `conformance/` | [CC0 1.0](LICENSES/CC0-1.0.txt), so any consumer can embed them without attribution |

[REUSE.toml](REUSE.toml) records the same, per path. Contributions are accepted under the licence of the part of the repo they change.
