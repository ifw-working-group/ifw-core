# Validation

Rules that `ifw check` applies, and that every consumer applies the same way. The [spec](../info-yaml-v1.md) defines the fields; this page defines what happens when they are wrong.

## Errors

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
- a host, a `works_with` device, an `artifacts[].host`, a `requires_stock` key or an `install.requires_hardware` item that is not in the [hardware lists](../registry/), or names a record of the wrong type (a manufacturer as a host, a platform in `requires_hardware`). A name that is only in a device's `sold_as` is one of these; the message names that device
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
- a `release_asset` in force for a hand-written version: one in `releases` that the forge doesn't have, so there is no release to match (that artifact, for that version)

**Versions and releases**
- a `release_tags` without exactly one `*`
- two entries in one repo whose `release_tags` claim the same tag
- two `versions` range keys that overlap
- a `versions` key overriding `recommended_version`, `release_tags`, `releases` or `listing`

**Files and defaults**
- both `info.yaml` and `info.yml` (or `.ifw.yaml` and `.ifw.yml`) in one directory
- `.ifw.yaml` defaults setting `schema`, `id`, `name`, `versions`, `release_tags` or `releases`
- `entries` in a `.ifw.yaml` below the repo root

## Warnings

**Fields and values**
- an unknown core key
- an unquoted numeric version (`recommended_version`, a `versions` key, `releases[].version`, `hosts[].tested.version`, `requires_stock`)
- `firmware_type` on a tool, or `tool_role` on firmware
- `superseded_by` without `deprecated: true`
- evaluative words in `summary` or `tags`
- a tag that is a `features` term or a former name of one (`ifw fix` moves it), or looks like a respelling of a common tag
- a `features` term listed without any of the terms it requires, such as `usb-midi` without `usb-device` or `usb-host`
- an `x-<site>` block that repeats a core field
- a hardware reference to a record that was merged into another (`ifw fix` writes the one it was merged into) or withdrawn
- a `full-replacement` or `framework` whose `hosts` names a family that shares only plugins or ROMs (spec §5)

**Versions and releases**
- a `recommended_version` that is not a known release, or is pending (below). Known releases are the release list, hand-written versions included (spec §4.3)
- a `versions` key that matches no known version
- a pending version in `releases`: one the forge doesn't have that is newer than its oldest release, so it is not released yet
- dates, or versions that parse, going backwards in `releases`, which lists the newest first
- a version that doesn't parse (spec §2.6), which no range can match
- a repo with releases and more than one entry, where an entry has no `release_tags` (it gets none of them, only its own `releases`), unless it says `listing: none`

**Artifacts and install facts**
- a `release_asset` off a recognised forge, or on one the validator can't read releases from (use `url` + `sha256`)
- an `install.mechanism` that clashes with `format` (e.g. `syx` over `usb-dfu`) or isn't offered by the host device
- the same region in `writes` and `preserves`
- a `versions` key's `install` field that every artifact of that version sets itself, so it has no effect (replace `artifacts` instead)

**Files and defaults**
- an `entries` glob that matches no `info.yaml`
- a `.ifw.yaml` default that every entry below overrides
- `listing: none` in a `.ifw.yaml`'s `defaults` with no entry below it, so it covers nothing (spec §4.6)

## Info

- no `id` on a recognised forge (`ifw fix` pins the computed one)
- a hardware reference written as an alias (`ifw fix` writes the slug)
- no artifacts
- no `install` facts

## Consumer behaviour on errors

Validation is strict for authors; ingestion is tolerant for consumers. Every site does the same, so a file never shows on one site and not another.

- **Honour `listing: none`** (spec §4.6). Don't list the entry, from the file or from anything else the consumer knows about the project, and remove an existing listing the next time the file is read. The required fields don't apply to such an entry, so it is never rejected for missing one.
- **Reject the file** on a YAML syntax error, or when a required field is missing or invalid after defaults are applied (spec §2.5). A `.ifw.yaml` with a syntax error rejects every entry below it, since none of them can be resolved. A firmware file whose hosts are all invalid counts as missing `hosts`.
- **Drop and report** any other invalid value, at the smallest unit that contains it: one artifact (a bad part drops its whole artifact), one host, one `works_with` item, one media item, one `releases` item or one field. Use the rest of the file. A field a `versions` key or a `.ifw.yaml`'s `defaults` may not set is dropped from there, so a `versions` key can't undo `listing: none`.
- **Always drop** an artifact with a missing or malformed `sha256` where one is required. Never offer it as a download.
- **Never offer** a release asset whose hash differs from the one recorded the first time that asset was seen in that release (spec §2.4). Report it as possible tampering, and hold it until reviewed.
- **Keep and ignore** unknown keys (a warning).
- **Parse safely:** as YAML 1.2, so a `<<` merge key is an ordinary unknown key and every consumer gets the same data, and with a limit on alias expansion (e.g. `maxAliasCount` in the `yaml` npm library), so a small file can't expand into a huge one. A file over the limit is rejected like a syntax error.
- **Report dropped values** to the author; how is up to each site (spec §3.4). `ifw check` and the GitHub Action fail on any error, so authors catch problems before a crawler does, and `ifw check --resolved` lists what consumers drop.

These rules are functions in `instrument-firmware/core` (`ingest`, `prune`; see [the library](../packages/ifw/README.md#the-library-instrument-firmwarecore)), and the [conformance fixtures](../conformance/) pin their results for consumers in other languages.
