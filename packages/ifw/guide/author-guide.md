# Writing an info.yaml

`info.yaml` sits in a firmware or tool repo and says what the project is. Catalog sites, installers and other tools read it, so you describe the project once instead of once per site.

This guide is for authors and for coding agents. It follows the draft spec in this repo ([info-yaml-v1.md](../../../info-yaml-v1.md)), which is still changing, and the spec wins where they differ. Field names and allowed values are not repeated here: read them from `ifw schema`.

## The steps

1. `ifw init` writes `info.yaml` from what the repo already says (name, licence, author) and pins an entry `id`.
2. Fill in the `TODO` lines.
3. `ifw check` reports problems with the line they are on. `ifw fix` makes the changes that have one right answer.
4. Repeat step 3 until there are no errors. Read the warnings: most are worth acting on.
5. Commit and push the file.
6. `ifw publish` makes the repo findable by adding the `instrument-firmware` topic. `ifw publish <site>` asks one site directly.

## Facts only

Top-level fields hold facts: things anyone reading the repo would write the same way, checkable against the code, the releases or the hardware. Opinions and self-assessments go in a site's `x-<site>` block, or nowhere.

| Write this (a fact) | Not this (a judgment) |
| --- | --- |
| "Replaces the stock OS with a four-voice wavetable engine." | "The best wavetable engine for the NTS-1." |
| `install: { writes: [bootloader] }` | "can brick your device" |
| `tested: [{ version: "1.3.0", result: works, on: hardware }]` | "stable", "works great" |
| `features: [midi-clock]` | `tags: [essential]` |
| `deprecated: true` | "abandoned" |

`summary`, `description` and `tags` describe what the project does or has. They do not say how good it is, who it is for, or how finished it is. Your own word on the state of the project can go in `project_status` (for example `Maintenance mode`), which sites show as yours. A readiness label such as "beta" belongs in a site's `x-<site>` block.

## What you do not write

Consumers read these from the repo and its forge, so writing them by hand only lets them go stale:

- the repo URL (`source` is only for code that lives in another repo)
- release dates, release history and "last updated", when the forge has releases or tags for the project (see `releases` below for when it doesn't)
- whether the project is active, dormant or archived
- a risk level: write the `install` facts, and each site works out its own level
- who the project is for
- release asset hashes: consumers hash each asset themselves

## Fields people get wrong

- `kind`: `firmware` runs on the device. `tool` supports a device from somewhere else (a computer, a phone, a web page).
- `hosts`: what the entry runs on, by its slug in the shared hardware lists: a device, a family (every member) or a platform. A platform covers only itself (the bare module or board), unless it is an open design such as Ornament & Crime, which covers every build of it. Find slugs with `ifw hardware <name>`. Firmware needs it. A tool lists here only boards it runs on as firmware itself. Do not invent a slug: if the hardware is missing, get the newest lists with `ifw hardware update`, and if it still is, ask for it on the spec repo. A hardware revision (an MK II) is a device of its own. List the device you first wrote for first.
- `works_with`: devices or entries it works with but doesn't run on: the device an editor is for, a controller a firmware supports, a firmware's companion editor. Each item is `{ device: … }` or `{ entry: ent_… }`.
- `features` and `tags`: `features` takes only the terms `ifw vocabulary` lists spelled exactly (`ifw check` suggests the nearest term for a misspelling; `ifw vocabulary update` gets the newest terms), and everything else is a tag. Don't repeat in either what another field says: where it runs (`runtime`), what it is (`tool_role`, `firmware_type`), what it runs on (`hosts`) or what it is written in (`built_with`).
- Versions are strings, in quotes: `"1.3"`, not `1.3`. That includes `versions` keys, `requires_stock` and `tested` versions. `ifw fix` quotes them.
- `recommended_version`: leave it out to recommend the newest release that isn't a pre-release (one the forge flags, or a version like `2.0.0-beta.1`).
- `releases`: only when the forge has no releases or tags for the project, such as a folder in a monorepo or a project with no forge. List each version, newest first, with an optional `date` (`YYYY-MM-DD`). Files stay in `artifacts`: a `release_asset` can't match a version that is only written here, so use `file`, or `url` with `sha256`. Once the forge has releases, it wins; a newer version written here shows as not released yet until the forge has it.
- `versions`: per-version overrides, keyed by an exact version or a range (`"<1.2"`). Lists replace, so to change one version's files, give that version its own `artifacts`.
- `id`: written by `ifw init` or `ifw fix`. Never edit it, and do not copy it into a fork.
- `install`: only what the project's own documentation supports. `writes` lists every region an install overwrites, and `preserves` what is documented to stay. If you don't know, use `writes: [unknown]` or leave it out.
- `artifacts`: each is one way to get it: a `file` in the repo, a `release_asset` pattern, a `url` (a download needs a `sha256`), several `parts`, or none for `method: patch-your-own`.
- `hosts[].tested`: only what you ran yourself. Reports from other people are not yours to state.

## Site blocks

A site can read extra fields from its own `x-<site>` block. A block that carries a `schema` URL is a public extension and is checked against that schema. A block without one is unsupported: nothing checks it, and its owner can change what it means at any time. A block can't restate a core field with a different value for one site. `ifw plugins` lists the sites `ifw` knows, and `ifw plugins available` the plugins you can install: `ifw plugins add <site>` installs one. `ifw init --for <site>` then adds a commented stub of the site's block.

If a site already lists your project, `ifw init --for <site>` can start from its listing (a seed), when the site offers one. You get only its facts: never its own block, its opinions or anything only you can state, such as `tested`, `project_status` or `deprecated`. What the repo says wins over the site. Each value taken from the site is marked `# from <site>: check`: check it against the project, then delete the mark. The site's own description of the project is a comment next to `summary`, for reference; write the summary yourself.

## Not wanting to be listed

To ask every site not to list a project, put an `info.yaml` in its repo with only this in it:

```yaml
schema: https://schema.ifw-wg.org/info/v1.json
listing: none
```

Nothing else is needed. Sites that follow the spec don't list the project, and take down a listing they already have. In a `.ifw.yaml`'s `defaults`, it covers every entry below, but each project still needs its own `info.yaml` (`schema` is enough): a `.ifw.yaml` alone asks for nothing. It is a request, not a lock: sites that don't follow the spec won't see it, so you may still need to ask some sites directly.

## Monorepos

Put one `info.yaml` in each project folder; each folder is one entry. A `.ifw.yaml` holds defaults every entry below it inherits (`kind`, `authors`, `license`, `hosts`…), and at the repo root it may list `entries`, the folders to look in. Give each entry a `release_tags` pattern such as `"reverb-v*"`, so it gets only its own releases. `ifw check --resolved` shows each entry as consumers see it, after defaults and `versions` are applied.
