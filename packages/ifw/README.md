# ifw

`ifw` (package `instrument-firmware`) is the draft CLI for the `info.yaml` spec in this repo. It writes, checks, fixes and publishes the metadata files the spec defines: `info.yaml` and `.ifw.yaml`.

It follows [info-yaml-v1.md](../../info-yaml-v1.md) and the [validation rules](../../docs/validation.md). It reads the JSON Schemas in [schemas/](../../schemas/) directly, so there is one copy of each. The spec is a draft, so field names and shapes will change.

## Try it

### From npm

```sh
npx instrument-firmware check
```

or install it, which gives you `ifw`:

```sh
npm install -g instrument-firmware
ifw check
```

The package carries its own copy of the schemas, the hardware lists and the vocabulary, as they were when it was released. Releases are listed on [GitHub](https://github.com/ifw-working-group/ifw-core/releases) and in [CHANGELOG.md](CHANGELOG.md). The hardware lists also have releases of their own, which [`ifw hardware update`](#hardware-lists) installs, and so does the vocabulary ([`ifw vocabulary update`](#vocabulary)). How releases are made is in [CONTRIBUTING.md](../../CONTRIBUTING.md#releases).

### From a pull request

Each pull request that changes the CLI, the schemas, the hardware lists or the vocabulary gets a preview build on [pkg.pr.new](https://pkg.pr.new). A comment on the PR gives the command, along these lines:

```sh
npx https://pkg.pr.new/ifw-working-group/ifw-core/instrument-firmware@<pr-number> check
```

Preview builds don't go to npm. The workflow is [.github/workflows/ifw-preview.yml](../../.github/workflows/ifw-preview.yml).

### From a checkout

From the repo root, after `pnpm install`, `pnpm ifw <args>` runs the CLI. The examples below run from this directory (`packages/ifw`):

```sh
pnpm exec tsx src/cli.ts check examples
```

This checks every entry under `examples/`. The firmware and tool examples pass, and so does the monorepo, where two entries inherit their `kind`, `authors`, `license`, `hosts` and `install` from a `.ifw.yaml`. `examples/invalid/info.yaml` has no `schema`, so a directory walk skips it, as the spec says. Name it to check it:

```sh
pnpm exec tsx src/cli.ts check examples/invalid/info.yaml
```

This file is wrong on purpose. Part of its output:

```text
   2:1  error    firmware needs `hosts`: the devices, variants or platforms it runs on
   7:1  error    license: is not a valid SPDX expression (for example `MIT`, `GPL-3.0-only` or `MIT OR Apache-2.0`), `proprietary` or `unspecified`
   9:1  warning  targets: unknown field `targets`; renamed `hosts`: what the entry runs on. Devices it works with but doesn't run on go in `works_with`
  11:1  warning  recommended_version: versions are strings: quote it, as in "1.3", because YAML reads an unquoted 1.3 as a number
  18:5  warning  artifacts[0]: a `syx` file can't be installed over `usb-dfu`; check `format` and `install.mechanism`
  25:3  error    versions.">=1.5": the ranges `>=1.0 <2.0` and `>=1.5` overlap, so a version could match both
  28:3  error    x-examplesite.maturity: must be one of: experimental, beta, stable  [x-examplesite]

✖ examples/invalid/info.yaml: 11 errors, 10 warnings, 1 info (checked against info v1, x-examplesite v1)
```

The three levels are those of the [validation rules](../../docs/validation.md). An error makes the file invalid. A warning is kept but is probably not what the author meant. An info is a suggestion. Only errors give exit code 1, unless `--strict` is passed.

```sh
pnpm exec tsx src/cli.ts check examples/monorepo/cards/looper --resolved
```

`--resolved` also prints the entry as consumers see it, after the `.ifw.yaml` defaults and any `versions` key are applied (spec §2.5). `--at <version>` resolves it for another version.

```sh
cp examples/invalid/info.yaml /tmp/info.yaml
pnpm exec tsx src/cli.ts fix --offline /tmp/info.yaml
```

`fix` makes the changes that have one right answer, and keeps comments. Here it renames `Name` and `targets`, adds `schema`, mints an `id` and quotes `recommended_version`.

## Commands

| Command | What it does |
| --- | --- |
| `ifw init [dir]` | Writes `info.yaml`, prefilled from the README, LICENSE, package.json and git, with a pinned `id`. Fields a `.ifw.yaml` above already sets are left out. `--yes` skips prompts and leaves `# TODO` lines. `--for <site>` adds a commented stub of that site's block, and starts from the site's listing of the project when its plugin offers a seed (see below). `--skills` installs the agent skill. `--offline` mints the id without asking the forge, and asks no site for a seed. |
| `ifw check [paths...]` | Checks entries and `.ifw.yaml` files. A directory means every entry under it, with the `.ifw.yaml` files above each. `--resolved` prints the resolved entries and what consumers drop from each (or why they reject or don't list it), `--at <version>` resolves for a version, `--schema <file>` uses a local extension schema, `--online` downloads extension schemas, asks unknown hosts whether they are forges, and reads the forge's releases, `--strict` fails on warnings, `--format pretty, json or github`. `ifw validate` is the same command. |
| `ifw fix [paths...]` | Pins an `id`, adds `schema`, quotes numeric versions (including `versions` keys and `releases`), renames `targets` and `runs_on`, normalises tags, writes hardware slugs for aliases and merged records. Works inside `.ifw.yaml` defaults too. `--dry-run` lists the changes. |
| `ifw publish` | Adds the `instrument-firmware` topic to the GitHub repo, so crawlers find it (spec §4.5). Every entry has to pass `check` first. |
| `ifw publish <site>` | Asks one site to list one entry, by sending a pointer to it. In a monorepo, run it in the entry's folder or pass `--file`. `--dry-run` prints what would happen. `--yes` skips the confirmation. |
| `ifw schema [info, ifw, mfr, dev, fam, plt or a site]` | Prints one of the spec's JSON Schemas, or a bundled extension schema. |
| `ifw hardware [name]` | Searches the shared hardware lists (manufacturers, devices, families, platforms) by slug, alias, name, id or manufacturer. `--type mfr|dev|fam|plt` limits it to one type. `--json` prints the records with references normalised to ids; with no name, the whole index. `ifw hardware update` installs the newest lists (see below). |
| `ifw vocabulary` | Lists the `features` terms, with their definitions and former names. `ifw vocabulary update` installs the newest (see below). |
| `ifw plugins` | Lists site plugins and where each came from, with how each is asked for a listing and whether it offers a seed. `available` lists the plugins released from ifw-core, `add <name>[@<version>]` installs one, `update` moves installed ones to their newest release, and `remove` takes one out. `pack` lays a plugin folder out as its release. `check <file>` checks an extension schema. |
| `ifw guide` | Prints the author guide. |
| `ifw skills install` | Installs the agent skill as `.claude/skills/ifw/SKILL.md`, a marked block in `AGENTS.md`, or both. |

## How checking works

**Schemas.** Structure comes from the spec's schemas, validated with Ajv. `ifw` reads the four extra keywords the [schemas README](../../schemas/README.md) describes: `errorMessage`, `severity`, `vocabulary` and `formerFields`. Unknown keys are warnings. Two kinds of Ajv noise are dropped. When a value fails, Ajv stops counting the fields around it as evaluated, so they would come back as "unknown"; those are dropped. So are the branch-by-branch failures of an `anyOf`.

**Resolution.** Required fields are checked on the resolved entry, using `$defs/resolved`: `.ifw.yaml` defaults, then the file, then the `versions` key for the recommended version (or the newest release that isn't a pre-release). An error caused only by a `versions` key says which version it is for.

**Releases.** The releases an entry knows come from the repo's git tags or, with `--online`, from the forge's releases (GitHub, GitLab or Forgejo/Gitea). The tags stand in when the forge has no releases or can't be read. Releases are filtered by `release_tags`; in a repo with more than one entry and no `release_tags`, the entry gets none. An entry's hand-written `releases` are combined with them (spec §4.3): with no releases or tags for the entry, `releases` is the list; otherwise the forge wins for every version it has, older hand-written versions follow as history, and newer ones are pending (reported, and left out). A pre-release is one the forge flags (GitHub, Forgejo/Gitea) or a version with a `-prerelease` part; the default version is the newest that isn't one. These are what `recommended_version` and `versions` keys are matched against, and, with `--online`, what `release_asset` patterns are matched against.

**Rules a schema can't express** are in [src/lib/checks.ts](src/lib/checks.ts):

- **Entries:** hardware references (`hosts`, `works_with` devices, `artifacts[].host`, `requires_stock` keys, `install.requires_hardware`, in every `versions` layer and in `.ifw.yaml` defaults) resolved against the hardware lists, id rules by forge, SPDX expressions, evaluative words, repo paths, `release_asset` off a forge (written in the file or inherited from `.ifw.yaml`), format and mechanism clashes, regions both written and preserved, and `versions` keys (unquoted, overlapping ranges, matching no release, an `install` every artifact overrides), and `releases` (pending versions, dates or versions going backwards, a `release_asset` on a hand-written version). With `--online`, a `release_asset` pattern that matches several assets in a release, including patterns inherited from `.ifw.yaml` defaults.
- **Across a repo:** `info.yaml` and `info.yml` together, a tag claimed by two entries, entries with no `release_tags`, `entries` patterns that match nothing, a default every entry overrides.

**Not checked yet**, because the data doesn't exist or it needs the forge:

- resolving `installed_by` and `works_with` entries against other entries;
- whether a host device offers a mechanism (device records have no mechanisms yet);
- forks that copied an `id`.

## Hardware lists

New devices are added more often than `ifw` changes, so the [hardware lists](../../registry/) have releases of their own:

```sh
ifw hardware update              # the newest lists
```

Each version is a GitHub release of ifw-core, tagged `ifw-registry@<version>`, whose lists are one file, `registry.json`. `update` checks it against the SHA-256 GitHub reports and puts it in `$IFW_HOME/registry/` (by default `~/.local/share/ifw`, or `$XDG_DATA_HOME/ifw`), with an `installed.json` recording the tag and hash. It never takes a draft or a pre-release. When the newest lists need a newer `ifw`, it installs the newest ones this version can read, and says so; that isn't an error, so a CI job that runs it keeps working. It signs in as [`ifw plugins add`](#installing-a-plugin) does, and `IFW_PLUGIN_REPO` points it at another repo too.

The package also carries the lists as they were when it was released, so nothing has to be installed and `ifw check` works offline. `ifw` uses whichever copy is newer: updating `ifw` never leaves it on older lists. Installed lists that no longer match their hash are ignored until the next `update` replaces them. Nothing is downloaded except by `update`; when `ifw check` meets a name it doesn't know, it says to try that. In CI, run `update` before `check` to accept devices added since the last release of `ifw`.

A checkout always uses its own `registry/`, and `IFW_REGISTRY` names another directory: one YAML file per record, or a release's `registry.json`.

## Vocabulary

The [`features` vocabulary](../../vocabulary/) is released apart from `ifw` too, and works the same way:

```sh
ifw vocabulary update            # the newest terms
```

Each version is a GitHub release tagged `ifw-vocabulary@<version>`, whose terms are one file, `features.json`. `update` checks it against the SHA-256 GitHub reports and puts it in `$IFW_HOME/vocabulary/`. If the newest release needs a newer `ifw`, it says so and installs the newest one this `ifw` can read.

`ifw` uses the installed copy only when it is newer than its own and it still matches its hash. Update before `ifw fix`, not only before `ifw check`: `fix` moves a term it doesn't know from `features` to `tags`. A checkout always uses its own `vocabulary/`, and `IFW_VOCABULARY` names another file.

## The library: `instrument-firmware/core`

The rules that decide what an author's file means, as functions, so every consumer applies them the same way and `ifw check --resolved` shows what consumers see:

```ts
import { ingest, parseInfo } from 'instrument-firmware/core';

const result = ingest({
  entry: parseInfo('info.yaml', text),
  defaults: [parseInfo('.ifw.yaml', rootDefaults)], // root first, down to the entry's directory
  releases, // the forge's releases (or the repo's tags), as you fetched them
});
if (result.optedOut) {
  // The author asks not to be listed (`listing: none`, spec §4.6): take down any listing, whatever else you know
  // about the project. Keep only the repo URL and result.optedOut.id, so you don't list it again.
}
// result.entry: what to list. Undefined when the author opted out, or when result.rejected says why the file is no use
// result.dropped / result.warnings: what to report to the author, each with a JSON pointer and a reason
```

| Export | What it does |
| --- | --- |
| `parseInfo(file, text)` | Parses an `info.yaml` or `.ifw.yaml` as the spec says (YAML 1.2, unique keys, capped aliases) |
| `resolveEntry`, `overlay`, `resolveInstall`, `matchVersionKey` | Resolution (spec §2.5) over already-parsed layers |
| `claimReleases`, `authoredReleases`, `combineReleases` | An entry's releases from a release list (`release_tags`, drafts), and the author's hand-written `releases` combined with them (spec §4.3) |
| `defaultRelease`, `isPrerelease`, `matchReleaseAsset` | The default `recommended_version`, which passes over pre-releases, and the asset a `release_asset` picks |
| `computeId`, `idKey`, `parseForge` | The fallback id for a file with none (spec §4.4) |
| `prune(entry)` | Tolerant ingestion ([Consumer behaviour on errors](../../docs/validation.md#consumer-behaviour-on-errors)): `{ entry, optedOut, rejected, dropped, warnings }` |
| `resolveFiles`, `ingest` | The whole path from parsed files and a release list to what a consumer keeps |
| versions, ranges and globs | `parseVersion`, `compareVersions`, `satisfies`, `globMatch`… (spec §2.6) |

The library never fetches, caches or stores: tokens, rate limits, ETags, robots.txt, crawl schedules, storage and the asset-hash ledger (spec §2.4) stay with the consumer. It reads only this package's own files: the JSON Schemas, the `features` vocabulary and the hardware lists, never the lists or vocabulary `ifw hardware update` and `ifw vocabulary update` installed. To use newer lists than the package carries, download a release's `registry.json` into a folder and pass it: `prune(entry, { hardware: loadRegistry(folder) })`. Check the result's `problems`: it has an error when the lists need a newer version of the package. For a newer vocabulary, download a release's `features.json` and `manifest.json` into a folder and pass `{ vocabulary: loadVocabulary(folder) }`; it throws when that release needs a newer version of the package. Hooks cover what needs the repo: `prune(entry, { files })` checks repo paths with the caller's function.

The [conformance fixtures](../../conformance/) pin what `ingest` returns, so consumers in other languages can prove they match.

## Extensions and site plugins

A block is public when it carries a `schema` URL, and is then checked against that schema alone (spec §3.1). A block without one is unsupported and isn't checked, even when `ifw` knows a schema for its namespace; `ifw fix` adds the URL then. A block that restates a core field gets a warning.

A site plugin is a folder with a `plugin.json`: the site's extension schema (an offline copy, keyed by its URL), and optionally how to ask the site for a listing, where it serves the listings it already has (a seed), and a `checks` module for rules its schema can't express. A site's block works without one: `ifw check --online` fetches the schema its `schema` URL names. A plugin is what makes the extension public knowledge. It is added to ifw-core by pull request, in [plugins/](../../plugins/), and released from there on its own version line, apart from `ifw`. The package bundles only the spec's illustrative `x-examplesite`.

### Installing a plugin

```sh
ifw plugins available            # what has been released, newest versions
ifw plugins add altstrument      # the newest release
ifw plugins add altstrument@1.2.0
ifw plugins update               # every installed plugin, to its newest release
ifw plugins remove altstrument
```

Each version of a plugin is a GitHub release of ifw-core, tagged `ifw-plugin-<name>@<version>` (the CLI's own releases are `instrument-firmware@<version>`), whose assets are `plugin.json` and the files it names. `add` never installs a draft, and installs a pre-release only when named. It checks each file against the SHA-256 GitHub reports for it, and refuses a release whose `ifw` range this version of `ifw` isn't in. The plugin goes into `$IFW_HOME/plugins/<name>/` (by default `~/.local/share/ifw`, or `$XDG_DATA_HOME/ifw`), with an `installed.json` recording the tag and each file's hash. `gh`'s sign-in, `GITHUB_TOKEN` or `GH_TOKEN` is used when there is one; none is needed. `IFW_PLUGIN_REPO=owner/repo` reads releases from another repo, such as a fork, to try the release flow.

Plugins are loaded in this order, and a later one with the same name replaces an earlier one: the bundled one, the installed ones, then `IFW_PLUGIN_PATH` (a plugin folder, or a folder of them), which is how a plugin is tried before it is released.

### Releasing a plugin

[plugins/README.md](../../plugins/README.md) says how to add one. In short: `plugins/<name>/` is a private package, `ifw-plugin-<name>`, whose version bumpy bumps from bump files like the CLI's. `plugin.json` leaves out `version`, and may give `ifw`, the range of CLI versions the plugin works with. When the "Versioned release" pull request is merged, bumpy creates the plugin's release and runs `ifw plugins pack`, which copies the files flat into `.release/`, writes the version into `plugin.json` and checks each schema as `ifw plugins check` does; the files are then uploaded to the release.

### Seeds: starting from a site's listing

Catalog sites list many projects whose authors have never written an `info.yaml`. When one of them does, `ifw init --for <site>` can start from the facts the site already has instead of from nothing. The plugin says where:

```json
"seed": { "type": "http", "url": "https://example.org/seed/{id}.json" }
```

The URL may use `{id}` (the entry id `init` computed) and the parts that id is computed from (spec §4.4): `{forge}` (the forge's host), `{repo_id}` (the forge's numeric repository id) and `{dir}` (the entry's directory in the repo, `.` at the root). `"type": "mock"` with a `file` instead reads that file, relative to the plugin folder, for every project; the bundled examplesite uses one, so `ifw` can show a seed without the network. The site answers with:

```json
{
  "site": "examplesite",
  "url": "https://example.org/fw/example-oscillator",
  "fields": { "name": "…", "summary": "…", "hosts": ["korg-nts-1"] },
  "references": { "description": "The site's own prose about the project." }
}
```

Only `ifw init --for <site>` asks, and only once the id is computed: a newly minted id is listed nowhere. Plain `ifw init` never contacts a site, and `--offline` asks none. A 404 means the site doesn't list the project: `init` says so in one line and carries on. A seed is the site's view, not the author's, so `ifw` enforces these rules itself, whatever the site sends:

- **Core fields only.** Anything that isn't a core field is dropped and listed, and so is every `x-<site>` block, the sending site's own included: only the author writes one. So are values the core schema rejects, and `schema` and `id`, which `ifw` writes itself.
- **Never the author's own statements.** `hosts[].tested`, `project_status`, `deprecated` (with `superseded_by`), `version_status`, `draft` and `listing` are dropped, at any depth. So is `releases`: consumers read releases from the forge, and only the author lists versions it lacks (spec §2.4).
- **The site's prose is a reference.** `references.description` is shown, and written as a comment next to `summary`; it is never used as a value.
- **The repo wins.** What `init` detects (the remote, the license file, package files, the README) is kept; seeded values only fill gaps. A name guessed from the directory name is a gap.
- **Marked until checked.** Each seeded value is written with `# from <site>: check`, and the prompts say where each default came from. A value the author was asked about loses its mark; with `--yes` every seeded value keeps it.
- **Checked like typed values.** Seeded `hosts` and `works_with` slugs that aren't in the hardware lists are reported by `init`, and are errors on `ifw check` until fixed.

With several `--for` sites, the first to give a field wins.

## Publishing

The spec has no push step. Sites find a repo by its topic or are given its URL, read the files themselves, and decide how to review them. So `publish` only makes a project findable: it adds the topic, or sends a site a pointer (repo, path, commit, id), never the file.

A site gets one request per entry. `publish <site>` looks for an open issue with the entry's id, or naming the same repo and file, and doesn't open a second; other entries in the repo don't count. When the file pins no id, it sends the computed one.

Both real paths act under the author's GitHub account through `gh`, so they show what they'll do and ask first. Without a terminal they refuse unless `--yes` is passed. `publish` stops when a file has errors, when an entry is a `draft`, or when the file isn't committed and pushed. `IFW_GITHUB_REPO=owner/repo` sends a site's issue to another repo, for testing.

## Entry ids

`ifw init` and `ifw fix` write the id every consumer would compute (spec §4.4). It is computed from the forge host, the repo's numeric id and the entry's directory, and the spec's example id is a test case here. Reading the numeric id means asking the forge, through `gh` or its public API. github.com, gitlab.com and codeberg.org are recognised without asking. Any other host is probed as a self-hosted GitLab or Forgejo/Gitea. With `--offline`, or off a recognised forge, they mint a ULID instead.

## Where this goes beyond or falls short of the spec

- **The hardware lists** are read from `registry/` at the repo root (or the directory `IFW_REGISTRY` names); a packed copy of the package carries its own, and newer ones can be [installed](#hardware-lists). Without them, hardware references aren't resolved.
- **The vocabulary** is read from `vocabulary/features.json` at the repo root (or the file `IFW_VOCABULARY` names); a packed copy of the package carries its own, and a newer one can be [installed](#vocabulary). Without it, `features` takes any kebab-case term, as the schema says.
- **The schemas** are read from `schemas/` at the repo root (or the directory `IFW_SCHEMAS` names); a packed copy of the package carries its own. `schema` URLs on the placeholder host `instrument-firmware.example`, which `ifw` 0.1.x wrote, are read as the same schema at the current host, with an info; `ifw fix` moves them, and the `yaml-language-server` comment with them.
- **The evaluative-word list** in `data/evaluative.json` is `ifw`'s own heuristic, not part of the spec.
- **Skipped files:** in a directory walk, an `info.yaml` with another project's `schema` is skipped silently, as the spec says. One with no `schema` at all is reported as skipped (info), so an author who forgot the line finds out.
- **`node_modules`** is skipped in the walk as well as dot-directories and submodules.
- **Site requests:** `ifw publish <site>` and the plugin manifest are not in the spec, which expects sites to offer a request form that takes a repo URL. Nor are seeds, or how plugins are released and installed.
- **Not built:** `llms.txt`, the GitHub Action and the crawler.

## Layout

- `bin/ifw.js`: entry point. It loads `dist/cli.js`, so run `pnpm build` first.
- `src/core.ts`: the library entry point, `instrument-firmware/core`. It loads only the pure modules below.
- `src/commands/`: one file per command.
- `src/lib/`: one module per job:
  - `parse.ts`: parsing files (pure); `document.ts`: reading them from disk
  - `repo.ts`: finding entries
  - `resolve.ts`: resolution
  - `versions.ts`: versions, ranges and globs
  - `validate.ts`: the check pipeline
  - `checks.ts`: rules a schema can't express
  - `fix.ts`: fixes
  - `forge.ts`: reading a forge's releases
  - `releases.ts`: an entry's releases from a release list (pure)
  - `prune.ts`, `consume.ts`: tolerant ingestion, and the consumer's path from files to an entry (pure)
  - `schema-errors.ts`: what a schema failure says, shared by `check` and `prune`
  - `id.ts`: ids and forge URLs (pure); `identity.ts`: asking git and the forge
  - `plugins.ts`: loading plugins; `plugin-install.ts`: their releases, `pack` and the store
  - `hardware.ts`: the hardware lists; `registry-install.ts`: their releases; `registry-store.ts`: which copy the CLI reads
  - `vocabulary.ts`, `vocabulary-install.ts`, `vocabulary-store.ts`: the same for the `features` vocabulary
  - `seed.ts`, `git.ts`, `report.ts` and the rest
- `src/publishers/`: the topic, the site issue and the mock.
- `plugins/examplesite/`: the bundled example site, with a mock seed.
- `data/evaluative.json`: the word list.
- `guide/author-guide.md`: the author guide. `skills/ifw/SKILL.md`: the agent skill.
- `examples/`: `firmware/`, `tool/` and `monorepo/` are valid. `invalid/` has deliberate problems.
- `test/`: `pnpm test` runs the tests, and `pnpm typecheck` type-checks source and tests.
- The schemas, hardware lists and vocabulary are read from the repo root. `pnpm pack` copies them in, with the CC0 licence text.

## Licence

The code is [MIT](LICENSE). The copies of the schemas, hardware lists and vocabulary that the package carries (`schemas/`, `registry/` and `vocabulary/`) are [CC0 1.0](../../LICENSES/CC0-1.0.txt), and the package includes that text in `LICENSES/`. The [repo's README](../../README.md#licence) has the details.
