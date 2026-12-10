# `info.yaml` v1: draft spec

Status: **draft for discussion**. Nothing here is implemented.
Context: RFC 0001 §5.7 (repo-native metadata), next step #5 (Phil and Dune).
Scope: this file defines the schema. Validation rules, consumer behaviour, tooling (`ifw`, the GitHub Action) and governance are in [README.md](README.md).

## 1. Terms and the core test

An `info.yaml` describes one firmware or tool project, in the project's own repo, so sites stop scraping READMEs. It has two layers. **Core** is facts anyone reading the repo would agree on, shared by every site. **Extensions** are where each site adds what isn't fact: the author's preferences and self-assessments for that site, and site-only features. Opinions about a project (status, risk, quality) are never written by the author; each site derives its own from the core facts.

**Terms**

- **Entry:** one project, described by one `info.yaml` in its own directory.
- **Author:** whoever maintains the entry's repo and writes its `info.yaml`.
- **Consumer:** anything that reads `info.yaml`: a catalog site, an installer, a crawler, a tool.
- **Core fields:** the top-level keys this spec defines (§2). Facts only (§1.1).
- **Extension fields:** keys inside an `x-<site>:` block, defined by that site (§3).
- **Forge:** the service hosting the repo (GitHub, Codeberg, GitLab…). Not to be confused with a host.
- **Host:** a device, variant or platform an entry runs on (`hosts`). Devices, variants and platforms are nodes of the RFC 0001 §5.2 hardware graph, published by the schema repo and named by slug, alias or id; `ifw check` resolves `hosts`, `works_with` devices and `artifacts[].host` against it.
- **Locator:** the field that says where an artifact's bytes are: `file`, `release_asset`, `url` or `parts`. With method `purchase` or `installer`, a `url` is a page to buy or install from, not the bytes, and it takes no `sha256`.
- **Derived fact:** a core fact that comes from the repo or forge, not from the author (§2.4).
- **Repo:** the repo (or monorepo folder) hosting the `info.yaml`, recorded as the derived `repo`. Not to be confused with `source`, where the code lives when it isn't there.
- **Lock file:** `info-lock.yaml`, where tools record derived facts that stay true (§4.3).
- **Overlay:** applying one set of values over another: `.ifw.yaml` defaults, then the entry, then a `versions` override (§2.5).
- **Resolved entry:** an entry after every overlay, as consumers see it.

| Level | What | Who defines it | Where it lives |
|---|---|---|---|
| **Core** | Ground truths about the firmware: facts with no opinions | RFC 0001, shared by every site | top-level keys of `info.yaml` |
| **Extension** | What a consuming site adds: author-stated preferences and self-assessments, site-only features, and the site's own derived and editorial judgments | that site | `x-<site>:` in `info.yaml` (author-written), plus the site's own data (derived etc.) |

Each site adds its own `x-<site>:` extension (§3). A consumer reads core and ignores namespaces it doesn't know (RFC §5.8). Namespaces are first come, first served for now, with no registry. How a site combines author data with its own (overrides, precedence) is up to that site; core only defines what the file says.

### 1.1 The core test

A field belongs in core only when **anyone reading the repo would write the same value**. It is a fact, checkable against the code, the releases or the hardware.

