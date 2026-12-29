# `info.yaml` v1: draft spec

Status: **draft for discussion**. `ifw` (in [packages/ifw](packages/ifw/)) implements it, but field names and shapes may still change.
Context: RFC 0001 §5.7 (repo-native metadata), next step #5 (Phil and Dune).
Scope: this file defines the schema. Validation rules and consumer behaviour are in [docs/validation.md](docs/validation.md), tooling in [packages/ifw](packages/ifw/), and governance in [GOVERNANCE.md](GOVERNANCE.md).

## 1. Terms and the core test

An `info.yaml` describes one firmware or tool project, in the project's own repo, so sites stop scraping READMEs. It has two layers. **Core** is the facts the author writes that anyone reading the repo would agree on, shared by every site. Facts that git or the forge already hold are not core: consumers derive them (§2.4). **Extensions** are where each site adds what isn't fact: the author's preferences and self-assessments for that site, and site-only features. Opinions about a project (status, risk, quality) are never written by the author; each site derives its own from core and derived facts.

**Terms**

- **Entry:** one project, described by one `info.yaml` in its own directory.
- **Author:** whoever maintains the entry's repo and writes its `info.yaml`.
- **Consumer:** anything that reads `info.yaml`: a catalog site, an installer, a crawler, a tool.
- **Core fields:** the top-level keys this spec defines (§2). Facts only (§1.1).
- **Extension fields:** keys inside an `x-<site>:` block, defined by that site (§3).
- **Forge:** the service hosting the repo (GitHub, Codeberg, GitLab…). Not to be confused with a host.
- **Host:** a device, family or platform an entry runs on (`hosts`). They are records in the shared hardware lists (§5), published by the schema repo and named by slug, alias or id; `ifw check` resolves `hosts`, `works_with` devices, `artifacts[].host`, `requires_stock` keys and `install.requires_hardware` against them. A hardware revision (a variant) is a device of its own.
- **Locator:** the field that says where an artifact's bytes are: `file`, `release_asset`, `url` or `parts`. With method `purchase` or `installer`, a `url` is a page to buy or install from, not the bytes, and it takes no `sha256`.
- **Derived fact:** a fact that comes from git or the forge, not from the author. Not core: consumers read it there, and nothing in the repo records it (§2.4).
- **Release list:** an entry's releases, newest first: the forge's releases or the repo's tags, and, where those have none, the versions the author lists in `releases` (§4.3).
- **Repo:** the repo (or monorepo folder) hosting the `info.yaml`, the derived `repo`. Not to be confused with `source`, where the code lives when it isn't there.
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

**Author attestations.** A few fields record what the author states rather than something a reader could check: `hosts[].tested`, `deprecated`, `project_status`, `version_status` and `listing`. They pass as facts about the statement ("the author says it is in maintenance mode" is true whoever reads the file). Consumers present them as the author's word, never as their own judgment, and derive their own labels (activity, maturity) separately.

Prose (`summary`, `description`) and free `tags` can't be checked mechanically. The core rule for them is **descriptive only**: what it does, not how good it is. Validators can flag obvious superlatives, but that is guidance, not enforcement.

When a useful field fails the test, the fix is usually to **put the underlying facts in core and let each site derive its own label**. Examples: `audience` becomes artifacts + `source_status` + `runtime`; `brick_risk` becomes `writes` + `preserves` + `mechanism`, plus the device's recovery from the hardware graph; `status` becomes release and commit dates, derived from the forge (§2.4).

## 2. Core fields

### 2.1 Minimal file

A minimal `info.yaml` has only the required core fields, plus the recommended `id`:

```yaml
# yaml-language-server: $schema=https://schema.ifw-wg.org/info/v1.json
schema: https://schema.ifw-wg.org/info/v1.json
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

Required: `schema`, `name`, `kind`, `summary`, `authors`, `license`, and `hosts` for firmware. A tool needs `hosts` (if it runs as firmware on a device) or `works_with` (the devices it is for), or both. An entry that says `listing: none` needs only `schema` (§4.6).

This example and the next (§2.2) define core: every top-level key they show is a core field. Anything else belongs in an `x-<site>` block (§3) or on a site's own side (§3.3).

### 2.2 All core fields

```yaml
# yaml-language-server: $schema=https://schema.ifw-wg.org/info/v1.json

