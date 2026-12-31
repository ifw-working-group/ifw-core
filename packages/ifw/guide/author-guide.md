# Writing an info.yaml

`info.yaml` is a file in a firmware or tool repo that says what the project is. Catalog sites, installers and other tools read it from there, so you only have to describe the project once. Each file describes one project, which the spec calls an entry.

This guide is for authors and for coding agents. It follows the draft spec in this repo ([info-yaml-v1.md](../../../info-yaml-v1.md)), which is still changing. If the two differ, follow the spec. Field names and allowed values aren't repeated here, so read them from `ifw schema`.

## The steps

1. Run `ifw init`. It writes `info.yaml` from what the repo already says (name, license, author) and pins an entry `id`.
2. Fill in the `TODO` lines.
3. Run `ifw check` to see each problem with its line number, and `ifw fix` to correct the ones that have only one possible fix.
4. Repeat step 3 until there are no errors. Read the warnings too, because most are worth acting on.
5. Commit and push the file.
6. Run `ifw publish` to help sites find the repo. It adds the `instrument-firmware` topic. To ask one site directly, run `ifw publish <site>`.

## Facts only

Top-level fields are for facts that anyone reading the repo would write the same way, and that can be checked against the code, the releases or the hardware. If you want to include an opinion or your own assessment, it can go in a site's `x-<site>` block. Otherwise, leave it out.

| Write this (a fact) | Not this (a judgment) |
| --- | --- |
| "Replaces the stock OS with a four-voice wavetable engine." | "The best wavetable engine for the NTS-1." |
| `install: { writes: [bootloader] }` | "can brick your device" |
| `tested: [{ version: "1.3.0", result: works, on: hardware }]` | "stable", "works great" |
| `features: [midi-clock]` | `tags: [essential]` |
| `deprecated: true` | "abandoned" |

Use `summary`, `description` and `tags` to describe what the project does or has. Leave out how good it is, who it's for and how finished it is. To say something about the state of the project, use `project_status` (for example `Maintenance mode`), which sites show as your own statement. A readiness label such as "beta" belongs in a site's `x-<site>` block.

## What to leave out

Sites get these from the repo and its forge (GitHub, for example) or work them out themselves, and a copy in the file would only go out of date:

- the repo URL (`source` is only for code that lives in another repo)
- release dates, release history and "last updated", when the forge has releases or tags for the project (see `releases` below for when it doesn't)
- whether the project is active, dormant or archived
- a risk level, which each site works out from your `install` facts
- who the project is for
- hashes of release assets

## Fields people get wrong

- `kind`: use `firmware` for something that runs on the device, and `tool` for something that supports a device from somewhere else, such as a computer, a phone or a web page.
- `hosts`: list what the entry runs on, by slug (its short name in the shared hardware lists). Firmware needs this field. For a tool, list only boards that the tool itself runs on as firmware.
  - A slug can name a device, a family or a platform. A family covers every member. A platform covers only itself (the bare module or board), unless it is an open design such as Ornament & Crime, which covers every build of it.
  - A hardware revision, such as an MK II, is a device of its own. List each one that the entry runs on, starting with the device you first wrote for.
  - Find slugs with `ifw hardware <name>`, and don't make one up. If the hardware is missing, run `ifw hardware update` to get the newest lists. If it still isn't there, ask for it on the spec repo.
- `works_with`: list devices or entries that it works with but doesn't run on, such as the device an editor is for, a controller that a firmware supports, or a firmware's companion editor. Each item is `{ device: … }` or `{ entry: ent_… }`.
- `features` and `tags`: `features` takes only the terms that `ifw vocabulary` lists, spelled exactly, and everything else is a tag. `ifw check` suggests the nearest term for a misspelling, and `ifw vocabulary update` gets the newest terms. Don't use either field to repeat where the project runs (`runtime`), what it is (`tool_role`, `firmware_type`), what it runs on (`hosts`) or what it's written in (`built_with`).
- Versions are strings, so put them in quotes: `"1.3"`, not `1.3`. That includes `versions` keys, `requires_stock` and `tested` versions. `ifw fix` adds the quotes for you.
- `recommended_version`: leave it out to recommend the newest release that isn't a pre-release. A pre-release is one that the forge flags, or a version like `2.0.0-beta.1`.
- `releases`: use this only when the forge has no releases or tags for the project, such as a folder in a monorepo or a project with no forge.
  - List each version, newest first, with an optional `date` (`YYYY-MM-DD`).
  - Files stay in `artifacts`. A `release_asset` can't match a version that is only written here, so use `file`, or `url` with `sha256`.
  - Once the forge has releases, sites use those. A newer version written here shows as not released yet until the forge has it too.
- `versions`: use this to override fields for some versions, keyed by an exact version or a range (`"<1.2"`). A list here replaces the whole list, so to change one version's files, give that version its own `artifacts`.
- `id`: `ifw init` or `ifw fix` writes this. Never edit it, and don't copy it into a fork.
- `install`: include only what the project's own documentation supports. `writes` lists every region that an install overwrites, and `preserves` lists what is documented to stay. If you don't know what it writes, use `writes: [unknown]` or leave it out.
- `artifacts`: each item is one way to get the project. It can be a `file` in the repo, a `release_asset` pattern, a `url` (a download needs a `sha256`) or several `parts`. With `method: patch-your-own`, it needs none of these.
- `hosts[].tested`: include only what you ran yourself, and leave out reports from other people.

## Site blocks

A site can read extra fields from its own `x-<site>` block. If the block has a `schema` URL, it is a public extension and is checked against that schema. A block without one is unsupported, which means that nothing checks it and its owner can change what it means at any time. A block can't restate a core field with a different value for one site.

`ifw plugins` lists the sites that `ifw` knows, and `ifw plugins available` lists the plugins you can install. After you install one with `ifw plugins add <site>`, `ifw init --for <site>` adds a commented stub of the site's block.

If a site already lists your project and offers its listing as a starting point (a seed), `ifw init --for <site>` can fill in facts from it. A seed never includes the site's own block, its opinions or anything only you can state, such as `tested`, `project_status` or `deprecated`. If the site and the repo disagree, `ifw` keeps what the repo says.

Each value taken from the site is marked `# from <site>: check`. Check it against the project, then delete the mark. The site's own description of the project is added as a comment next to `summary` for reference, but write the summary yourself.

## Opt out of listings

To ask every site not to list a project, put an `info.yaml` in its repo with only this in it:

```yaml
schema: https://schema.ifw-wg.org/info/v1.json
listing: none
```

Sites that follow the spec won't list the project, and will take down a listing they already have. Sites that don't follow it won't see the request, so you may still need to ask some of them directly.

To cover several projects in one repo, put `listing: none` in the `defaults` of a `.ifw.yaml`. It applies to every entry below that file, but each project still needs its own `info.yaml`, even if `schema` is all it contains. A `.ifw.yaml` on its own doesn't make the request.

## Monorepos

Put an `info.yaml` in each project's folder, and each folder is then one entry. A `.ifw.yaml` can hold defaults (`kind`, `authors`, `license`, `hosts`…) that every entry below it inherits. At the repo root, it may also list `entries`, the folders to look in.

Give each entry a `release_tags` pattern such as `"reverb-v*"`, so that it gets only its own releases. To see each entry as sites do, with defaults and `versions` applied, run `ifw check --resolved`.
