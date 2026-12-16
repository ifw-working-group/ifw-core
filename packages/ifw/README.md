# ifw

`ifw` (package `instrument-firmware`) is the draft CLI for the `info.yaml` spec in this repo. It writes, checks, fixes and publishes the metadata files the spec defines: `info.yaml` and `.ifw.yaml`.

It follows [info-yaml-v1.md](../../info-yaml-v1.md) and the validation rules in the [README](../../README.md#validation). It reads the JSON Schemas in [schemas/](../../schemas/) directly, so there is one copy of each. The spec is a draft, so field names and shapes will change. `ifw` is not on npm.

## Try it

### From a pull request

Each pull request that changes the CLI or the schemas gets a preview build on [pkg.pr.new](https://pkg.pr.new). A comment on the PR gives the command, along these lines:

```sh
npx https://pkg.pr.new/ifw-working-group/ifw-core/instrument-firmware@<pr-number> check
```

Nothing goes to npm. The workflow is [.github/workflows/ifw-preview.yml](../../.github/workflows/ifw-preview.yml).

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

The three levels are the README's. An error makes the file invalid. A warning is kept but is probably not what the author meant. An info is a suggestion. Only errors give exit code 1, unless `--strict` is passed.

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
| `ifw init [dir]` | Writes `info.yaml`, prefilled from the README, LICENSE, package.json and git, with a pinned `id`. Fields a `.ifw.yaml` above already sets are left out. `--yes` skips prompts and leaves `# TODO` lines. `--for <site>` adds a commented stub of that site's block. `--skills` installs the agent skill. `--offline` mints the id without asking the forge. |
| `ifw check [paths...]` | Checks entries and `.ifw.yaml` files. A directory means every entry under it, with the `.ifw.yaml` files above each. `--resolved` prints the resolved entries and what consumers drop from each (or why they reject it), `--at <version>` resolves for a version, `--schema <file>` uses a local extension schema, `--online` downloads extension schemas, asks unknown hosts whether they are forges, and reads the forge's releases, `--strict` fails on warnings, `--format pretty, json or github`. `ifw validate` is the same command. |
| `ifw fix [paths...]` | Pins an `id`, adds `schema`, quotes numeric versions (including `versions` keys), renames `targets` and `runs_on`, normalises tags, writes hardware slugs for aliases and merged records. Works inside `.ifw.yaml` defaults too. `--dry-run` lists the changes. |
| `ifw publish` | Adds the `instrument-firmware` topic to the GitHub repo, so crawlers find it (spec §4.5). Every entry has to pass `check` first. |
| `ifw publish <site>` | Asks one site to list one entry, by sending a pointer to it. In a monorepo, run it in the entry's folder or pass `--file`. `--dry-run` prints what would happen. `--yes` skips the confirmation. |
| `ifw schema [info, ifw, mfr, dev, fam, plt or a site]` | Prints one of the spec's JSON Schemas, or a bundled extension schema. |
| `ifw hardware [name]` | Searches the shared hardware lists (manufacturers, devices, families, platforms) by slug, alias, name, id or manufacturer. `--type mfr|dev|fam|plt` limits it to one type. `--json` prints the records with references normalised to ids; with no name, the whole index. |
| `ifw vocabulary` | Lists the `features` terms, with their definitions and former names. |
| `ifw plugins` | Lists site plugins. `ifw plugins check <file>` checks an extension schema. |
| `ifw guide` | Prints the author guide. |
| `ifw skills install` | Installs the agent skill as `.claude/skills/ifw/SKILL.md`, a marked block in `AGENTS.md`, or both. |

## How checking works

**Schemas.** Structure comes from the spec's schemas, validated with Ajv. `ifw` reads the four extra keywords the README describes: `errorMessage`, `severity`, `vocabulary` and `formerFields`. Unknown keys are warnings. Two kinds of Ajv noise are dropped. When a value fails, Ajv stops counting the fields around it as evaluated, so they would come back as "unknown"; those are dropped. So are the branch-by-branch failures of an `anyOf`.

**Resolution.** Required fields are checked on the resolved entry, using `$defs/resolved`: `.ifw.yaml` defaults, then the file, then the `versions` key for the recommended version (or the newest known release). An error caused only by a `versions` key says which version it is for.

**Releases.** The releases an entry knows come from the repo's git tags or, with `--online`, from the forge's releases (GitHub, GitLab or Forgejo/Gitea). The tags stand in when the forge has no releases or can't be read. Releases are filtered by `release_tags`; in a repo with more than one entry and no `release_tags`, the entry gets none. These are what `recommended_version` and `versions` keys are matched against, and, with `--online`, what `release_asset` patterns are matched against.

**Rules a schema can't express** are in [src/lib/checks.ts](src/lib/checks.ts):

- **Entries:** hardware references (`hosts`, `works_with` devices, `artifacts[].host`, `requires_stock` keys, `install.requires_hardware`, in every `versions` layer and in `.ifw.yaml` defaults) resolved against the hardware lists, id rules by forge, SPDX expressions, evaluative words, repo paths, `release_asset` off a forge (written in the file or inherited from `.ifw.yaml`), format and mechanism clashes, regions both written and preserved, and `versions` keys (unquoted, overlapping ranges, matching no release, an `install` every artifact overrides). With `--online`, a `release_asset` pattern that matches several assets in a release, including patterns inherited from `.ifw.yaml` defaults.
- **Across a repo:** `info.yaml` and `info.yml` together, a tag claimed by two entries, entries with no `release_tags`, `entries` patterns that match nothing, a default every entry overrides.

**Not checked yet**, because the data doesn't exist or it needs the forge:

- resolving `installed_by` and `works_with` entries against other entries;
- whether a host device offers a mechanism (device records have no mechanisms yet);
- forks that copied an `id`.

## The library: `instrument-firmware/core`

The rules that decide what an author's file means, as functions, so every consumer applies them the same way and `ifw check --resolved` shows what consumers see:

```ts
import { ingest, parseInfo } from 'instrument-firmware/core';

const result = ingest({
  entry: parseInfo('info.yaml', text),
  defaults: [parseInfo('.ifw.yaml', rootDefaults)], // root first, down to the entry's directory
  releases, // the forge's releases (or the repo's tags), as you fetched them
});
// result.entry: what to list, or undefined when result.rejected says why not
// result.dropped / result.warnings: what to report to the author, each with a JSON pointer and a reason
```

| Export | What it does |
| --- | --- |
| `parseInfo(file, text)` | Parses an `info.yaml` or `.ifw.yaml` as the spec says (YAML 1.2, unique keys, capped aliases) |
| `resolveEntry`, `overlay`, `resolveInstall`, `matchVersionKey` | Resolution (spec §2.5) over already-parsed layers |
| `claimReleases`, `defaultRelease`, `matchReleaseAsset` | An entry's releases from a release list (`release_tags`, drafts), the default `recommended_version`, and the asset a `release_asset` picks |
| `computeId`, `idKey`, `parseForge` | The fallback id for a file with none (spec §4.4) |
| `prune(entry)` | Tolerant ingestion (README, Consumer behaviour on errors): `{ entry, rejected, dropped, warnings }` |
| `resolveFiles`, `ingest` | The whole path from parsed files and a release list to what a consumer keeps |
| versions, ranges and globs | `parseVersion`, `compareVersions`, `satisfies`, `globMatch`… (spec §2.6) |

The library never fetches, caches or stores: tokens, rate limits, ETags, robots.txt, crawl schedules, storage and the asset-hash ledger (spec §2.4) stay with the consumer. It reads only this package's own files: the JSON Schemas, the `features` vocabulary and the hardware lists. Hooks cover what needs the repo: `prune(entry, { files })` checks repo paths with the caller's function.

The [conformance fixtures](../../conformance/) pin what `ingest` returns, so consumers in other languages can prove they match.

## Extensions and site plugins

A block is public when it carries a `schema` URL, and is then checked against that schema alone (spec §3.1). A block without one is unsupported and isn't checked, even when `ifw` knows a schema for its namespace; `ifw fix` adds the URL then. A block that restates a core field gets a warning.

A site plugin is a folder with a `plugin.json`, the site's extension schema (an offline copy, keyed by its URL), how to ask the site for a listing, and optionally a `checks` module for rules its schema can't express. The package bundles one: the spec's illustrative `x-examplesite`. A site keeps its own plugin in its own repo, and `IFW_PLUGIN_PATH` points `ifw` at it (a plugin folder, or a folder of them).

## Publishing

The spec has no push step. Sites find a repo by its topic or are given its URL, read the files themselves, and decide how to review them. So `publish` only makes a project findable: it adds the topic, or sends a site a pointer (repo, path, commit, id), never the file.

Both real paths act under the author's GitHub account through `gh`, so they show what they'll do and ask first. Without a terminal they refuse unless `--yes` is passed. `publish` stops when a file has errors, when an entry is a `draft`, or when the file isn't committed and pushed. `IFW_GITHUB_REPO=owner/repo` sends a site's issue to another repo, for testing.

## Entry ids

`ifw init` and `ifw fix` write the id every consumer would compute (spec §4.4). It is computed from the forge host, the repo's numeric id and the entry's directory, and the spec's example id is a test case here. Reading the numeric id means asking the forge, through `gh` or its public API. github.com, gitlab.com and codeberg.org are recognised without asking. Any other host is probed as a self-hosted GitLab or Forgejo/Gitea. With `--offline`, or off a recognised forge, they mint a ULID instead.

## Where this goes beyond or falls short of the spec

- **The hardware lists** are read from `registry/` at the repo root (or the directory `IFW_REGISTRY` names); a packed copy of the package carries its own. Without them, hardware references aren't resolved.
- **The vocabulary isn't seeded.** `ifw` reads it from `vocabulary/features.json` at the repo root (or `IFW_VOCABULARY`) once it exists. Until then `features` takes any kebab-case term, as the schema says.
- **The evaluative-word list** in `data/evaluative.json` is `ifw`'s own heuristic, not part of the spec.
- **Skipped files:** in a directory walk, an `info.yaml` with another project's `schema` is skipped silently, as the spec says. One with no `schema` at all is reported as skipped (info), so an author who forgot the line finds out.
- **`node_modules`** is skipped in the walk as well as dot-directories and submodules.
- **Site requests:** `ifw publish <site>` and the plugin manifest are not in the spec, which expects sites to offer a request form that takes a repo URL.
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
  - `plugins.ts`, `git.ts`, `report.ts` and the rest
- `src/publishers/`: the topic, the site issue and the mock.
- `plugins/examplesite/`: the bundled example site.
- `data/evaluative.json`: the word list.
- `guide/author-guide.md`: the author guide. `skills/ifw/SKILL.md`: the agent skill.
- `examples/`: `firmware/`, `tool/` and `monorepo/` are valid. `invalid/` has deliberate problems.
- `test/`: `pnpm test` runs the tests, and `pnpm typecheck` type-checks source and tests.
- The schemas are read from `../../schemas/`. `pnpm pack` copies them in.