# ---- identity ----
schema: https://schema.ifw-wg.org/info/v1.json   # REQUIRED. Marks the file as ours; the major version is in the URL.
id: ent_5VRP0NJCM9QH9P6XS69T92HEC4   # RECOMMENDED; REQUIRED off a recognised forge (§4.4). Pinned by `ifw init`/`fix`. Never edit.
draft: false                          # OPTIONAL. true: not ready to be listed anywhere.
listing: none                         # OPTIONAL. none: the author asks every consumer not to list it (§4.6). The only value.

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
      version: "1.0.0"                # OPTIONAL. Only when no manifest or submodule pins it; pins are derived (§4.3).
      license: MIT                    # OPTIONAL. SPDX. Authored only; not derived in v1.
      source: https://github.com/electro-smith/DaisySP   # OPTIONAL. Helps consumers find its pin.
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
hosts:                                # REQUIRED for firmware. Devices, families or platforms from the shared hardware
                                      # lists (§5), by slug, alias or id. `ifw hardware <name>` searches them.
                                      # For a tool: only boards it runs on itself as firmware (e.g. m5stack-cardputer).
  - device: korg-nts-1-mk2            # a hardware revision is a device of its own (a variant), named directly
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
based_on: ent_01J…                    # OPTIONAL. The `ent_` id of the entry it derives from. Default: the forge's fork parent (§2.4).
                                      # Entries are always referred to by `ent_` id; `ifw fix` replaces a repo URL with that entry's id.
