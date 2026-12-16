# instrument-firmware

The shared home of `info.yaml`, a metadata file that instrument firmware and tool projects keep in their own repos, so catalog sites, installers and other tools can read facts about a project instead of scraping its README.

This repo is neutral: it belongs to the [Schema Working Group](#governance), not to any one site. It grew out of [RFC 0001](rfcs/0001-shared-schema.md) §5.7 (repo-native metadata).

> **Status: draft for discussion.** Nothing here is implemented yet.

## What's in this repo

| Path | What it is | Status |
|---|---|---|
| [rfcs/0001-shared-schema.md](rfcs/0001-shared-schema.md) | RFC 0001, the umbrella for the shared schema: what is settled and what is still open. Discussed in [#15](https://github.com/ifw-working-group/ifw-core/discussions/15) | Draft |
| [info-yaml-v1.md](info-yaml-v1.md) | The `info.yaml` v1 spec: fields, value lists, extensions, files and identity | Draft |
| [schemas/](schemas/) | JSON Schemas for `info.yaml`, `.ifw.yaml`, the hardware list records and the `features` vocabulary, tested against [test/fixtures/](test/fixtures/). See [JSON Schemas](#json-schemas) | Draft |
| [registry/](registry/) | The shared hardware lists: manufacturers (`mfr_`), devices (`dev_`), families (`fam_`) and platforms (`plt_`) that `hosts` and `works_with` resolve against (spec §5). See [Hardware lists](#hardware-lists) | Draft, seeded |
| [vocabulary/](vocabulary/) | The governed `features` vocabulary: 84 terms, each with a definition and former names ([readable list](vocabulary/TERMS.md)), with where the seed came from | Draft |
| [docs/rfc-0001-differences.md](docs/rfc-0001-differences.md) | Where v1 differs from the RFC 0001 strawman, and why | Draft |
| [packages/ifw/](packages/ifw/) | `ifw`, the CLI: `init`, `check`, `fix`, `publish`, with the author guide and agent skill; and `instrument-firmware/core`, the consumer rules as a library. See [Tooling](#tooling) | Draft |
| [conformance/](conformance/) | Input repos and release lists with what every consumer must make of them: the resolved entry, what is dropped, or why the file is rejected | Draft |

### Planned

These will be added here as the work moves forward:

- **`features` as an enum in the JSON Schema**, built from [vocabulary/features.json](vocabulary/features.json), so editors autocomplete it offline. Until then `ifw` checks it.
- **Device facts on hardware records**: install mechanisms offered, bootloader access and recovery paths, so `ifw check` can warn about a mechanism the host doesn't offer.
- **GitHub Action** around `ifw`. See [Tooling](#tooling).
- **`llms.txt`** pointing to the author guide. See [Author and AI-assistant support](#author-and-ai-assistant-support).
- **Crawler**: a scheduled job that crawls repos with the `instrument-firmware` topic, used for vocabulary nominations.

## JSON Schemas

Draft 2020-12 schemas, hand-written and the source of truth: `ifw` loads them with Ajv rather than generating them.

| Schema | Validates |
|---|---|
| [schemas/info/v1.json](schemas/info/v1.json) | one `info.yaml` as written |
| `schemas/info/v1.json#/$defs/resolved` | an entry after `.ifw.yaml` defaults and `versions` overrides are applied: required fields, `hosts` for firmware, `hosts` or `works_with` for tools, a `homepage` or purchase artifact when the source isn't open |
| [schemas/ifw/v1.json](schemas/ifw/v1.json) | `.ifw.yaml` |
| [schemas/mfr/v1.json](schemas/mfr/v1.json), [dev](schemas/dev/v1.json), [fam](schemas/fam/v1.json), [plt](schemas/plt/v1.json) | one record of the [hardware lists](#hardware-lists): a manufacturer, device, family or platform |
| [schemas/hardware/v1.json](schemas/hardware/v1.json) | definitions the four record schemas share: ids, slugs, references, links |
| [schemas/vocabulary/v1.json](schemas/vocabulary/v1.json) | the `features` vocabulary, [vocabulary/features.json](vocabulary/features.json) |

Required fields are checked on the resolved entry, not the file, because they may be inherited from `.ifw.yaml` defaults (spec §4.2).

The schemas are strict, so editors flag mistakes. Four extra keywords carry what plain JSON Schema can't; other validators ignore them:

| Keyword | Read by `ifw` as |
|---|---|
| `severity: "warning"` | a failure of this schema is a [warning](#warnings), not an error (e.g. an unquoted version) |
| `errorMessage` | the message for a failure of this schema; it replaces the failures raised beneath it |
| `vocabulary` | the governed list a value is checked against (`features`) |
| `formerFields` | what to say about a field an earlier draft had (`targets`, `status`…) |

Unknown keys (`unevaluatedProperties` / `additionalProperties`) are always warnings. Rules that need other files, the forge or the hardware lists (host resolution, SPDX parsing, overlapping ranges, duplicate keys, `<<` merge keys, release-asset matching) are in `ifw`, not the schemas.

The schema URLs use the placeholder host `instrument-firmware.example` until the schema site's domain is chosen.

Run the tests with `pnpm install && pnpm test`. Each file in [test/fixtures/](test/fixtures/) is expected to be `valid` (no findings), to give only a `warning`, or to be `invalid` (at least one error), sorted into errors and warnings the way `ifw check` does. The repo is a pnpm workspace (Node 22, pnpm 10), ready for the `ifw` package to move into `packages/`.

## Validation

Rules that `ifw check` applies, and that every consumer applies the same way. The spec defines the fields; this section defines what happens when they are wrong.

### Errors

The file is invalid (or, for consumers, the affected part is dropped; see [Consumer behaviour](#consumer-behaviour-on-errors)).

**Fields and values**
- a required key is missing
- an invalid SPDX licence
- a value outside the vocabulary
- no `id` on a file outside a recognised forge
- `source_status` other than `open` with no `homepage` and no purchase artifact
- a `media` item with both or neither of `url` and `file`
- a `<<` merge key

**References**
- a host, a `works_with` device, an `artifacts[].host`, a `requires_stock` key or an `install.requires_hardware` item that is not in the [hardware lists](#hardware-lists), or names a record of the wrong type (a manufacturer as a host, a platform in `requires_hardware`)
- a `works_with` entry that resolves to nothing
- a `works_with` item naming both a device and an entry, or neither
- an `installed_by` that resolves to nothing
- an entry reference (`based_on`, `installed_by`, `works_with[].entry`, an entry in `superseded_by`) that isn't an `ent_` id

**Artifacts**
- an artifact with no locator (`file`, `release_asset`, `url` or `parts`) and no `installed_by`, unless its method is `patch-your-own`
- an artifact with both a locator and `parts`
- a `download` artifact with a `url` and no `sha256`
- a missing `file:` or `built_with.environment` path
- a `release_asset` that matches more than one asset in a release (that artifact, for that release)

**Versions and releases**
- a `release_tags` without exactly one `*`
- two entries in one repo whose `release_tags` claim the same tag
- two `versions` range keys that overlap
- a `versions` key overriding `recommended_version` or `release_tags`

**Files and defaults**
- both `info.yaml` and `info.yml` (or `.ifw.yaml` and `.ifw.yml`) in one directory
- `.ifw.yaml` defaults setting `schema`, `id`, `name`, `versions` or `release_tags`
- `entries` in a `.ifw.yaml` below the repo root

### Warnings

**Fields and values**
- an unknown core key
- an unquoted numeric version (`recommended_version`, a `versions` key, `hosts[].tested.version`, `requires_stock`)
- `firmware_type` on a tool, or `tool_role` on firmware
- `superseded_by` without `deprecated: true`
- evaluative words in `summary` or `tags`
- a tag that is a `features` term or a former name of one (`ifw fix` moves it), or looks like a respelling of a common tag
- a `features` term listed without any of the terms it requires, such as `usb-midi` without `usb-device` or `usb-host`
- an `x-<site>` block that repeats a core field
- a hardware reference to a record that was merged into another (`ifw fix` writes the one it was merged into) or withdrawn
- a `full-replacement` or `framework` whose `hosts` names a family that shares only plugins or ROMs (spec §5)

**Versions and releases**
- a `recommended_version` that is not a known release
- a `versions` key that matches no known version
- a version that doesn't parse (spec §2.6), which no range can match
- a repo with releases and more than one entry, where an entry has no `release_tags` (it gets no releases)

**Artifacts and install facts**
- a `release_asset` off a recognised forge, or on one the validator can't read releases from (use `url` + `sha256`)
- an `install.mechanism` that clashes with `format` (e.g. `syx` over `usb-dfu`) or isn't offered by the host device
- the same region in `writes` and `preserves`
- a `versions` key's `install` field that every artifact of that version sets itself, so it has no effect (replace `artifacts` instead)

**Files and defaults**
- an `entries` glob that matches no `info.yaml`
- a `.ifw.yaml` default that every entry below overrides

### Info

- no `id` on a recognised forge (`ifw fix` pins the computed one)
- a hardware reference written as an alias (`ifw fix` writes the slug)
- no artifacts
- no `install` facts

### Consumer behaviour on errors

Validation is strict for authors; ingestion is tolerant for consumers. Every site does the same, so a file never shows on one site and not another.

- **Reject the file** on a YAML syntax error, or when a required field is missing or invalid after defaults are applied (spec §2.5). A `.ifw.yaml` with a syntax error rejects every entry below it, since none of them can be resolved. A firmware file whose hosts are all invalid counts as missing `hosts`.
- **Drop and report** any other invalid value, at the smallest unit that contains it: one artifact (a bad part drops its whole artifact), one host, one media item or one field. Use the rest of the file.
- **Always drop** an artifact with a missing or malformed `sha256` where one is required. Never offer it as a download.
- **Never offer** a release asset whose hash differs from the one recorded the first time that asset was seen in that release (spec §2.4). Report it as possible tampering, and hold it until reviewed.
- **Keep and ignore** unknown keys (a warning).
- **Parse safely:** as YAML 1.2, so a `<<` merge key is an ordinary unknown key and every consumer gets the same data, and with a limit on alias expansion (e.g. `maxAliasCount` in the `yaml` npm library), so a small file can't expand into a huge one. A file over the limit is rejected like a syntax error.
- **Report dropped values** to the author; how is up to each site (spec §3.4). `ifw check` and the GitHub Action fail on any error, so authors catch problems before a crawler does, and `ifw check --resolved` lists what consumers drop.

These rules are functions in `instrument-firmware/core` (`prune`, `ingest`; see [packages/ifw](packages/ifw/README.md#the-library-instrument-firmwarecore)), and the [conformance fixtures](conformance/) pin their results for consumers in other languages.

## Tooling

*Draft, in [packages/ifw](packages/ifw/); not on npm yet. Pull requests that change it get a [pkg.pr.new](https://pkg.pr.new) preview build to try with `npx`.* The neutral package (working name `instrument-firmware`, CLI `ifw`):

- **`ifw check`**: the validator library and CLI. It covers structure plus the cross-file and network rules: host and device resolution against the [hardware lists](#hardware-lists), files, `sha256`, release tags. `--online` reads the forge's releases, so a `release_asset` that matches several assets in a release is caught before a crawler sees it. `--resolved` prints the entry as consumers see it. It also validates any public extension against its `schema` URL (spec §3.1).
- **`instrument-firmware/core`**: the consumer rules as a library: parsing, resolution, release matching, fallback ids and tolerant ingestion. It never fetches; consumers pass in what they read.
- **`ifw init`**: writes a starter `info.yaml`, working out what it can from the repo.
- **`ifw fix`**: applies the fixes `ifw check` suggests.
- **`ifw hardware [name]`**: searches the hardware lists, so authors can find the slug to write in `hosts`. `--json` prints the lists with every reference normalised to an id, for consumers.
- **GitHub Action** for authors' repos: checks on every push. It only reads the repo and never commits to it. *Planned.*

Site-specific checks, ingestion flows and previews are `ifw` plugins, or live in each site's own repo.

### Author and AI-assistant support

- **One source of truth:** an author guide in this repo ([packages/ifw/guide/author-guide.md](packages/ifw/guide/author-guide.md); `ifw guide` prints it). It states the facts-only rule plainly, with examples of descriptive and evaluative wording.
- **Thin pointers to it:** an `llms.txt` (planned) and an author skill ([packages/ifw/skills/ifw/SKILL.md](packages/ifw/skills/ifw/SKILL.md); `ifw skills install` adds it to a repo). Each says the guide wins over it, so they never drift from it.
- **Fix-oriented messages from `ifw check`,** so a person or an assistant can draft, check and repeat. For evaluative words it suggests a concrete rewrite. The recommended path is `ifw init` → `ifw check`.
- **Editor support** comes from the `# yaml-language-server: $schema=…` comment that `ifw init` writes. The schema is not registered with SchemaStore by filename, because `info.yaml` is too generic and would match unrelated files.
- **Discovery:** the schema site lists the JSON Schema and vocabulary in an RFC 9727 API catalog, and its robots.txt welcomes AI input.
- **Polite crawling:** the crawler follows robots.txt, Content-Signal and exclusion lists, even for repos carrying the topic.

## Governance

The core schema and the `features` vocabulary are governed by the **Schema Working Group**. It is meant to represent every party that builds on the schema: a catalog site, an installer, a service, a tool, or anything else that consumes `info.yaml` or wants its own `x-<namespace>` extension. It expands as new parties take part. Members usually also represent their own project, so decisions follow checkable rules rather than judgment calls, and happen in public.

### Process

Proposals and decisions are public issues on this repo, and the vocabulary is versioned with a changelog. This answers RFC rollup question #2 (who governs changes). Once RFC 0001 settles the core, each later change is its own proposal, not a reopening of the whole RFC.

**Spec-defined lists and fields** change through spec versions: additions are minor, renames and removals are major.

### Hardware lists

The manufacturer, device, family and platform records in [registry/](registry/) (spec §5) are governed by the same group, with lighter rules than the spec, because they grow all the time:

- **Adding** a record is a pull request: run `pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>"` to mint its id, fill in the fields, and list the pages that back them in `sources`: the maker's own pages where they exist, otherwise neutral references (datasheets, official repositories, standards registries, Wikidata, Wikipedia), never a catalog or site that consumes these lists. `pnpm test` checks the record and how it links to the others. Anyone may propose one; a manufacturer's own pull request about its products is the strongest source.
- **Ids are permanent.** They are never changed, reused or deleted. A rename moves the old slug into `aliases`; a duplicate gets `replaced_by`; a mistake gets `status: withdrawn`.
- **Families** need a source showing that one build runs on every member, and a `scope` saying what that build is: system firmware, plugins, or ROMs.
- **Designs** (`kind: design` platforms) are for open hardware that several makers build. A maker's build is a device whose `platform` is the design.
- **Later,** records may come from manufacturers or another shared mechanism the group agrees on. Ids stay the same whatever the source, which is why they are minted rather than derived from names.

### `features` vocabulary

Each term has a one-sentence definition and a list of aliases: its former names, kept permanently after a rename or merge so existing files still resolve. There are no synonyms: `ifw check` suggests the nearest term by spelling, and nothing rewrites to it. The vocabulary is built into the published JSON Schema, and each new term is a minor release. The terms, the rules a new term must meet, and where the seed came from are in [vocabulary/](vocabulary/README.md); changes are recorded in its [changelog](vocabulary/CHANGELOG.md).
