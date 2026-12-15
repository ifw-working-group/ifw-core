# RFC 0001: A shared schema for music-gear firmware, tools and hardware

| | |
| :---- | :---- |
| **Status** | Draft, for discussion. Partly settled: see [§5](#5-areas) |
| **Started** | 2026-11-25 |
| **Revised** | 2026-12-15: rewritten to match `info.yaml` v1 and the Schema Working Group |
| **Authors** | Phil, Dune (altstrument). Invited co-authors: Richie (Rackears), Sven (thefirmwarehub), Vincenzo (fwradar) |
| **Owner** | [Schema Working Group](../README.md#governance) |
| **Discussion** | [Discussion #15](https://github.com/ifw-working-group/ifw-core/discussions/15) |

**History.** The first draft was a shared document, then moved to public PRs on altstrument ([philmillman/altstrument#56](https://github.com/philmillman/altstrument/pull/56) for the spec, [philmillman/altstrument#57](https://github.com/philmillman/altstrument/pull/57) for tooling). That work now lives in this repo, which belongs to the Working Group, not to any one site. This rewrite describes the current design; where it departs from the first draft, and why, is in [docs/rfc-0001-differences.md](../docs/rfc-0001-differences.md).

---

## 1. Summary

Information about custom firmware and tools for music hardware is spread across Discord, Reddit, forums, repositories and a growing number of catalog sites. Each site discovers, classifies and checks the same projects on its own, and none of them can reliably consume another's data.

This RFC is the umbrella for a shared schema and feed contract covering:

- manufacturers
- devices and the hardware they are built on
- firmware
- tools

The goal is that any site can adopt the core, add its own fields, and sync from others incrementally.

The first part is settled as a draft spec: **`info.yaml`**, a file authors keep in their own repos so nobody has to scrape them ([info-yaml-v1.md](../info-yaml-v1.md)). Writing it answered several of this RFC's wider questions (entry ids, classification, install facts, core vs extension). The rest (the hardware graph, feeds between sites, curation records) is still open and is tracked here.

## 2. Motivation

- **Discovery doesn't scale.** A single device can have a large ecosystem: for the M-VAVE FM-1 alone, altstrument tracks more than 1,400 entries, about 1,140 firmware and 280 tools (December 2026). Every catalog spends a lot of effort finding, reading and classifying the same projects. Some catalogs are considering cut-offs, such as excluding repos with no stars, just to keep the workload down.
- **Duplicated effort.** Each site runs its own discovery pipeline: aggregation, reading READMEs and release notes, deterministic parsing, and human review. The sources overlap heavily: news sites, GitHub lists, Patchstorage and manufacturer resources.
- **No stable IDs.** Without shared identifiers, sites can only match records by device or project name. That is fragile.
- **No change information.** Without record-level change data, a consumer has to re-pull everything to stay in sync.
- **Inconsistent classification.** There is no shared vocabulary for tools (editor, librarian, flasher, SDK, emulator) or for kinds of firmware (framework, engine, pack, user oscillator, template).
- **Hardware is a graph, not a tree.** Firmware built on a Daisy Seed spans several products. ESP32 variants differ in memory and chip. Flashers and toolchains cross communities.
- **A boolean brick-risk flag is too coarse.** Risk depends on what the update writes, how the device can be recovered, and the update mechanism.
- **Compatibility drifts.** Support can change with a single commit or release, and tracking it by hand is exhausting.
- **Authors don't want to be scraped.** Some object to being scraped or listed, even for public repos. Many skip submission forms and ask maintainers to add projects by hand. Metadata that authors publish themselves addresses both problems and puts them in control of their own listing.

## 3. Goals and non-goals

**Goals**

1. Stable, permanent identifiers for every record, plus a way to say "this is the same thing as X on site Y".
2. A minimal **core** field set that every participating site can emit and consume, with room for site-specific **extensions**.
3. A shared, curated **classification vocabulary** for entry kinds, tool roles, runtimes and firmware types.
4. A **hardware graph** model: devices, variants, platforms/modules, chipsets and dev hardware.
5. Structured **install facts** to replace a single brick-risk boolean.
6. A **compatibility** model that records where each claim came from.
7. A **versioned feed with change information**, for incremental sync.
8. A repo-native **`info.yaml`** spec plus a discovery tag.

**Non-goals**

- Dictating any site's UI, editorial voice or inclusion policy (including cut-offs such as zero-star repos).
- Business models, monetization or hosting.
- Legal rulings, and recording concerns about projects (reverse-engineered, trademark, redistribution, discontinued devices). Concerns are consumer data: ifw-core (this repo's spec, schemas, vocabulary and `ifw`) doesn't define, host or exchange them (§5.9).

## 4. Design principle: the core test

Labels such as a project's status, its audience or its risk level are judgments: each is a threshold someone chose, and sites disagree on them. So core follows one rule ([spec §1.1](../info-yaml-v1.md#11-the-core-test)):

> A field belongs in core only when anyone reading the repo would write the same value.

| Passes (fact) | Fails (opinion, judgment or threshold) |
|---|---|
| "installs over USB DFU", "writes the bootloader" | "low risk", "can brick" |
| "the author tested 1.3 on the MK II" | "stable", "works well" |
| "requires a build step", "runs in the browser" | "newcomer-friendly" |
| "last release 2026-03-01" (derived) | "active" / "dormant" |

When a useful field fails the test, core keeps the underlying facts and **each site derives its own label** from them. A few fields are **author attestations** (`hosts[].tested`, `deprecated`, `project_status`, `version_status`): sites show them as the author's word, never as their own judgment.

A second rule follows: **if it lives in git or on a forge, it isn't core.** Release lists, dates, hashes, fork parents and `updated_at` are derived by every consumer the same way, never written by hand ([spec §2.4](../info-yaml-v1.md#24-derived-facts-not-core)).

## 5. Areas

| § | Area | Status | Normative text |
|---|---|---|---|
| 5.1 | Stable identifiers | **Settled for entries**; open for hardware | [spec §4.4](../info-yaml-v1.md#44-identity) |
| 5.2 | Hardware graph | **Open**; the parts entries refer to are fixed | [spec §2.2](../info-yaml-v1.md#22-all-core-fields) (`hosts`, `works_with`) |
| 5.3 | Entry classification | **Settled** | [spec §2.2, §2.3, Appendix A](../info-yaml-v1.md#23-value-lists) |
| 5.4 | Install facts and risk | **Settled** (author side) | [spec §2.2](../info-yaml-v1.md#22-all-core-fields) (`install`) |
| 5.5 | Compatibility | **Settled** (author side); aggregator side open | [spec §2.2](../info-yaml-v1.md#22-all-core-fields) (`hosts[].tested`) |
| 5.6 | Versioning and sync | **Settled** for derived facts; feed between sites open | [spec §2.4, §4.3](../info-yaml-v1.md#24-derived-facts-not-core) |
| 5.7 | `info.yaml` | **Settled** (draft v1) | [info-yaml-v1.md](../info-yaml-v1.md), [README](../README.md) |
| 5.8 | Core vs extension | **Settled** | [spec §2, §3](../info-yaml-v1.md#3-site-extensions) |
| 5.9 | Curation and removal | **Settled** for concerns (consumer data, outside ifw-core); exclusion record open | — |

Each section below says what is decided and what is still open. Where a section is settled, the spec is normative and this RFC only summarises it.

---

### 5.1 Stable identifiers and cross-site matching

**Problem.** Sites match by display name. Slugs change on renames and merges.

**Decided for entries**

- Entry ids are opaque, permanent and prefixed `ent_`, for firmware and tools alike, so correcting `kind` never changes an id.
- **No registry.** `id` is optional in `info.yaml`. Without one, every consumer computes the same **fallback id** from the forge hostname, the forge's permanent numeric repo id and the entry's directory: `ent_` + Crockford base32 of the first 16 bytes of SHA-256(`<forge>:<repo-id>:<dir>`). The repo id, unlike the repo URL, survives renames and transfers.
- `ifw init` and `ifw fix` pin the computed id into the file, so it then also survives a move to another forge or another folder.
- ULIDs are minted only when there is no forge repo id (before the repo exists, or off a recognised forge, where `id` is required).
- A changed id is recorded as an alias; a fork carrying a copied id is detected and gets its own.
- References between entries always use `ent_` ids (`based_on`, `installed_by`, `works_with[].entry`, `superseded_by`). `ifw fix` replaces a repo URL with the entry's id.
- `same_as[]` lists the project's pages on other sites, for matching across sites.

**Open**

- Ids for hardware nodes and for curator-written entries with no `info.yaml`: format, and who mints them.
- Whether hardware ids carry a type prefix. A prefix per node type (`dev_`, `var_`, `plt_`) fixes the type into the id, so "is a platform also a device?" becomes an id migration. A broader hardware prefix avoids that.

### 5.2 Hardware as a graph

**Problem.** A strict manufacturer → device → firmware tree can't express shared modules (Daisy Seed, Raspberry Pi Pico, Teensy), chip variants (ESP32, -S2, -S3; memory sizes), reference hardware, or the dev hardware a project requires.

**Fixed by `info.yaml`: how entries point at hardware**

- `hosts`: the devices, variants or platforms an entry runs on, by shared slug, alias or id. Required for firmware. For a tool, only boards it runs on itself as firmware.
- `works_with`: devices or entries an entry works with but doesn't run on, such as the device an editor is for, a supported controller, or a firmware's companion editor. Each item has an optional `role`: `controller`, `flasher` or `companion`.
- `install.requires_hardware`: dev-hardware slugs needed beyond the device's own port.
- `artifacts[].host`: an artifact for only some hosts.
- A hardware revision (an MK II) is a variant with its own id, named directly in `hosts`.
- **Device facts live on the graph, not in entries**: which install mechanisms a device offers, how to reach its bootloader, and its recovery paths. Sites combine them with what an entry's install writes (§5.4).

`ifw check` resolves every hardware reference against a **shared device list** published by this repo. The list is planned, not yet written.

**Proposal for the graph itself** (still to be argued)

Node types:

- `manufacturer`
- `device`: a sellable or buildable product.
- `variant`: a hardware revision or SKU of a device.
- `platform`: a module or reference board firmware targets (Daisy Seed, Pico, Workshop Computer).
- `chipset`: an MCU, SoC or DSP family, with specs such as flash and RAM.
- `dev_hardware`: programmers, debug probes and breakout boards.

Edges between hardware nodes: `made_by` (device → manufacturer), `variant_of` (variant → device), `built_on` (device → platform), `uses_chip` (platform/device → chipset). Entry → hardware edges are the `info.yaml` fields above.

Entries that host on a platform reach every device built on it, which replaces altstrument's `also_devices` lists and its pseudo-devices (`korg-logue-tools`, `multi-brand-tools`, `diy-platform`, `spin-fv-1`).

**Open**

- How much chipset detail is core, and how much is an extension?
- Is a platform also a device when it is sold on its own, as with the Daisy Seed? (See the id question in §5.1.)
- The device-node fields for install mechanisms, bootloader access and recovery paths.
- Where the device list lives, how it is published and who may add to it.

### 5.3 Entry classification

**Decided** (definitions in [spec Appendix A](../info-yaml-v1.md#appendix-a-term-definitions-draft))

- `kind`: `firmware` or `tool`.
- `firmware_type`, **single-valued**: `full-replacement`, `framework`, `engine`, `app`, `content-pack`, `user-plugin`, `reference-template`.
- `tool_role[]`: `editor`, `librarian`, `flasher`, `patcher`, `sdk`, `emulator`, `companion`, `converter`, `utility`.
- `runtime[]`: `browser`, `desktop`, `mobile`, `cli`, `on-device`, `daw-plugin`.
- `features[]`: a **governed vocabulary**, each term with a definition and aliases. An unknown term is an error; `ifw fix` moves it to `tags`. Seeded from the participating sites' classifications.
- `tags[]`: open, lowercase kebab-case, descriptive only. The pipeline for new `features` terms.
- `built_with`: languages, toolchain, dependencies, build environment and build command.

Each list has one of three kinds of governance: spec-defined lists change only with spec versions; `features` changes through the Working Group; `tags` are open.

**Notes**

- **No `audience` field.** "Newcomer-friendly" is a judgment. Sites derive it from `runtime`, `artifacts[].method` and the derived `needs_build` (§5.6).
- **Free tags are core**, not in an extension namespace, so authors never write tags for one particular site.
- A repo that ships both a tool and firmware is **two entries**, linked by `works_with` with role `companion`.

### 5.4 Install facts and risk

**Problem.** "Can this brick my device?" depends on what the update writes, how the device can be recovered, and the update mechanism. One boolean can't carry that.

**Decided.** Authors write facts in an `install` block:

```yaml
install:
  mechanism: [usb-dfu]          # usb-dfu | uf2 | sd-card | midi-sysex | web-installer | vendor-updater | swd-jtag | other
  writes: [app-region]          # app-region | bootloader | full-flash | external-storage-only | user-data | calibration | unknown
  preserves: [user-data]        # user-data | calibration
  requires_hardware: [st-link]  # dev hardware beyond the device's own port
```

- Install facts can be set **per entry, per version, per artifact and per part**, most specific wins. `ifw` resolves them, and the feed carries a resolved `install` on each artifact.
- **Recovery is a device fact** on the hardware graph (§5.2), not something each entry restates.
- **The risk level is computed by each site**, from `writes`, `preserves`, `mechanism` and `requires_hardware` plus the device's recovery paths. It is not shared, or appears only in `x-<site>`.
- In the shared feed, install facts carry `assessed_from` (`author`, `platform-architecture`, `user-report`…). In `info.yaml` it is always `author`, so it isn't written.

**Migration for altstrument.** `brick_risk: true` entries are reviewed case by case into `install` facts. altstrument's current rule, to flag only installs that can't be recovered without extra hardware, becomes altstrument's own derivation of its risk label.

### 5.5 Compatibility and validation

**Problem.** Chip and device compatibility changes with individual commits and releases, and checking it by hand is exhausting.

**Decided for authors.** `info.yaml` holds only what the author ran: `hosts[].tested` rows of `{ version, result: works | broken, on?: hardware | emulated }`. A missing row means untested.

Community confirmation, flash metrics, `confirmations` and `last_checked` are **aggregator data**, kept by sites, not authors.

**Proposed feed mapping:**

| `info.yaml` | Feed `status` |
|---|---|
| `result: works, on: hardware` | `author-tested-hardware` |
| `result: works, on: emulated` | `author-tested-emulated` |
| `result: works`, no `on` | `author-tested` |
| `result: broken` | `known-broken`, with `on` kept as a qualifier |
| no row | `untested` |

**Proposal for the aggregator side:** a claim keyed by entry (or version) × device or variant, with `status` (adding `community-confirmed` and `flashes-only`), `confirmations`, `sources` and `last_checked`. Flash metrics alone can at most raise a claim to `flashes-only`.

**Open**

- The threshold for `community-confirmed` (3 is a starting point).
- Where user reports live, and how spam is handled.
- Whether sites pool community confirmations. Author claims stay separate either way.
- Verifiable test attestation (CI on hardware or a simulator) is future work; it isn't authored in v1.

### 5.6 Versioning and incremental sync

**Problem.** Consumers can't tell what changed, so they re-pull everything.

**Decided: derived facts.** For entries with an `info.yaml`, everything about history comes from git and the forge, by rules every consumer applies the same way ([spec §2.4, §4.3](../info-yaml-v1.md#43-deriving-facts)):

- **Release history** is the forge's release list, or git tags when there are none. Authors don't write it. `release_tags` assigns releases to entries in a monorepo.
- `updated_at`, `revision`, last commit and release dates, `archived`, the fork parent and asset hashes are derived.
- Availability is derived from `source_status` and whether there is anything to install: `needs_build` (open source, nothing prebuilt) or `nothing_installable` (closed, nothing to install yet, such as an announced project).
- **Asset integrity:** a consumer records each release asset's `sha256` the first time it sees it and never offers a later copy that differs.

Note the name clash: in `info.yaml`, `versions` is a map of **per-version overrides** (for example, deprecating everything below 1.2), not release history.

**Proposal: the feed between sites** (still to be argued)

- Each record carries `updated_at` and a monotonic `revision`.
- Each feed has an envelope: `{ "schema_version": "1.0", "generated_at": "…", "license": "CC-BY-4.0", "items": [ … ] }`.
- A change feed, `/api/changes.json?since=<timestamp|cursor>`, returns created, updated and deleted ids. Tombstones cover removals and merges, and a merge carries a `merged_into` pointer.
- ETags or `Last-Modified` on the bulk endpoints.
- Each entry appears **once**, with its `hosts[]`, instead of being repeated under every device.

**Open**

- Cursor vs timestamp.
- How long to keep tombstones.
- Is a git-based dataset (clone and diff) also an acceptable sync channel between sites?

### 5.7 Repo-native metadata: `info.yaml`

**Decided.** [info-yaml-v1.md](../info-yaml-v1.md) is the draft spec, with JSON Schemas in [schemas/](../schemas/) and the `ifw` CLI in [packages/ifw](../packages/ifw/). Summary:

- **Filename:** `info.yaml` or `info.yml`, one entry per directory. A file counts only when its `schema:` is this spec's URL, so other projects' `info.yaml` files are skipped.
- **Monorepos:** consumers walk the repo tree. An optional root `.ifw.yaml` narrows the walk (`entries`) and holds `defaults` shared by entries; `release_tags` assigns releases to each entry.
- **Discovery:** the GitHub topic `instrument-firmware`. Other forges are added by URL through a site's request form in v1; topic crawling elsewhere and a well-known URL are later additions.
- **Precedence:** how a site combines author data with its own is site policy. Curator overrides are shown as edited by the site.
- **Validation:** strict for authors (`ifw check`), tolerant for consumers, with one set of error rules every site applies the same way, so a file never shows on one site and not another ([README, Validation](../README.md#validation)).
- **Tooling:** `ifw init`, `check`, `fix` and `publish`, an author guide and an agent skill. A GitHub Action is planned.

**Main fields beyond identity and classification**

- `artifacts`: each way to get the firmware, with a `method` (`download`, `installer`, `purchase`, `patch-your-own`) and a locator (`file`, `release_asset`, `url` + `sha256`, or `parts`). Installers need these instead of scraping release pages.
- `source_status` (from altstrument), so closed and binary-only firmware can publish from a metadata-only repo. `source` is written only when the code isn't in the repo holding the file.
- `media`, `links`, `license_notes`, `draft`.
- Lifecycle: `recommended_version`, `deprecated`, `superseded_by`, and per-version overrides in `versions`.

### 5.8 Core vs extension fields

**Decided**

- **Core, required:** `schema`, `name`, `kind`, `summary`, `authors`, `license`, plus `hosts` for firmware (`hosts` or `works_with` for a tool). Required fields are checked after `.ifw.yaml` defaults apply.
- **Core, optional:** everything else in [spec §2.2](../info-yaml-v1.md#22-all-core-fields).
- **Extensions:** `x-<site>` blocks. Consumers ignore namespaces they don't know. Namespaces are first come, first served, with no registry.
  - A block is **unsupported** by default; giving it a `schema` URL makes it **public** and versioned, so others may depend on it.
  - An extension schema may **narrow** core fields for its own site (a tag limit, say), never widen them.
  - A block may not repeat a core field to give it a different value for one site.
- **Site-side data:** labels a site derives (activity, risk, audience, quality) and curator overrides live on the site, not in the author's file.

**Why there is no `status`, and no required `id`, `updated_at` or `source`**

- `status` (active, dormant…) is a threshold, so it fails the core test. `deprecated` is core, `project_status` is an author attestation, and sites derive activity from the forge.
- `id` is computed when absent (§5.1); `updated_at` lives in git (§5.6).
- `source` is the hosting repo unless written. A `homepage` or a purchase artifact is required only when the source isn't open.

**Open.** Promoting extension fields into core is out of scope for v1; a process can be defined later.

### 5.9 Curation, concerns and removal

**Considerations**

- Excluding legally uncertain projects silently hides useful information. Documenting the concern alongside the entry is an alternative, and altstrument takes that approach.
- Authors need a clear way to request updates or removal.

**Decided: concerns are consumer data.** Legal, trademark or redistribution concerns about a project, and how to treat reverse-engineered or discontinued-device projects, are each consumer's own judgment. ifw-core doesn't define, host or exchange them: they are not in `info.yaml`, the shared schemas or the feed between sites, and `ifw` doesn't check for them. A consumer that records concerns keeps them on its own side. Whether a consumer links to a particular artifact (a patched stock image, say) is its own policy too.

**Also decided.** `info.yaml` is the preferred submission path, so authors control their own listing. Crawlers follow `robots.txt`, Content-Signal and exclusion lists, even for repos carrying the topic.

**Proposal, still to be argued**

- A shared **exclusion/removal record** (`url`, `reason`, `date`, `scope: entry | permanent`) that sites can choose to honor across the network.

---

## 6. Feeds, licensing, attribution and governance

- **Schemas** are JSON Schema at stable, versioned URLs. Spec-defined lists and fields follow semver: additions are minor, renames and removals are major. The schema site's domain is not chosen yet (`<tbd>` in the spec).
- **Governance:** the core schema and the `features` vocabulary are governed by the [Schema Working Group](../README.md#governance). Proposals and decisions are public issues on this repo. Once this RFC settles the core, each later change is its own proposal, not a reopening of the whole RFC.
- **Data licence:** keep CC BY 4.0 for feeds. Extend it explicitly to manufacturer records, and say how attribution should look when data is re-syndicated.
- Sites that consume another site's data or editorial content link back to the source.

## 7. Next steps

| # | Step | Owner | Status |
|---|---|---|---|
| 1 | Set up a discussion channel for schema work | Phil | Done ([#15](https://github.com/ifw-working-group/ifw-core/discussions/15)) |
| 2 | Share existing tool and category classifications, to seed the `features` vocabulary (§5.3) | Richie, others | |
| 3 | Add versioning and change info to the altstrument feed (§5.6) | Phil | |
| 4 | Look into installer flashing metrics as a compatibility signal (§5.5) | Phil | |
| 5 | Draft the `info.yaml` spec and choose a discovery tag (§5.7) | Phil and Dune | Draft done: [info-yaml-v1.md](../info-yaml-v1.md), topic `instrument-firmware` |
| 6 | Replace boolean `brick_risk` with `install` facts and a derived risk label (§5.4) | Phil | |
| 7 | Agree on graph node and edge types for hardware (§5.2) | All | |
| 8 | Publish the shared device list that `hosts` and `works_with` resolve against (§5.2) | | |
| 9 | Choose the schema site's domain (§6) | | |
| 10 | Ship the `ifw` GitHub Action (§5.7) | | |

## 8. Open questions (rollup)

1. Hardware ids: format, type prefixes, and who mints them (§5.1). *Entry ids are settled.*
2. Hardware graph: chipset detail, platform vs device, device-node install and recovery fields, and who maintains the device list (§5.2).
3. Community compatibility: threshold for `community-confirmed`, where reports live, and pooling between sites (§5.5).
4. Feed between sites: cursor vs timestamp, tombstone retention, and whether a git dataset is an acceptable channel (§5.6).
5. A shared exclusion/removal record (§5.9).
6. The schema site's domain (§6).
7. Promoting extension fields into core (§5.8). *Deferred past v1.*

**Decided in v1**

- Who governs the vocabulary and schema: the Schema Working Group (§6).
- Whether risk and compatibility are per entry, per version or per target: install facts resolve entry < version < artifact < part; author compatibility is per host and version (§5.4, §5.5).
- Whether `level` is stored or computed: computed by each site (§5.4).
- Single or multi-valued `firmware_type`: single (§5.3).
- `info.yaml` filename, discovery topic and monorepos (§5.7).
- Concerns, and how to treat reverse-engineered or discontinued-device projects: consumer data, outside ifw-core (§5.9).
- Whether to exclude zero-star or abandoned repos: site inclusion policy, a non-goal (§3). Core gives the derived facts to decide by.

---

## Appendix A: altstrument at the start (2026-11-25)

altstrument was the reference implementation the RFC started from.

| Entity | Key notes |
| :---- | :---- |
| Manufacturer | ID is the slugified name. Devices point at manufacturers by **name string**, and 9 names have no manufacturer file |
| Device | ID is the file slug. `category` enum (12 values). `platform` is **free text**: 191 distinct strings across 271 devices. `related` links to device slugs |
| Firmware / tool entry | ID is `device-slug/entry-slug`, so it is **path-based**. Tools are the same record with `kind: tool` |
| Tags | Free-form kebab-case. Runtime ("web", "cli", "python") lives only in tags |

Entry fields then: `kind`; `status` (`active`, `maintained`, `dormant`, `archived`, `announced`, `unknown`); `source_status`; `distribution` (`download`, `browser-installer`, `patch-your-own`, `commercial`, `source-only`); `license`; `authors[]`, `also_devices[]`, `based_on`; a boolean `brick_risk` (77 entries `true`); `versions[]` release history; free-text `requires_stock` and `install_notes`.

Feeds then: `/api/catalog.json` (entries repeated under each `also_devices` device), `/api/stats.json`, `/feed.xml` and `/.well-known/api-catalog` (RFC 9727). None carried a schema version, a generated-at time or a per-record `updated_at`.

Where those fields went:

| altstrument | `info.yaml` v1 |
|---|---|
| `status` | derived dates and `archived`, authored `deprecated`, `project_status`; label derived per site |
| `distribution` | `artifacts[].method`, plus derived `needs_build` / `nothing_installable` |
| `also_devices` | `hosts` (a platform host covers every device built on it) |
| `brick_risk` | `install` facts; risk label derived per site |
| `versions[]` | the forge's release list |
| `requires_stock`, `install_notes` | `artifacts[].requires_stock`, `artifacts[].notes`, `links.manual` |
| runtime in tags | `runtime` |

**Precedent for repo-native metadata.** altstrument already built Music Thing Workshop Computer entries from each card repo's `info.yaml`, which proved the approach.

## Appendix B: Glossary

| Term | Meaning |
| :---- | :---- |
| **Device** | A sellable or buildable product (an NTS-1 or an FM-1) |
| **Variant** | A hardware revision or SKU of a device (MK II, memory size) |
| **Platform** | A module or reference board that firmware targets and products are built on (Daisy Seed, Pico, Workshop Computer) |
| **Chipset** | An MCU, SoC or DSP family (STM32H7, ESP32-S3, RP2040) |
| **Host** | A device, variant or platform an entry runs on |
| **Firmware** | Code that runs on the device |
| **Tool** | Software that supports a device without being its firmware: it edits, installs, builds or emulates |
| **Artifact** | One way to get the firmware: a download, an installer, a purchase page or a patch to apply |
| **Derived fact** | A fact consumers read from git or the forge, never written by the author |
| **Core / extension** | Facts every site shares / an `x-<site>` block one site defines |

Full term definitions are in the [spec](../info-yaml-v1.md#1-terms-and-the-core-test) and its [Appendix A](../info-yaml-v1.md#appendix-a-term-definitions-draft).

## Appendix C: Prior art

- TheFirmwareHub `fmhub.json`: <https://thefirmwarehub.com/kb/#listed>
- mutant.cloud: <https://mutant.cloud/#/make>
