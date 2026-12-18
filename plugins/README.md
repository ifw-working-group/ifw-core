# Site plugins

This guide is for a site, service or tool that reads `info.yaml` and wants its own fields in authors' files: a catalog, an installer, a platform's program library. It says what a plugin is, when you need one, how to write one, and how it gets reviewed and released.

## Do you need a plugin?

Not to start. Your fields go in an `x-<site>` block in authors' files (spec [§3](../info-yaml-v1.md#3-site-extensions)). Publish a JSON Schema for the block at a versioned https URL, and an author's block that names it is a **public extension**: `ifw check --online` fetches the schema and checks the block against it. A block without a `schema` URL is unsupported and isn't checked at all (spec §3.1). None of this needs anything in this repo.

A plugin is how a site's extension becomes **public knowledge**. You add it here by pull request, and once it is released, authors install it with `ifw plugins add <site>`. Then `ifw`:

- has an offline copy of your schema, so `ifw check` checks the block without `--online`;
- lists your site in `ifw plugins`, and `ifw init --for <site>` writes a commented stub of your block;

and, if your plugin adds them:

- **publish automation**: `ifw publish <site>` asks you to list a project, by opening an issue on your GitHub repo;
- **a seed**: `ifw init --for <site>` starts a new file from the facts in your existing listing of the project;
- **checks**: rules your schema can't express, which `ifw check` runs on your block.

The schema is the part every plugin has; the rest is optional. A plugin with only a schema is a complete plugin.

## What belongs in your block