| Passes (fact) | Fails (opinion, judgment or threshold) |
|---|---|
| "installs over USB DFU", "writes the bootloader" | "low risk", "can brick" (a judgment about severity) |
| "the author tested 1.3 on the MK II" | "stable", "works well" |
| "requires a build step", "runs in the browser" | "newcomer-friendly" |
| "last release 2026-03-01" (derived) | "active" / "dormant" (a threshold someone chose) |
| "deprecated, superseded by X" (the author's declared fact) | "recommended", "best for beginners" |
| `midi-clock` (a feature it has) | `essential`, `experimental` as tags |

**Author attestations.** A few fields record what the author states rather than something a reader could check: `hosts[].tested`, `deprecated`, `project_status` and `version_status`. They pass as facts about the statement ("the author says it is in maintenance mode" is true whoever reads the file). Consumers present them as the author's word, never as their own judgment, and derive their own labels (activity, maturity) separately.

Prose (`summary`, `description`) and free `tags` can't be checked mechanically. The core rule for them is **descriptive only**: what it does, not how good it is. Validators can flag obvious superlatives, but that is guidance, not enforcement.

When a useful field fails the test, the fix is usually to **put the underlying facts in core and let each site derive its own label**. Examples: `audience` becomes artifacts + `source_status` + `runtime`; `brick_risk` becomes `writes` + `preserves` + `mechanism`, plus the device's recovery from the hardware graph; `status` becomes release and commit dates.

## 2. Core fields

### 2.1 Minimal file

A minimal `info.yaml` has only the required core fields, plus the recommended `id`:

```yaml
# yaml-language-server: $schema=https://<tbd>/info/v1.json
schema: https://<tbd>/info/v1.json
id: ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C
name: Example Firmware
kind: firmware
summary: Replaces the NTS-1 stock OS with a four-voice wavetable engine.
authors:
  - name: Jane Doe
    url: https://github.com/janedoe
license: GPL-3.0-only
hosts: [korg-nts-1]
```

Required: `schema`, `name`, `kind`, `summary`, `authors`, `license`, and `hosts` for firmware. A tool needs `hosts` (if it runs as firmware on a device) or `works_with` (the devices it is for), or both.

This example and the next (§2.2) define core: every top-level key they show is a core field. Anything else belongs in an `x-<site>` block (§3) or on a site's own side (§3.3).

### 2.2 All core fields

```yaml
# yaml-language-server: $schema=https://<tbd>/info/v1.json

# ---- identity ----
schema: https://<tbd>/info/v1.json   # REQUIRED. Marks the file as ours; the major version is in the URL.
id: ent_5VRP0NJCM9QH9P6XS69T92HEC4   # RECOMMENDED; REQUIRED off a recognised forge (§4.4). Pinned by `ifw init`/`fix`. Never edit.
draft: false                          # OPTIONAL. true: not ready to be listed anywhere.

# ---- what it is ----
name: Example Firmware                # REQUIRED
kind: firmware                        # REQUIRED. firmware (runs on the device) | tool (supports a device: see hosts, works_with)
summary: >-                           # REQUIRED. 1 to 280 characters, descriptive, no evaluative language.
  Replaces the NTS-1 stock OS with a four-voice wavetable engine.
description: |                        # OPTIONAL. Markdown, descriptive.
  …

# Classification (RFC §5.3). Each term has a written definition (Appendix A), so it is checkable.
firmware_type: full-replacement       # OPTIONAL, kind: firmware. full-replacement | framework | engine | app | content-pack | user-plugin | reference-template
tool_role: [editor, librarian]        # OPTIONAL, kind: tool. editor | librarian | flasher | patcher | sdk | emulator | companion | converter | utility
runtime: [on-device]                  # OPTIONAL. browser | desktop | mobile | cli | on-device | daw-plugin
features: [wavetable, polyphonic, midi-clock]   # OPTIONAL. Governed vocabulary; an unknown term is an error (`fix` moves it to tags).
tags: [granular-looper]               # OPTIONAL. Open, lowercase kebab-case, descriptive only.

# OPTIONAL. Implementation and build. Without it, consumers use the forge's detected languages.
# Overlays per key (§2.5).
built_with:
  languages: [cpp, c]                 # c | cpp | rust | lua | python | javascript | typescript | faust | max | pd | supercollider | assembly | other
  toolchain:                          # OPTIONAL. Compilers, build systems, IDEs. Open, kebab-case.
    - { name: arm-none-eabi-gcc, version: "12.3" }   # version OPTIONAL
    - make                            # short form: name only
  dependencies:                       # OPTIONAL. SDKs and libraries (hardware goes in hosts). Open, kebab-case.
    - name: daisysp
      version: "1.0.0"                # OPTIONAL. Only when no manifest or submodule pins it; pins go in the lock (§4.3).
      license: MIT                    # OPTIONAL. SPDX. Authored only; not derived in v1.
      source: https://github.com/electro-smith/DaisySP   # OPTIONAL. Helps `ifw sync` find its pin.
    - libdaisy                        # short form: name only
  environment: [Dockerfile]           # OPTIONAL. Repo paths defining the build environment (Dockerfile, .devcontainer/, flake.nix…).
  build: make                         # OPTIONAL. Builds the artifacts from a clean checkout, in that environment.

# ---- who and terms ----
authors:                              # REQUIRED, at least one
  - name: Jane Doe                    # REQUIRED
    url: https://github.com/janedoe   # OPTIONAL
license: GPL-3.0-only                 # REQUIRED. SPDX expression | proprietary | unspecified
license_notes: Wavetables in assets/ are CC-BY-4.0.   # OPTIONAL. What the SPDX expression can't say.
source_status: open                   # OPTIONAL, default open. The firmware's code, not this repo: open | patcher-only | binary-only | closed.
                                      # Not open: homepage or a purchase artifact is required.
project_status: "Active"              # OPTIONAL. Author attestation only (§1.1): open text, the author's word on the project's
                                      # state (Active, Maintenance mode, WIP…). Sites still derive their own activity status.

# ---- what it runs on (RFC §5.2) ----
hosts:                                # REQUIRED for firmware. Devices, variants or platforms, by shared slug, alias or id.
                                      # For a tool: only boards it runs on itself as firmware (e.g. m5stack-cardputer).
  - device: korg-nts-1-mk2            # a hardware revision is a variant, named directly
    tested:                           # OPTIONAL. The author ran this version on this host.
      - version: "1.3.0"              # a known release (§4.3)
        result: works                 # works | broken. Community reports are aggregator data, not here.
        on: hardware                  # OPTIONAL. hardware | emulated. Omitted: unspecified, never assumed hardware.
  - korg-nts-1                        # short form: no tested rows

# OPTIONAL. Devices and other entries this entry works with but doesn't run on: the
# device an editor or flasher is for, a controller a firmware supports, or a companion
# entry such as a firmware's editor. What a tool does is its `tool_role`.
works_with:
  - device: novation-launchpad-x      # each item names a device or an entry (below), not both
    role: [controller]                # OPTIONAL. What the LISTED item does: controller | flasher | companion.
  - entry: ent_9F3A…                  # another entry, by its `ent_` id (as `based_on`)
    role: [companion]                 # here: the listed editor is this firmware's companion
  - device: korg-nts-1                # no role: a plain "works with"

# ---- relations ----
based_on: ent_01J…                    # OPTIONAL. The `ent_` id of the entry it derives from. `ifw sync` fills it for a forge fork.
                                      # Entries are always referred to by `ent_` id; `ifw fix` replaces a repo URL with that entry's id.
same_as: [https://patchstorage.com/example-firmware/]   # OPTIONAL. This project's pages on other sites.

# ---- getting it onto the device ----
# OPTIONAL. Install facts behind risk (RFC §5.4); each site derives its own level.
# Defaults for every artifact; an artifact's or part's `install` overrides them per key.
# Device facts (mechanisms offered, bootloader access, recovery) live on the hardware
# graph. What the firmware writes at runtime (self-update…) is a `features` term.
install:
  mechanism: [usb-dfu]                # OPTIONAL. The path used: usb-dfu | uf2 | sd-card | midi-sysex | web-installer | vendor-updater | swd-jtag | other
  writes: [app-region]                # OPTIONAL. Every region overwritten: app-region | bootloader | full-flash | external-storage-only | user-data | calibration | unknown
  preserves: [user-data]              # OPTIONAL. Documented to stay intact: user-data | calibration. In neither list: unknown.
  requires_hardware: [st-link]        # OPTIONAL. dev_hardware slugs (RFC §5.2) needed beyond the device's own port.

# OPTIONAL. The ways to get it, one item each. With none, availability is derived (§2.4).
artifacts:
  - name: Prebuilt                    # OPTIONAL. A label.
    method: download                  # OPTIONAL. download (default) | installer | purchase | patch-your-own
    release_asset: "example-*.bin"    # Locator, one of: file | release_asset | url | parts (below).
                                      # release_asset: the newest release's asset matching the pattern (under a
                                      # `versions` key, that release's). Its hash is recorded in the lock (§4.3).
                                      # Patterns: §2.6. More than one match in a release is an error for this artifact.
    format: bin                       # OPTIONAL. uf2 | bin | hex | syx | dfu | zip | elf | other
    host: korg-nts-1-mk2              # OPTIONAL. Only for this device or variant, or a list of them: [a, b]. Omitted: every host.
    requires_stock: ">=1.2"           # OPTIONAL. Stock OS needed: one range, or per host { korg-nts-1-mk2: ">=1.2" }.
    installed_by: ent_7K2M…           # OPTIONAL. The tool entry that installs it, by `ent_` id. Stands in for a locator.
    notes: Back up your presets first.   # OPTIONAL. Short Markdown; long steps go in links.manual.
    install: { mechanism: [web-installer] }   # OPTIONAL. Overrides `install` above, per key.
  - file: build/example-1.3.0.bin     # in this repo; hash in the lock, or computed by consumers
  - url: https://example.com/example-full-mk2.bin
    sha256: e3b0c442…                 # REQUIRED with a url when method is download. 64 lowercase hex characters, no prefix.
  - parts:                            # files installed together, each with its own locator, format and install
      - { file: build/boot.bin, format: bin, install: { writes: [bootloader] } }
      - { file: build/app.bin, format: bin, install: { writes: [app-region] } }
  - method: installer
    installed_by: ent_7K2M…           # no locator: the tool's own entry has the URL
  - method: purchase
    url: https://example.com/store    # a page, not a download: no sha256
  - method: patch-your-own            # no locator needed
    requires_stock: "1.2"
    installed_by: ent_3QX…            # the patcher tool

# ---- pointers ----
media:                                # OPTIONAL. Demos; the first video is the author's main one.
  - type: video                       # video | audio | image
    url: "https://www.youtube.com/watch?v=…"   # exactly one of url | file (a path in this repo)
    alt: The engine morphing between wavetables   # OPTIONAL. Text alternative.
    version: "1.3.0"                  # OPTIONAL. Label: the release it shows. A different list for one version is `versions.<v>.media`.
  - { type: audio, url: "https://soundcloud.com/janedoe/demo" }
  - { type: image, file: docs/screenshot.png, alt: Main page }
homepage: https://janedoe.dev/example # OPTIONAL. Project site, forum thread or installer page.
source: https://codeberg.org/janedoe/example   # OPTIONAL. Where the code lives, only when it isn't in the repo holding this file
                                      # (e.g. a metadata-only repo). Omitted: the code is in `repo`, the hosting repo (§2.4).
links:                                # OPTIONAL. Everything else, by name: a URL or a repo path. Known keys: manual (how to install
                                      # and use it, incl. long install steps), changelog, discussion (the project's own community),
                                      # issues, editor (a web editor or configuration page), donate. Any other lowercase
                                      # snake_case key is allowed and shown with its key as the label.
  manual: https://janedoe.dev/example/manual
  changelog: CHANGELOG.md
  discussion: https://discord.gg/…    # the project's own community
  editor: https://janedoe.github.io/editor/

# ---- lifecycle ----
recommended_version: "1.3.0"          # OPTIONAL. Default: the newest release (§4.3).
release_tags: "turing-machine-v*"     # OPTIONAL. Monorepos: the tags that are this entry's releases; `*` is the version (§2.6).
                                      # Default: every tag if the repo has one entry, none otherwise (§4.3).
deprecated: false                     # OPTIONAL. The author declares end of life.
superseded_by: ent_01J…               # OPTIONAL, only with deprecated: true (otherwise a warning, and it is ignored). An `ent_` id: another entry; otherwise a version of this one.

# OPTIONAL. Per-version overrides of any field above except `schema`, `id`, `name`, `kind`,
# and the fields that choose versions: `recommended_version` and `release_tags`.
# The release list itself is derived (§2.4). Keys: an exact version or a range (§2.6: "<1.2",
# ">=1.0 <2.0"); the exact key wins, and overlapping ranges are an error. Applied after
# `.ifw.yaml` defaults, with the same overlay rule (§2.5): lists replace, never append.
# To change one version's install facts, replace its `artifacts`.
versions:
  "<1.2":
    deprecated: true                  # the usual case: an old line is end of life
    superseded_by: "1.3.0"
    version_status: "Maintenance mode"   # OPTIONAL. Author attestation only, like project_status, for these versions (alpha, beta…).
  "1.3.0":
    media: [{ type: video, url: "https://www.youtube.com/watch?v=…" }]
    artifacts:                        # replaces the list above, for 1.3.0
      - release_asset: "example-*.bin"   # that release's asset
        install: { writes: [full-flash] }   # 1.3.0 also rewrites the bootloader

# ---- site extensions ----
x-examplesite: { … }                  # OPTIONAL. One block per site (§3).
```

### 2.3 Value lists

Fields that take values from a list fall into three kinds:

| Kind | Fields | A value not in the list |
|---|---|---|
| Spec-defined (structural) | `kind`, `firmware_type`, `tool_role`, `runtime`, `source_status`, `built_with.languages`, `hosts[].tested.result` and `.on`, `works_with[].role`, `install.mechanism`, `.writes` and `.preserves`, `artifacts[].method` and `.format`, `media[].type` | an error |
| Governed vocabulary (descriptive) | `features`, each term with a written definition and aliases | an error; `ifw fix` moves it to `tags` |
| Open | `tags`, `built_with.toolchain`, `built_with.dependencies`, `links` keys beyond the known ones | allowed. Lowercase kebab-case; validators suggest canonical spellings. `tags` are descriptive only, and the source for new `features`. |

Spec-defined lists change only with spec versions, and `features` through the Schema Working Group (governance, in the README).

Each consumer decides whether `tags` and `features` flow through to what it shows or indexes; nothing in core obliges a site to display them. Core sets no limit on how many `tags` an entry has. A site protects itself from tag floods by narrowing that in its own extension schema (for example, at most 20 tags), which applies only to that site's ingestion.

### 2.4 Derived facts (never hand-written)

Some core facts come from the repo and its forge rather than from the author: `repo` (the repo hosting this `info.yaml`; not the same as the authored `source`, which says where the code lives when that is elsewhere), the release list with tags and dates, release asset and repo file `sha256`, fork parent, last commit and last release dates, `archived` (the repo's archived flag), and `updated_at` / `revision` (RFC §5.6). They are facts, so they are core, but nobody types them.

Where possible they are also written into the entry, in a lock file kept by tools (§4.3). The test is whether a fact **stays true once it is true**:

| Fact | In `info-lock.yaml`? | Why |
|---|---|---|
| release list: version, tag, date | yes | fixed once released; `versions` keys and `recommended_version` match against it |
| `sha256` of release assets and repo `file` artifacts | yes | fixed once released; the author pins it, so a swapped asset no longer matches |
| `repo` | yes | stable; needed when the file is mirrored |
| dependency versions and commits, from manifests and submodules | yes, per release | fixed for what shipped |
| dependency licenses | no, not in v1 | fetching every dependency's repo is out of scope; authors write `license` on the dependency |
| fork parent | no: `ifw sync` writes it to `based_on` in `info.yaml` | `based_on` already holds it |
| last commit date, `updated_at` / `revision` | no | writing it makes a commit, so it is stale the moment it lands |
| `archived` | no | an archived repo is read-only, so the file could never say so |
| availability (`needs_build`, `nothing_installable`, below) | no | computed from the entry itself; storing it could only drift |

The forge stays canonical, and the lock file is a cache of it that the author signs off on. A consumer that can read the forge uses the forge and checks it against the lock (validation, in the README). A consumer that can't (a plain website, an unsupported forge, offline) uses the lock.

Core is forge-neutral: the file can live on any forge or website that serves it at a raw URL. Derived facts are **best effort per forge**, because each depends on that forge's API. Off a recognised forge (§4.4) there are none in v1: no release list and no lock, so artifacts use `file`, or `url` with `sha256`. On a recognised forge whose API a consumer doesn't support, `release_asset` resolves only from the lock.

**Availability, derived from `source_status` and whether there is anything to install**, per host where artifacts name one. Something to install is any of:

- a release asset: one a `release_asset` pattern matches, or, in an entry with no `release_asset` artifacts, any asset uploaded to a release. Source archives the forge generates for every release never count;
- a repo `file` or `parts` artifact;
- an artifact with method `download`, `installer`, `purchase` or `patch-your-own`.

| `source_status` | Something to install | Derived |
|---|---|---|
| `open` | yes | installable |
| `open` | no | `needs_build`: source-only, you build it yourself |
| not `open` | yes | installable (possibly by purchase or by patching the stock OS) |
| not `open` | no | `nothing_installable`: announced, nothing to install yet |

Neither is authored. Whether open code is ready to use is a judgment, so it belongs in a site extension (for example a `maturity` field in `x-<site>`).

### 2.5 Resolution

An entry's values can come from several places. Consumers combine them in this order, and later wins:

1. `.ifw.yaml` defaults: the repo root's, then each deeper one down to the entry's directory (§4.2);
2. the entry's `info.yaml`;
3. the `versions` key matching the version being resolved (§2.2). Unless a consumer asks for a specific version, that is `recommended_version`, which defaults to the newest release; with no releases, this step is skipped;
4. for each artifact, its `install`, then each part's: entry < artifact < part.

Steps 1 to 3 use one **overlay rule**: a top-level key replaces the inherited value whole, lists and maps included, and `key: null` removes an inherited value. The exceptions are `install` and `built_with`, which overlay one level deeper, per key: an entry that sets `built_with.dependencies` keeps the inherited `built_with.languages`, and `install.writes` keeps the inherited `install.mechanism`.

Step 4 applies the same per-key rule one level down. So a version-level `install` only reaches keys its artifacts don't set themselves; to change one version's install facts, replace its `artifacts`.

- **No variables or substitution in v1** (`${name}`, a `vars:` block). Shared values across entries are `.ifw.yaml` defaults (§4.2). Substitution can be added later as a minor version if defaults prove not enough.
- **File basics:** UTF-8, read as YAML 1.2. Keys are lowercase `snake_case` and case-sensitive (`Name` is an unknown key, not `name`). A duplicate key is a syntax error. Versions are strings: quote them (`"1.3"`), because YAML reads an unquoted `1.3` as a number.
- **YAML anchors and aliases are allowed** (`&dfu` … `*dfu`) to reuse a value within one file; the parser expands them, so consumers only see plain data. **Merge keys (`<<:`) are not:** they are YAML 1.1 only, and parsers disagree on them. Files are read as YAML 1.2, where `<<` is an ordinary, unknown key.

### 2.6 Releases, versions and patterns

**Release.** A forge release object (GitHub, GitLab or Forgejo/Gitea Releases): its tag, publish date and uploaded assets. Draft releases never count. A repo with no forge releases at all uses its tags instead, each dated by the tagged commit's date, with no assets.

**A release's version** is the part of its tag that `release_tags`' `*` matches, or, without `release_tags`, the whole tag with one leading `v` or `V` removed.

**Comparing versions** (loose semver), for `versions` range keys, `requires_stock` and ordering:

- A version **parses** when it is a leading `v` or `V` (optional), then dot-separated numbers, then an optional `-prerelease` and an optional `+build`, as in SemVer: `1.2`, `v1.3.0`, `2.0.0-beta.1`, `1.4.2.7`. Missing numbers count as 0, so `1.2` equals `1.2.0`.
- Numbers compare left to right. A prerelease sorts before the same version without one, and prereleases compare by SemVer's rules. `+build` is ignored.
- A version that doesn't parse (`1.0 build 3539`) is still a valid version. It can be an exact `versions` key or `recommended_version`, but no range matches it (a warning).
- **Ranges** are one or more comparators separated by spaces, all of which must hold: `<`, `<=`, `>`, `>=`, `=`. A bare version means `=`. No `^`, `~` or `||` in v1.

**Patterns** (`release_asset`, `release_tags`, `.ifw.yaml` `entries`) are minimal globs, matched against the whole name, case-sensitive:

- `*`: any run of characters except `/`. `?`: exactly one character. `**`: any number of whole path segments, in `entries` only.
- No braces, character classes or negation.
- `release_tags` has exactly one `*`, which is the version.
- A `release_asset` pattern that matches more than one asset in a release is an error for that artifact in that release: it is dropped and reported.

## 3. Site extensions

Everything that fails the core test (§1.1) but a site still wants lives on the site's side. Core does not define these fields; it only reserves the `x-<site>` namespace (§3.1). See [x-altstrument-v1.md](x-altstrument-v1.md) for a complete example.

`x-<site>` blocks live in `info.yaml` only; v1 has no separate extension file. In a monorepo, a `.ifw.yaml` may carry `x-<site>` blocks in its `defaults`, and they overlay whole like any other top-level key (§2.5).

### 3.1 Public and unsupported extensions

A namespace is **unsupported** by default. Its owner can change it at any time, and other consumers may read it at their own risk.

An owner can make a namespace **public** by giving the block a `schema` URL:

```yaml
x-examplesite:
  schema: https://example.org/schema/x-examplesite/v1.json   # public: versioned, others may depend on it
  maturity: stable
```

- A public extension is versioned like core: additions are minor, breaking changes are major, and the major version is in the URL. Validators check the block against its schema.
- No registry is needed, because the file says which kind each block is.
- An extension schema may **narrow** core fields for its own site (a tag limit, say), never widen them. The narrowing applies only to that site's ingestion.
- **Promotion** of extension fields into core is out of scope for v1. A second party that wants to rely on a field in someone else's namespace reads the public extension; a promotion process can be defined in a later version.
- An extension block **may not repeat a core field** to give it a different value for one site; validators warn. Narrowing happens in the extension's schema, not by restating values. A site that shows a different value keeps it on its own side, as a curator overlay (§3.3).

### 3.2 What an author may write in `x-<site>`

Author statements that are opinion, self-assessment or presentation, plus features only that site offers. Typical examples: a maturity label (`experimental | beta | stable`), which video to feature, a preferred URL slug. Each site validates its own block; other sites ignore it.

### 3.3 What a site adds on its own side (not in the author's file)

Labels a site derives from core facts by its own thresholds or rules, and editorial data its curators keep. An author can't set these, because opinions about a project from the project itself would undermine them.

| Kind of label | Typically built from |
|---|---|
| activity status (active, dormant, …) | derived dates + `archived` + `deprecated` + `nothing_installable` (§2.4) |
| risk level | `install.writes` / `preserves` / `mechanism` / `requires_hardware`, plus the device's recovery paths (hardware graph) |
| audience ("newcomer-friendly") | derived `needs_build` (§2.4), `runtime`, `artifacts[].method` |
| quality, concerns, exclusions, pinning | the site's own metrics and curators (RFC §5.9) |
| primary host | the first listed host by convention; the site may override it |
| overrides of author fields | a curator overlay, which should be shown as edited by the site |

### 3.4 Ingestion and review

How a site ingests `info.yaml` changes (review before publishing, auto-accept, or a mix) is site policy. The only shared rules are the consumer error rules (validation, in the README), which every site applies the same way.

## 4. Files and identity

### 4.1 `info.yaml` and finding entries

- **An entry is a directory holding `info.yaml`.** One file, one entry. Its lock file, when there is one, is `info-lock.yaml` beside it (§4.3). The filename is `info.yaml` or `info.yml`, and both are read the same way; in this spec, `info.yaml` means either. A directory holding both is an error, and neither is used. Likewise `.ifw.yaml` may be `.ifw.yml`. The lock is always `info-lock.yaml`, because tools write it. A file is an entry only when its `schema:` is a URL of this spec (`https://<tbd>/info/v<major>.json`). Any other `info.yaml` is someone else's and is skipped without a warning. A consumer skips major versions it doesn't support.
- **Localisation has no rule in v1.** Prose may be in any language, with none declared. Filenames of the form `info.<lang>.yaml` or `info.<lang>.yml` (e.g. `info.fr.yaml`) are reserved for a later localisation rule, and are not entries in v1.
- **Consumers find entries by walking the repo tree** (one call on most forges) and taking every `info.yaml` that counts. No index file is needed. The walk skips dot-directories and git submodules.
- **A repo may have an optional `.ifw.yaml`** at its root (§4.2), which narrows the walk and holds defaults shared by its entries.

### 4.2 `.ifw.yaml`: shared defaults

A `.ifw.yaml` at the repo root narrows the walk and holds defaults shared by every entry. It is not an entry itself.

```yaml
# .ifw.yaml at the repo root
schema: https://<tbd>/ifw/v1.json     # REQUIRED
entries: ["releases/*"]               # OPTIONAL. Directories (globs) to look in instead of the whole tree.
                                      # Also lets a single-entry repo keep its metadata elsewhere: entries: [meta]
defaults:                             # OPTIONAL. Values every entry below inherits.
  kind: firmware
  authors: [{ name: Music Thing Modular, url: https://musicthing.co.uk }]
  hosts: [music-thing-workshop-computer]
  firmware_type: app
  install: { mechanism: [uf2], writes: [app-region] }
```

A `.ifw.yaml` in a subdirectory may hold `defaults` (not `entries`) for the entries below it. How defaults combine with each entry is in §2.5.

- Defaults may not set `schema`, `id`, `name`, `versions` or `release_tags`, which belong to one entry. (Shared `release_tags` would make every entry claim the same tags.)
- Paths in defaults (`file`, `media[].file`, `links`) are relative to the entry's directory, not to the `.ifw.yaml`.
- Inherited values count toward required fields: an entry whose `license` comes from defaults is valid.
- A root `info.yaml` is an ordinary entry. It passes nothing to the entries below; only `.ifw.yaml` does.
- `ifw` shows the resolved entry (`ifw check --resolved`), so authors see what consumers will see.

**Ids.** The fallback id's `dir` (§4.4) is the directory that actually holds `info.yaml`, wherever `entries` points. Adding or changing a `.ifw.yaml` never changes an id.

### 4.3 Lock file: `info-lock.yaml`

`info-lock.yaml` sits next to each `info.yaml` and holds the derived facts that stay true (§2.4). Tools write it and authors don't edit it, the way `package-lock.json` sits next to `package.json`, so `info.yaml` stays entirely hand-written.

```yaml
# info-lock.yaml. Written by `ifw sync`; do not edit.
schema: https://<tbd>/info-lock/v1.json   # REQUIRED
synced: 2026-12-09                    # when it was last checked against the forge
repo: https://github.com/janedoe/example   # the repo hosting this file (§2.4); not the authored `source`
releases:                             # newest first. The first is the newest release: the default `recommended_version`.
  - version: "1.3.0"
    tag: v1.3.0
    date: 2026-11-02
    assets:                           # every asset some `release_asset` pattern matched, in that release
      example-1.3.0.bin: { sha256: 9f86d081… }   # same form as an artifact's `sha256`
    dependencies:                     # `built_with.dependencies` as pinned at that tag. `from`: where the pin was read.
      libdaisy: { version: v7.0.1, commit: 3f2a9c1, from: .gitmodules }
  - version: "1.2.1"
    tag: v1.2.1
    date: 2026-06-14
    assets:
      example-1.2.1.bin: { sha256: 2c26b46b… }
    dependencies:
      libdaisy: { version: v6.2.0, commit: 81bd04e, from: .gitmodules }
files:                                # repo `file` artifacts (and parts) at the last sync
  build/example-1.3.0.bin: { sha256: e3b0c442… }
dependencies:                         # pins at the last sync, for entries without releases (as `files` is to `assets`)
  libdaisy: { version: v7.0.1, commit: 3f2a9c1, from: .gitmodules }
```

Only pins a manifest or submodule states are recorded (`.gitmodules`, `platformio.ini`, `Cargo.lock`, `package.json`…). A dependency with an authored `version` is not repeated here, and licenses are never derived in v1.

- **Optional.** With no lock file, consumers compute everything from the forge, as before. Opting out of automatic sync means not running it; the schema has no flag for it.
- **One commit behind, by design.** A release's own row can only be added after its tag exists, so the lock lags the forge by one sync.
- **Kept in sync by the Action** (proposed): on each published release, and on pushes that change an artifact `file`, it runs `ifw sync` and commits the lock to the default branch, or opens a PR when the branch is protected. Authors can turn it off in the Action's settings.
- **Not authored facts.** Nothing in `info.yaml` refers to the lock; a field that exists in both (only `based_on`, via sync) is written to `info.yaml`.

**Monorepos** follow the same rules, one entry at a time (§4.1):

- **One lock per entry,** beside its `info.yaml`; never one at the root. It moves with the folder, like the fallback id, and syncing one entry never conflicts with another. `ifw sync` at the repo root updates every entry's lock in one commit.
- `repo` is the entry's folder URL on the default branch.
- **Releases are claimed by `release_tags`** (§2.2). In a repo with more than one entry, an entry gets only the releases whose tag matches its pattern, and `release_asset` matches only their assets. With one entry, every release is its own.
- **Defaults are authored, so they are never in a lock.** `.ifw.yaml` has no lock of its own.

### 4.4 Identity

Entry ids are opaque, permanent and prefixed `ent_` (RFC §5.1). `ent_` covers firmware and tools alike, so correcting `kind` never changes an id.

**Optional in the file, the same everywhere.** When `id` is absent, every consumer computes the same **fallback id** from stable facts, with no coordination:

| Part | Value | Example |
|---|---|---|
| forge | the forge's lowercase hostname, no scheme or `www` | `github.com`, `codeberg.org`, `gitlab.com`, `git.example.org` |
| repo id | the forge's permanent numeric repository id, in decimal (GitHub `GET /repos/{owner}/{repo}` → `id`; GitLab project `id`; Forgejo/Gitea `/api/v1/repos/{owner}/{repo}` → `id`). It survives renames and transfers. | `1417378941` |
| dir | the directory holding `info.yaml`, relative to the repo root: forward slashes, no leading or trailing slash, case kept, Unicode NFC, `.` for the root. The directory, not the file, so renaming `info.yml` ↔ `info.yaml` changes nothing. The branch is not part of it. | `.`, `releases/03_Turing_Machine` |

```
key = "<forge>:<repo-id>:<dir>"                 github.com:1417378941:.
id  = "ent_" + base32(first 16 bytes of SHA-256(UTF-8 key))
                                               ent_5VRP0NJCM9QH9P6XS69T92HEC4
```

`base32` reads the 16 bytes as one bit stream, most significant bit of the first byte first, appends two zero bits to make 130, and writes each group of 5 bits as one character of the Crockford alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, in uppercase. The result is always 26 characters. This is not ULID's encoding, which pads on the left instead, so a computed id need not parse as a ULID. Consumers compare ids exactly as written.

- **Pinning:** `ifw init` and `ifw fix` write the computed id into the file, so a project has one id whether or not it was written down. A pinned id then survives the things that would change the computed one: moving to another forge, moving the folder in a monorepo, or re-creating the repo.
- **Recognised forges** in v1: GitHub (github.com), GitLab (gitlab.com and self-hosted instances) and Forgejo/Gitea (codeberg.org and any other instance): the three APIs in the table above. A self-hosted host counts when its API answers as one of them. Anything else is not a recognised forge.
- **Minted ULIDs:** used only when there is no forge repo id: before the repo exists at `init`, or for files on a plain website or an unsupported forge. For files not on a recognised forge, `id` is **required** (a validation error), because the only other key would be the URL.
- **Changed ids:** when a known repo appears with a different `id`, consumers record the old id as an alias.
- **Forks:** a fork carrying a copied `id` is detected (a different repo id from the first one seen). `ifw check` in the fork warns, offers to replace it with the fork's own computed id, and suggests `based_on`.

### 4.5 Discovery

The GitHub topic `instrument-firmware` (for now). Crawlers search for it, and site request forms can also accept a repo URL. The topic marks the repo; the entries in it are found by walking its tree (§4.1).

In v1 the schema repo's crawler searches GitHub only. Projects on other forges (Codeberg, GitLab, SourceHut, a plain website) are added by URL through a site's request form. Later additions: topic crawling on Codeberg/Forgejo and GitLab, and a well-known URL (`/.well-known/instrument-firmware.yaml`) for sites with no forge.

## Appendix A. Term definitions (draft)

Definitions for the spec-defined lists (§2.3). A value is correct when its definition is true of the entry. `features` terms are defined in the governed vocabulary, not here.

**`kind`**
- `firmware`: runs on the device or board.
- `tool`: supports a device without being its firmware: it edits, installs, builds or emulates (`tool_role`). A tool that also runs as firmware on a board lists that board in `hosts`.

**`firmware_type`** (kind: firmware)
- `full-replacement`: replaces the device's stock firmware entirely; the stock firmware no longer runs.
- `framework`: a base other firmware is built on (a hardware layer or runtime), which does little or nothing installed on its own.
- `engine`: a sound or processing engine meant to run inside another firmware, such as a host firmware's engine slot, rather than on its own.
- `app`: one program for a platform that runs one interchangeable program at a time (a Workshop Computer card, say), replacing the previous program but not the platform's own bootloader.
- `content-pack`: data, not code: samples, wavetables, presets or layouts that an existing firmware loads.
- `user-plugin`: code the stock firmware loads through its own plugin interface (logue SDK units, say); the stock firmware keeps running.
- `reference-template`: a starting project to copy and change, not meant to be used as is.

**`tool_role`** (kind: tool)
- `editor`: changes a device's or firmware's settings, patches or parameters.
- `librarian`: stores, organises and transfers patches, presets or samples.
- `flasher`: writes firmware onto a device.
- `patcher`: modifies a stock firmware image to produce a new one.
- `sdk`: libraries, headers or a toolchain for building firmware for a device.
- `emulator`: runs a device's firmware somewhere other than the device.
- `companion`: runs alongside the device while it plays, extending what it does (a host app it talks to, say).
- `converter`: converts files between formats a device or firmware uses.
- `utility`: supports a device in some other way.

**`runtime`**
- `browser`: runs in a web browser.
- `desktop`: an installed graphical app on macOS, Windows or Linux.
- `mobile`: an app on iOS or Android.
- `cli`: runs from a command line.
- `on-device`: runs on the instrument or its board.
- `daw-plugin`: runs as a plugin inside a host (VST, AU, CLAP, LV2…).

**`install.mechanism`**
- `usb-dfu`: the USB Device Firmware Upgrade protocol (e.g. `dfu-util`).
- `uf2`: copying a `.uf2` file to a bootloader that shows up as a USB drive.
- `sd-card`: placing files on removable storage that the device reads.
- `midi-sysex`: MIDI System Exclusive messages.
- `web-installer`: a web page that writes to the device (Web Serial, WebUSB, Web MIDI).
- `vendor-updater`: the manufacturer's own update app or procedure.
- `swd-jtag`: a debug probe on the SWD or JTAG pins.
- `other`: anything else; say what in the artifact's `notes`.

**`install.writes` and `install.preserves`** (regions)
- `app-region`: the application area of the microcontroller's internal flash, leaving the bootloader alone.
- `bootloader`: the bootloader region.
- `full-flash`: all of the internal flash, bootloader included.
- `external-storage-only`: only storage outside the microcontroller's internal flash (an SD card or external flash chip); internal flash is untouched.
- `user-data`: presets, patches, samples or settings the user made.
- `calibration`: factory or user calibration data.
- `unknown` (`writes` only): the author doesn't know or hasn't documented which regions are written.

**`artifacts[].method`**
- `download`: the bytes, fetched and installed by the user or an installer.
- `installer`: installed by another tool or page (`installed_by`, or an installer `url`); this entry doesn't hold the bytes.
- `purchase`: bought from a page (`url`).
- `patch-your-own`: the user applies a patch to their own copy of the stock firmware, usually with a patcher tool (`installed_by`).