same_as: [https://patchstorage.com/example-firmware/]   # OPTIONAL. This project's pages on other sites.

# ---- getting it onto the device ----
# OPTIONAL. Install facts behind risk (RFC §5.4); each site derives its own level.
# Defaults for every artifact; an artifact's or part's `install` overrides them per key.
# Device facts (mechanisms offered, bootloader access, recovery) belong on the device's
# record in the hardware lists (§5), not here. What the firmware writes at runtime
# (self-update…) is a `features` term.
install:
  mechanism: [usb-dfu]                # OPTIONAL. The path used: usb-dfu | uf2 | sd-card | midi-sysex | web-installer | vendor-updater | swd-jtag | other
  writes: [app-region]                # OPTIONAL. Every region overwritten: app-region | bootloader | full-flash | external-storage-only | user-data | calibration | unknown
  preserves: [user-data]              # OPTIONAL. Documented to stay intact: user-data | calibration. In neither list: unknown.
  requires_hardware: [st-link]        # OPTIONAL. Devices (§5) needed beyond the device's own port, such as a programmer.

# OPTIONAL. The ways to get it, one item each. With none, availability is derived (§2.4).
artifacts:
  - name: Prebuilt                    # OPTIONAL. A label.
    method: download                  # OPTIONAL. download (default) | installer | purchase | patch-your-own
    release_asset: "example-*.bin"    # Locator, one of: file | release_asset | url | parts (below).
                                      # release_asset: the asset matching the pattern in the release being resolved
                                      # (§2.5: `recommended_version` by default). Its hash is derived (§2.4).
                                      # Patterns: §2.6. More than one match in a release is an error for this artifact,
                                      # and so is a hand-written version, which has no forge release (§4.3).
    format: bin                       # OPTIONAL. uf2 | bin | hex | syx | dfu | zip | elf | other
    host: korg-nts-1-mk2              # OPTIONAL. Only for this device or variant, or a list of them: [a, b]. Omitted: every host.
    requires_stock: ">=1.2"           # OPTIONAL. Stock OS needed: one range, or per host { korg-nts-1-mk2: ">=1.2" }.
    installed_by: ent_7K2M…           # OPTIONAL. The tool entry that installs it, by `ent_` id. Stands in for a locator.
    notes: Back up your presets first.   # OPTIONAL. Short Markdown; long steps go in links.manual.
    install: { mechanism: [web-installer] }   # OPTIONAL. Overrides `install` above, per key.
  - file: build/example-1.3.0.bin     # in this repo; its hash is derived (§2.4)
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
recommended_version: "1.3.0"          # OPTIONAL. Default: the newest release that isn't a pre-release (§4.3).
release_tags: "turing-machine-v*"     # OPTIONAL. Monorepos: the tags that are this entry's releases; `*` is the version (§2.6).
                                      # Default: every tag if the repo has one entry, none otherwise (§4.3).
releases:                             # OPTIONAL. Hand-written versions, newest first, for an entry the forge has no
                                      # releases or tags for (a monorepo folder, or no forge). Versions only: files
                                      # stay on artifacts, and per-version details in `versions`. The forge wins
                                      # for any version it has; older ones are history, newer ones pending (§4.3).
  - version: "1.0.0"                  # REQUIRED. Here: a version from before the forge's releases.
    date: "2023-05-01"                # OPTIONAL. YYYY-MM-DD.
deprecated: false                     # OPTIONAL. The author declares end of life.
superseded_by: ent_01J…               # OPTIONAL, only with deprecated: true (otherwise a warning, and it is ignored). An `ent_` id: another entry; otherwise a version of this one.

# OPTIONAL. Per-version overrides of any field above except `schema`, `id`, `name`, `kind`,
# `listing`, and the fields that choose versions: `recommended_version`, `release_tags` and `releases`.
# The release list itself is derived, or hand-written in `releases` (§2.4). Keys: an exact version or a range (§2.6: "<1.2",
# ">=1.0 <2.0"); the exact key wins, and overlapping ranges are an error. Applied after
# `.ifw.yaml` defaults, with the same overlay rule (§2.5): lists replace, never append.
# To change one version's install facts, replace its `artifacts`.
versions:
  "<1.2":
    deprecated: true                  # the usual case: an old line is end of life
    superseded_by: "1.3.0"
    version_status: "Maintenance mode"   # OPTIONAL. Author attestation only, like project_status, for these versions (alpha, beta…).
    artifacts:                        # 1.0.0 is only in `releases`, so it has no release asset (§4.3)
      - url: https://example.com/example-1.0.0.bin
        sha256: e3b0c442…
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

Spec-defined lists change only with spec versions, and `features` through the Schema Working Group ([GOVERNANCE.md](GOVERNANCE.md)).

Each consumer decides whether `tags` and `features` flow through to what it shows or indexes; nothing in core obliges a site to display them. Core sets no limit on how many `tags` an entry has. A site protects itself from tag floods by narrowing that in its own extension schema (for example, at most 20 tags), which applies only to that site's ingestion.

### 2.4 Derived facts (not core)

Some facts come from the repo and its forge rather than from the author: `repo` (the repo hosting this `info.yaml`; not the same as the authored `source`, which says where the code lives when that is elsewhere), the release list with tags and dates (where the forge has one, below), release asset and repo file `sha256`, fork parent, last commit and last release dates, `archived` (the repo's archived flag), and `updated_at` / `revision` (RFC §5.6). They are facts, but they are not core: nobody writes them.

**If it lives in git or on a recognised forge (§4.4), it doesn't belong in core.** Derived facts are not copied into `info.yaml` or into any file beside it, and no tool commits them. Consumers read them from git and the forge, so they can't fall out of step with their source.

**The release list is the one exception, for versions git and the forge don't hold.** It comes from the forge where the forge has releases or tags for the entry. Where it doesn't (a monorepo folder with no releases or tags of its own, or a project with no forge), the author may write it, as versions and optional dates in `releases`. Where both have a version, the forge wins (§4.3). A hand-written list holds only what git and the forge can't say; it is never a copy of theirs.

Each consumer decides which it uses and how it stores them. Where an authored field depends on one (`release_asset`, `versions` keys, `recommended_version`, `based_on`, availability), every consumer derives it by the same rules (§4.3), so the file means the same thing on every site.

| Fact | Derived from |
|---|---|
| release list: version, tag, date | the forge's releases, or git tags when there are none (§2.6), combined with the author's `releases` (§4.3). `versions` keys and `recommended_version` match against it. |
| `sha256` of release assets | the asset's bytes, downloaded from the forge and hashed by the consumer. The first hash seen for a release is kept (below). |
| `sha256` of repo `file` artifacts | the file in git |
| `repo` | where the consumer found the `info.yaml` |
| dependency versions and commits | manifests and submodules in git, at each release's tag and at the default branch |
| dependency licenses | nothing in v1: fetching every dependency's repo is out of scope. Authors write `license` on the dependency. |
| fork parent | the forge's fork relation. It is the entry's `based_on` unless the file sets one. |
| last commit date, `updated_at` / `revision` | git |
| `archived` | the forge's archived flag |
| availability (`needs_build`, `nothing_installable`, below) | the resolved entry and its derived release assets |

**Asset integrity.** Nothing in the repo pins a release asset's hash. A consumer records each asset's `sha256` the first time it sees that asset in a release, and never offers a later copy that differs. It reports the change as possible tampering ([Consumer behaviour](docs/validation.md#consumer-behaviour-on-errors)). Hashes of repo files and `url` downloads don't need this: git's commit pins a repo file, and the author writes a `url` download's `sha256`.

**No forge, no derived facts.** Core is forge-neutral: the file can live on any forge or website that serves it at a raw URL. Derived facts depend on a forge's API, so off a recognised forge there are none in v1. The release list is whatever the author writes in `releases`, and artifacts use `file`, or `url` with `sha256`. A consumer that can't reach a recognised forge (offline, or a forge API it doesn't read) has no derived facts for the entry until it can. It does not guess them.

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
3. the `versions` key matching the version being resolved (§2.2). Unless a consumer asks for a specific version, that is `recommended_version`, which defaults to the newest release that isn't a pre-release (§4.3); with no releases, this step is skipped;
4. for each artifact, its `install`, then each part's: entry < artifact < part.

Steps 1 to 3 use one **overlay rule**: a top-level key replaces the inherited value whole, lists and maps included, and `key: null` removes an inherited value. The exceptions are `install` and `built_with`, which overlay one level deeper, per key: an entry that sets `built_with.dependencies` keeps the inherited `built_with.languages`, and `install.writes` keeps the inherited `install.mechanism`.

Step 4 applies the same per-key rule one level down. So a version-level `install` only reaches keys its artifacts don't set themselves; to change one version's install facts, replace its `artifacts`.

- **No variables or substitution in v1** (`${name}`, a `vars:` block). Shared values across entries are `.ifw.yaml` defaults (§4.2). Substitution can be added later as a minor version if defaults prove not enough.
- **File basics:** UTF-8, read as YAML 1.2. Keys are lowercase `snake_case` and case-sensitive (`Name` is an unknown key, not `name`). A duplicate key is a syntax error. Versions are strings: quote them (`"1.3"`), because YAML reads an unquoted `1.3` as a number.
- **YAML anchors and aliases are allowed** (`&dfu` … `*dfu`) to reuse a value within one file; the parser expands them, so consumers only see plain data. **Merge keys (`<<:`) are not:** they are YAML 1.1 only, and parsers disagree on them. Files are read as YAML 1.2, where `<<` is an ordinary, unknown key.

### 2.6 Releases, versions and patterns

**Release.** A forge release object (GitHub, GitLab or Forgejo/Gitea Releases): its tag, publish date and uploaded assets. Draft releases never count. A repo with no forge releases at all uses its tags instead, each dated by the tagged commit's date, with no assets. An entry with neither may list hand-written versions in `releases` (§4.3): a version and an optional date, with no tag and no assets.

**Pre-release.** A release flagged as one on the forge (the `prerelease` flag of GitHub and Forgejo/Gitea releases; GitLab has none), or any release whose version has a `-prerelease` part (below), such as `2.0.0-beta.1`. Pre-releases are in the release list, and `versions` keys and `recommended_version` match them, but the default `recommended_version` passes over them (§4.3). `releases` has no pre-release flag: write the version with a `-prerelease` part.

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

Everything that fails the core test (§1.1) but a site still wants lives on the site's side. Core does not define these fields; it only reserves the `x-<site>` namespace (§3.1).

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

Labels a site derives from core and derived facts by its own thresholds or rules, and editorial data its curators keep. An author can't set these, because opinions about a project from the project itself would undermine them.

| Kind of label | Typically built from |
|---|---|
| activity status (active, dormant, …) | derived dates + `archived` + `deprecated` + `nothing_installable` (§2.4) |
| risk level | `install.writes` / `preserves` / `mechanism` / `requires_hardware`, plus the device's recovery paths (hardware graph) |
| audience ("newcomer-friendly") | derived `needs_build` (§2.4), `runtime`, `artifacts[].method` |
| quality, exclusions, pinning | the site's own metrics and curators (RFC §5.9). An author's `listing: none` is not one of these: every consumer honours it (§4.6) |
| concerns (legal, trademark, redistribution) | the consumer's own judgment. Consumer data: ifw-core doesn't define, host or exchange them (RFC §5.9) |
| primary host | the first listed host by convention; the site may override it |
| overrides of author fields | a curator overlay, which should be shown as edited by the site |

### 3.4 Ingestion and review

How a site ingests `info.yaml` changes (review before publishing, auto-accept, or a mix) is site policy. The only shared rules are the consumer error rules ([docs/validation.md](docs/validation.md)), which every site applies the same way.

## 4. Files and identity

### 4.1 `info.yaml` and finding entries

- **An entry is a directory holding `info.yaml`.** One file, one entry. The filename is `info.yaml` or `info.yml`, and both are read the same way; in this spec, `info.yaml` means either. A directory holding both is an error, and neither is used. Likewise `.ifw.yaml` may be `.ifw.yml`. A file is an entry only when its `schema:` is a URL of this spec (`https://schema.ifw-wg.org/info/v<major>.json`). Drafts of v1 used the placeholder host `instrument-firmware.example`; a consumer reads `https://instrument-firmware.example/info/v1.json` as the same URL. Any other `info.yaml` is someone else's and is skipped without a warning. A consumer skips major versions it doesn't support.
- **Localisation has no rule in v1.** Prose may be in any language, with none declared. Filenames of the form `info.<lang>.yaml` or `info.<lang>.yml` (e.g. `info.fr.yaml`) are reserved for a later localisation rule, and are not entries in v1.
- **Consumers find entries by walking the repo tree** (one call on most forges) and taking every `info.yaml` that counts. No index file is needed. The walk skips dot-directories and git submodules.
- **A repo may have an optional `.ifw.yaml`** at its root (§4.2), which narrows the walk and holds defaults shared by its entries.

### 4.2 `.ifw.yaml`: shared defaults

A `.ifw.yaml` at the repo root narrows the walk and holds defaults shared by every entry. It is not an entry itself.

```yaml
# .ifw.yaml at the repo root
schema: https://schema.ifw-wg.org/ifw/v1.json     # REQUIRED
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

### 4.3 Deriving facts

This spec defines no format for derived facts (§2.4): each consumer decides which it computes and how it stores them. These rules are shared, because authored fields depend on them:

- **The release list** starts from the derived releases: the forge's releases, or the repo's tags when it has none (§2.6), those the entry claims (below), newest first. Then the author's `releases`:
  - With no derived releases, `releases` is the release list, in the order written.
  - With both, the forge wins for every version it has: its date, tag and assets. A hand-written version it doesn't have is **history** when it is older than the oldest derived release (by version when both parse, otherwise by date when both have one), and follows the derived releases in the list. Any other is **pending**: not released yet, and not in the release list until the forge has it. `ifw check` reports it. So a site's CI can create a forge release from the newest pending version, and the two lists never disagree.
  - `versions` keys and `recommended_version` match against the release list and the pending versions.
- **The default `recommended_version`** is the newest release that isn't a pre-release (§2.6), or the newest release when every one is.
- **A `release_asset`** resolves against the assets of the release being resolved (§2.5): `recommended_version` by default, or a version a consumer asks for. Its `sha256` is the asset's, kept as first seen (§2.4). A hand-written version has no forge release, so a `release_asset` in force for one is an error for that artifact for that version; give it `file`, or `url` with `sha256`, in a `versions` key.
- **Dependency pins** are read only where a manifest or submodule states them (`.gitmodules`, `platformio.ini`, `Cargo.lock`, `package.json`…): at each release's tag, and at the default branch for an entry without releases. A dependency with an authored `version` keeps it, and licenses are never derived in v1.
- **`based_on`** defaults to the forge's fork parent. An author writes it only to name a parent the forge doesn't show, or to correct it, and the authored value wins.

**Monorepos** follow the same rules, one entry at a time (§4.1):

- `repo` is the entry's folder URL on the default branch.
- **Releases are claimed by `release_tags`** (§2.2). In a repo with more than one entry, an entry gets only the releases whose tag matches its pattern, and `release_asset` matches only their assets. With one entry, every release is its own.
- **An entry the forge has no releases for** (several entries and no `release_tags`, or a pattern no tag matches yet) lists its versions in `releases`, such as a Workshop Computer card. Once releases matching its `release_tags` exist, the forge wins for those versions.
- **Defaults are authored, so they are never derived.** `.ifw.yaml` has no derived facts of its own.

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
- **Forks:** a fork carrying a copied `id` is detected (a different repo id from the first one seen). The fork needs its own id: its computed one, which `ifw fix` pins once the copied `id` is removed. Its `based_on` is the fork parent already (§4.3), so it need not write one.

### 4.5 Discovery

The GitHub topic `instrument-firmware` (for now). Crawlers search for it, and site request forms can also accept a repo URL. The topic marks the repo; the entries in it are found by walking its tree (§4.1).

In v1 the schema repo's crawler searches GitHub only. Projects on other forges (Codeberg, GitLab, SourceHut, a plain website) are added by URL through a site's request form. Later additions: topic crawling on Codeberg/Forgejo and GitLab, and a well-known URL (`/.well-known/instrument-firmware.yaml`) for sites with no forge.

### 4.6 Opting out of listings

An author who doesn't want a project listed says so in the project's own repo, once, for every consumer:

```yaml
# info.yaml: the whole file
schema: https://schema.ifw-wg.org/info/v1.json
listing: none
```

Today an author who doesn't want to be listed has to ask each site separately, and a copy of a site's data keeps the listing. A website owner can refuse crawlers in robots.txt, but an author can't edit their forge's robots.txt. `listing: none` is a request the author can make where every consumer already looks. It records the author's word, so it is an attestation (§1.1): "the author asks not to be listed" is true whoever reads the file.

- **Nothing else is required.** When the resolved entry (§2.5) says `listing: none`, every field but `schema` is optional, `name` included. Fields that are present are still checked. Off a recognised forge, `ifw` still asks for an `id` (§4.4), but consumers honour the request without one.
- **What it covers.** In an `info.yaml`, the entry: its directory, and the project as consumers know it, by `repo` or `id`. In a `.ifw.yaml`'s `defaults`, every entry below it; at the repo root, every entry in the repo. A `.ifw.yaml` is not an entry itself (§4.2), so with no `info.yaml` below it the request covers nothing. An entry can set `listing: null` to override an inherited value. It can't be set under `versions`: a project is listed or not, whatever the version.
- **Consumers don't list it, whatever else they know.** A consumer doesn't list an entry whose resolved `listing` is `none`. That includes a project the consumer knows from somewhere other than the file: its own data, a request form or another site. A consumer that lists projects from such sources looks for an `info.yaml` in the project's repo before listing it, and again each time it refreshes the listing.
- **Existing listings come down.** A consumer that already lists the entry removes it the next time it reads the file. To avoid listing it again, it may keep the `repo` URL and `id`, and nothing else about the project.
- **Not `draft`.** `draft: true` says the entry isn't ready yet, and consumers wait for it. `listing: none` asks not to be listed at all, and covers what a consumer knows from elsewhere.
- **Withdrawing it.** Removing `listing: none` withdraws the request. A consumer may still keep its own exclusion (§3.3), for example one the author asked for directly.
- **Reading the file is fine.** A consumer has to read `info.yaml` to see the request, so this doesn't ask consumers to stop fetching the repo. Fetching is a matter for the forge's terms and robots.txt.
- **Forks.** A fork that copies the file copies the request. Whoever controls the fork can remove it there.
- **It isn't enforced.** Like robots.txt, it relies on consumers following this spec. `ifw publish` refuses to publish an entry that says `listing: none`.

## 5. Hardware lists

What `hosts` and `works_with` name lives in four lists published by the schema repo, in [registry/](registry/): one YAML file per record, each checked by its own JSON Schema. They are the RFC 0001 §5.2 hardware graph. For now the lists live in the schema repo and change by pull request; later they may be sourced from manufacturers or another shared mechanism, without changing ids.

| Type | Prefix | What it is | Examples |
|---|---|---|---|
| Manufacturer | `mfr_` | A company, group or person that makes hardware. Never a host. | `korg`, `electrosmith`, `espressif` |
| Device | `dev_` | Hardware someone buys or builds and puts firmware on, or a tool such as a programmer. A revision (an MK II) is its own device, with `variant_of`. | `korg-nts-1`, `korg-nts-1-mk2`, `daisy-patch`, `st-link` |
| Family | `fam_` | Devices and platforms that run the same build of something; `scope` says what (below). A device may be in several families; membership is listed on the family. | `plinky`, `korg-logue-sdk-1`, `nintendo-ds-software` |
| Platform | `plt_` | A target firmware is built for: an SoC (`kind: soc`), a module that carries one (`module`), a board (`board`), or a design (`design`): complete open hardware that several makers build. `based_on` points at what it is built on. | `rp2040`, `daisy-seed`, `raspberry-pi-pico`, `ornament-and-crime` |

**Ids, slugs and aliases.** Every record has:

- an `id`: its prefix, `_`, and 26 Crockford base32 characters (as `ent_`, §4.4), minted once when the record is added and never changed or reused;
- a `slug`: lowercase kebab-case, the name authors write, and the record's file name;
- a `name`: for display, free to change;
- `aliases`: earlier slugs and common respellings.

A rename changes the slug and moves the old one into `aliases`, so files that use it keep resolving. Two records that turn out to be the same are merged: the one that goes gets `replaced_by`, and references to it resolve to the other. A record added by mistake gets `status: withdrawn`. Ids are never deleted.

**One name, one record.** Slugs and aliases are unique across devices, families and platforms, with one exception. A product that is also a module or board (a Daisy Seed, a Raspberry Pi Pico) has a device record and a platform record with the same slug (and may give both the same aliases), and the device's `platform` names that platform. The bare slug names the device; the id names either one. A `design` never shares its slug with a device: its name reaches the design, which covers every build of it, so a reference build gets a slug of its own (`ornament-and-crime-diy`). Pairing is optional: a module or board gets a device record when people buy it and flash it as it is (a bare Pico, Teensy 4.0 or Daisy Seed build). One that is mostly built into other products (a Compute Module), or that hasn't come up that way yet, has a platform record only. It is still a valid host, and naming it says the entry runs on that board, but `ifw hardware --json` lists no device under its `covers`. Manufacturers have their own namespace.

**Resolution.** A reference in an entry is an id (`dev_`, `fam_` or `plt_`), a slug or an alias. It resolves to the record with that id, slug or alias, then follows `replaced_by`. In `install.requires_hardware`, only devices resolve.

**What a host covers.** Naming a record in `hosts` says the entry runs on these devices:

| Host | Covers |
|---|---|
| a device | that device only. A revision (`variant_of`), a successor (`succeeds`) or the same product under another brand (`sold_as`) is not covered: list each one the entry runs on |
| a family | every device its members cover |
| a platform of kind `design` | every device built to it, whoever made it (`ornament-and-crime`: mxmxmx's o_C, Plum Audio's OCP X…) |
| a platform of kind `soc`, `module` or `board` | the platform itself: the bare module or board you can buy (its paired device), or anything built for the chip in general. Not the products built around it: firmware for a bare `daisy-seed` doesn't run on a Versio or a Pod, whose controls are wired differently. List those devices, or a family |

`ifw hardware <name>` shows what a design or family covers, and `ifw hardware --json` lists it under `covers`.

**Family scope.** A family says what its members share:

- `firmware`: the same system firmware image. A full replacement, framework or app built for one member runs on all of them (Plinky and Plinky+, the Organelle M, S and S2).
- `plugin`: the same add-ons, which each member's stock firmware loads, while the stock firmware itself differs (logue SDK 1 units, Zoom ZDL effects, Akai MPC OS Gen1 plugins).
- `rom`: the same programs, loaded from a cartridge, card or disk (DS ROMs on a 3DS, PSP software on a Vita).

A `full-replacement` or `framework` that names a `plugin` or `rom` family in `hosts` is a warning: it only runs where its firmware does.

**What a device is.** Two fields describe it, and neither affects resolution:

- `form_factor`, its physical form: `eurorack`, `eurorack-1u`, `modular-5u`, `buchla`, `serge`, `desktop`, `keyboard`, `rack`, `pedal`, `handheld`, `console`, `amplifier`, `guitar`, `board` or `other`.
- `categories`, what it does, as many as apply: `synth`, `sampler`, `drum-machine`, `groovebox`, `sequencer`, `effects`, `amp-modeler`, `amplifier`, `looper`, `controller`, `mixer`, `audio-interface`, `midi-interface`, `utility`, `video`, `game-console`, `dev-board` or `programmer`.

A foot controller is `form_factor: pedal` with `categories: [controller]`; a rack synth is `rack` with `[synth]`. `ifw hardware --form pedal --category controller` lists them.

**How devices and makers relate.** Besides `variant_of`, a device may say:

| Field | Means | Example |
|---|---|---|
| `variant_of` | a revision or edition of the same product: an MK II, an XL, a rack or keyboard version, a special edition | `korg-nts-1-mk2` of `korg-nts-1` |
| `succeeds` | a new product that followed another | `elektron-digitakt-ii` succeeds `elektron-digitakt` |
| `sold_as` | other names the same product is sold under (below); it says nothing about compatibility | `m-vave-cube-baby`, also sold as the Cuvave Cube Baby |
| `expands` | devices it adds to and does nothing without | `bela-salt-plus` expands `bela-salt` |
| `made_with` | other makers it was designed or made with, besides `manufacturer` | `roland-se-02` with `studio-electronics` |
| `series` | the manufacturer's product line, as text; for browsing only, it says nothing about compatibility | `Boutique`, `volca`, `Pocket Operator` |

**Rebranded devices.** When one product is sold under several brands, the main device (the name most projects use) lists the others in `sold_as`:

```yaml
sold_as:
  - name: Cube Baby                 # REQUIRED. The model name, without the brand.
    brand: Cuvave                   # REQUIRED. The brand on the product, as text.
    device: cuvave-cube-baby        # OPTIONAL. Its own record, when it has one.
    source_url: https://www.cuvave.com/product?id=cube-baby   # REQUIRED. The page that says it is the same product.
```

`sold_as` helps people find a device by the name on theirs. It doesn't say that firmware for one name runs on another: a rebrand may report a different model name, which installers check, or lay out its memory differently. Compatibility is a fact about each entry, so it stays in the entry: `hosts` lists every device it runs on, and `artifacts[].host` says which build is for which. Consumers must not treat an entry for one name as supporting the others. Where several names are known to run the same builds, a family with scope `firmware` says so.

A rebrand gets a device record of its own only when a project builds or tests for it separately, so that `hosts` can name it. A name without a record can't be a host: `ifw check` reports it as an error and names the main device, but `ifw fix` doesn't write that in its place, since only the author knows whether the entry runs on both.

A manufacturer may give its `kind` (`company`, the default; `person`, someone who sells under their own name or handle; or `project`, an open-hardware or community project) and its `parent`, the company that owns it (`novation` is part of `focusrite`). A collaboration is not a manufacturer: its devices belong to the lead maker, with the others in `made_with`.

**Platform kinds.**

| `kind` | What | Examples |
|---|---|---|
| `soc` | one chip that runs the code: a microcontroller, SoC, system-in-package, DSP or FPGA | `rp2040`, `stm32h750`, `bcm2711`, `spin-fv-1` |
| `module` | a board made to be built into other hardware | `daisy-seed`, `daisy-patch-sm`, `raspberry-pi-compute-module-4` |
| `board` | a development board or single-board computer, used on its own or inside other hardware | `raspberry-pi-pico`, `raspberry-pi-4-model-b`, `beaglebone-black`, `arduino-nano` |
| `design` | complete open hardware that several makers build | `ornament-and-crime` |

**What is inside a device.** A device's `platform` is its main processor: the chip, module or board that runs the firmware people replace. Two more fields cover hardware that doesn't fit one value:

- `platform_options` replaces `platform` when the device is built with one of several platforms, and each unit has one of them (the uO_C takes a Teensy 3.2 or 4.0; a norns shield sits on a Raspberry Pi 3 or 4). A `design` among the options covers the device.
- `processors` lists the other processors that run code of their own, each by `platform` record or by `name`, with a `role`: `dsp`, `panel` (front panel and UI), `io`, `wireless` or `coprocessor`, and `count` for more than one. When the main processor has no record, it is named here with role `main` and the device has no `platform` (an Octatrack: an unnamed ColdFire and a DSP56300).

A platform's `arch` names its CPU or DSP core from a governed list, and is optional. It is given on an SoC whose core is on the list; a module, board or design takes its core from what it is `based_on`. It is a list when the chip has cores of different kinds that firmware can target (the RP2350's Cortex-M33 and Hazard3 RISC-V cores).

**Platform or family?** Use a platform for the hardware a build is made for: a chip, a module, a board, or an open design. Use a family when finished products share builds across their own firmware, whatever is inside them. Software is never a platform: products that run the same operating system or runtime are a family, with scope `firmware` when they share its image and `plugin` when they share add-ons for it (`akai-mpc-os-gen1`, `norns`). Open system software that is itself catalogued, such as an open OS, is an entry, which other entries name in `works_with`. A product built around a platform names it in `platform`; that says what is inside, not that the platform's firmware runs on it, except for a `design`.

| Reference | `ifw check` | `ifw fix` |
|---|---|---|
| a slug or id | — | — |
| an alias | info | writes the slug |
| a record with `replaced_by` | warning | writes the replacement |
| a withdrawn record | warning | — |
| a `plugin` or `rom` family in `hosts` of a `full-replacement` or `framework` | warning | — |
| nothing, a manufacturer, or the wrong type | error | — |

**Checks on the lists.** Every record passes its schema, which requires `sources` (at least one page backing it) and checks a platform's `arch`, when given, against the governed list of cores. Across records, `pnpm test` checks that:

- a file is named after its slug, and ids, slugs and aliases are unique (the one exception above);
- every reference resolves to a record of the right type, and nothing points at a withdrawn record;
- `variant_of`, `based_on`, `replaced_by`, `succeeds` and `parent` don't loop;
- `based_on` points down the stack: a design to a board, module or SoC, a board to a module or SoC, a module to an SoC;
- a `variant_of` is the same maker's device (the same product under another brand goes in `sold_as`);
- a `sold_as` name is listed once; its `device`, when given, is another device whose manufacturer is that brand, with no `sold_as` of its own, and is given whenever the name has a record;
- a family has at least two members;
- no two records of a type, or devices of one maker, share a name (one product added twice);
- a `series` is spelled one way per maker, and `processors` names a `main` processor only when `platform` can't.

In an entry, `ifw check` also notes a short-form host that another listed host already covers (a device next to its family), since it adds nothing unless it carries `tested` rows. A family the entry's `firmware_type` can't use (a `plugin` or `rom` family for a full replacement) covers nothing here, so its devices stay.

**Cross-references.** Records may carry identifiers from other registries under `refs`, checked for format only: MIDI SysEx manufacturer ids, USB vendor and product ids, MIDI identity codes, ModularGrid numbers, VCV Rack slugs, fwupd GUIDs, Wikidata items, and SDK target names (ESP-IDF, pico-sdk, libDaisy, PlatformIO, Arduino, Zephyr, CMSIS). None of them identifies a record: USB vendor ids are shared, MIDI ids cost money, and a MIDI "device family" is a product line, not a family here.

Device facts (install mechanisms offered, bootloader access, recovery paths) will be added to device records in a later version.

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