Only what the author states about the project for your site: opinion, self-assessment, presentation, and features only your site has. For example, a maturity label, which video to feature, a preferred URL slug (spec [§3.2](../info-yaml-v1.md#32-what-an-author-may-write-in-x-site)).

Not in your block:

- **Facts any reader could check** belong in core, so every site reads them the same way (the core test, spec [§1.1](../info-yaml-v1.md#11-the-core-test)). If core is missing one, propose it: open a spec change.
- **A core field restated** with another value for your site. `ifw check` warns about it. Your schema may *narrow* a core field for your own ingestion (a tag limit, say), never widen it (spec §3.1).
- **Your own judgments**: status, risk, quality, curation. You derive those on your side and never ask the author for them (spec [§3.3](../info-yaml-v1.md#33-what-a-site-adds-on-its-own-side-not-in-the-authors-file)).

## Layout

```
plugins/<name>/
  package.json        {"name": "ifw-plugin-<name>", "version": "0.0.0", "private": true}
  plugin.json         the manifest; no version
  x-<name>.v1.json    your extension schema
  checks.mjs          optional
  CHANGELOG.md        written by bumpy at each release
```

- **`<name>`** is your site's short name, in lowercase kebab-case. It is what authors type (`ifw plugins add <name>`, `ifw init --for <name>`), and your namespace is `x-<name>`.
- **`package.json`** makes the plugin its own package, so bumpy versions and releases it apart from the CLI and from other plugins. Start a new plugin at `0.0.0`. Bumpy never releases a `0.0.0`, so your first bump file sets the first real version (`0.1.0` for a `minor`). A plugin added at any other version would be released on the next push to `main`, without a version pull request.
- Files may sit in subfolders. A release lays them out flat, so two files can't share a name.

## `plugin.json`

| Field | | What it is |
|---|---|---|
| `name` | required | `<name>`, the same as the folder. |
| `title` | | Your site's name as people write it. `ifw publish` uses it in messages. |
| `homepage` | | Your site's URL. |
| `description` | | One sentence for `ifw plugins`. |
| `namespace` | | `x-<name>`, the block your schema covers. Needed with `schemas`. |
| `schemas` | | Each public schema URL your block may name, mapped to its file here: `{"https://…/x-<name>/v1.json": "./x-<name>.v1.json"}`. Keep the old majors listed when you add one, so files that still name them keep checking. |
| `ifw` | | The versions of `ifw` your plugin works with, as a range (`">=0.2.0"`). `ifw plugins add` refuses a release outside it. Set it when you use something newer `ifw` versions added. |
| `publish` | | How `ifw publish <name>` asks you to list a project (below). |
| `seed` | | Where you serve your existing listings (below). |
| `checks` | | A module of extra checks (below). |

Leave out `version`. The version is in `package.json`, which bumpy bumps, and the release writes it into `plugin.json`.

### A schema-only plugin

```json
{
  "name": "mysite",
  "title": "My Site",
  "homepage": "https://mysite.example",
  "description": "A library of programs for the My Site platform.",
  "namespace": "x-mysite",
  "schemas": { "https://mysite.example/schema/x-mysite/v1.json": "./x-mysite.v1.json" },
  "ifw": ">=0.2.0"
}
```

### A plugin with everything

```json
{
  "name": "mysite",
  "title": "My Site",
  "homepage": "https://mysite.example",
  "description": "A catalog of firmware for My Site's devices.",
  "namespace": "x-mysite",
  "schemas": { "https://mysite.example/schema/x-mysite/v1.json": "./x-mysite.v1.json" },
  "ifw": ">=0.2.0",
  "publish": { "type": "github-issue", "repo": "mysite/catalog", "labels": ["listing-request"], "title_prefix": "List: " },
  "seed": { "type": "http", "url": "https://mysite.example/seed/{id}.json" },
  "checks": "./checks.mjs"
}
```

## Your extension schema

`ifw plugins check <file>` checks a schema on its own, and the release checks every schema in `schemas` the same way. A public extension schema:

- is JSON Schema 2020-12, with an `$id` that is the https URL it is published at, ending in `/v<major>.json`;
- describes the block itself (`"type": "object"`), and only your block: it names no other `x-` namespace;
- allows the `schema` key, pinned to its own URL (`"schema": {"const": "<the $id>"}`): that key is what makes an author's block public;
- is versioned like core. Adding an optional field is a minor change to the same URL. Removing or renaming one, or changing what a value means, is a new major at a new URL (`/v2.json`), never an edit to the old one (spec §3.1). Publishing it at that URL is up to you; the copy here is the offline one.

`"additionalProperties": false` is a good default, so a typo in an author's block is an error rather than a silently ignored field. [The bundled example](../packages/ifw/plugins/examplesite/x-examplesite.v1.json) shows all of this.

## Publish automation

`publish` says how `ifw publish <name>` asks you to list a project. Publishing is a pointer: `ifw` sends the repository, the path of the file, the commit and the entry id, never the file. You read the file from the repo yourself, so a listing provably comes from the project, and how you review it is your policy (spec §3.4).

- **`github-issue`**: `ifw` opens an issue on your repo, under the author's own GitHub account through `gh`, after showing it and asking. `repo` (`owner/name`) is required; `labels` are added to the issue, and `title_prefix` goes before the project's name in its title.
- **`mock`**: prints what would be sent and sends nothing. For trying a plugin out.

Another way of asking (an API, a form) is a new publisher in `ifw` itself: open an issue first.

## Seeds

A seed lets `ifw init --for <name>` start an author's new file from your existing listing of the project, so claiming a listing doesn't start from nothing. `{"type": "http", "url": "…"}` is fetched once the entry's id is known; the URL may use `{id}`, `{forge}`, `{repo_id}` and `{dir}`. Answer with your listing's core facts, or a 404 when you don't list the project. `ifw` keeps only core facts, never your opinions or your own block, lets what it finds in the repo win, and marks each seeded value for the author to check. The format and the rules are in [the ifw README](../packages/ifw/README.md#seeds-starting-from-a-sites-listing).

## Checks

`checks` is a JavaScript module whose default export `ifw check` calls for each entry whose block passed your schema. It is installed as one file, so bundle it if it imports anything.

```js
// checks.mjs
export default function check({ block, data, namespace, local, doc }) {
  // block: the author's x-<name> block; data: the resolved entry, core fields included;
  // local: true when the repository around the file may be looked at; doc.file: the file's path.
  const findings = [];
  if (block.featured_video !== undefined && !(data.media?.length > block.featured_video)) {
    findings.push({
      severity: 'error', // or 'warning', 'info'
      path: `${namespace}.featured_video`,
      message: 'points past the end of `media`',
      source: namespace,
    });
  }
  return findings; // or a Promise of them
}
```

Use checks for rules a schema can't express, such as one field relating to another or to core. Keep a check to what is in the file and, when `local` is true, the repository around it: it shouldn't fetch anything or change files, so `ifw check` gives the same answer anywhere.

## Trying it

From a checkout of this repo (see [CONTRIBUTING.md](../CONTRIBUTING.md#set-up)):

```sh
export IFW_PLUGIN_PATH=$PWD/plugins/<name>   # use the folder as it is, before any release
pnpm ifw plugins                             # your plugin is listed
pnpm ifw init /tmp/demo --for <name>         # a new file with your block's stub, and your seed if you have one
pnpm ifw check <a repo with your block>      # your schema and checks
pnpm ifw publish <name> --dry-run            # what would be sent (from a repo with an info.yaml)
pnpm ifw plugins pack plugins/<name>         # what the release will be, with the schema checks
```

## Proposing and adding a plugin

1. **Say who you are.** [Open a site plugin issue](https://github.com/ifw-working-group/ifw-core/issues/new?template=site-plugin.yml): the site, the name you'd like, who speaks for it, and a draft of your schema. A plugin claims a name and a namespace, so the Working Group wants to know it is yours (see [GOVERNANCE.md](../GOVERNANCE.md#site-plugins)).
2. **Add the folder** as above, and run `pnpm install` so the lockfile lists the new package.
3. **Add a bump file** for the package: `pnpm bumpy add --packages "ifw-plugin-<name>:minor" --message "…"`. Write the message for authors: what your block lets them say.
4. **Open the pull request**, linked to the issue. CI checks that the plugin packs cleanly, with its schemas, and that its namespace is `x-<name>`.

Later changes are pull requests too, each with a bump file: `patch` for a fix that changes no one's files, `minor` for something new (a field, a seed, a newer schema major added next to the old one), `major` when something stops working (a schema URL dropped from `schemas`, a newer `ifw` required).

## How a plugin is released

Bumpy releases plugins along with the CLI (see [.github/workflows/release.yml](../.github/workflows/release.yml)). Merged bump files collect in the "Versioned release" pull request; when it is merged, each plugin whose version changed gets a GitHub release of this repo:

- tagged and titled `ifw-plugin-<name>@<version>` / `ifw-plugin-<name> v<version>`, so it can't be mistaken for a release of the CLI (`instrument-firmware@…`), which stays the repo's Latest release;
- with the plugin's files as its assets, flat: `plugin.json`, with the version written in, and each file it names.

Authors then see it in `ifw plugins available`, install it with `ifw plugins add <name>`, and get later versions with `ifw plugins update`.
