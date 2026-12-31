# Site plugins

This guide is for anyone running a site, service or tool that reads `info.yaml` and wants its own fields in authors' files, such as a catalog, an installer or a platform's program library. It covers what a plugin is, when you need one, how to write one, and how it gets reviewed and released.

## Do you need a plugin?

You can start without one. Your fields go in an `x-<site>` block in authors' files (spec [§3](../info-yaml-v1.md#3-site-extensions)). If you publish a JSON Schema for the block at a versioned https URL, any author's block that names that URL is a public extension, and `ifw check --online` fetches the schema and checks the block against it. A block without a `schema` URL is unsupported and isn't checked at all (spec §3.1). You don't need to add anything to this repo for that.

A plugin makes your extension known to everyone who uses `ifw`. You add it here by pull request, and once it is released, authors install it with `ifw plugins add <site>`. Then `ifw`:

- has an offline copy of your schema, so `ifw check` checks the block without `--online`
- lists your site in `ifw plugins`
- writes a commented stub of your block when an author runs `ifw init --for <site>`

A plugin only needs a schema. It can also add any of these:

- publish automation, so that `ifw publish <site>` asks you to list a project by opening an issue on your GitHub repo
- a seed, so that `ifw init --for <site>` starts a new file from the facts in your existing listing of the project
- checks, for rules that your schema can't express, which `ifw check` runs on your block

## What belongs in your block

Your block is for what the author says about the project for your site: opinion, self-assessment, presentation, and features that only your site has. Examples are a maturity label, which video to feature, or a preferred URL slug (spec [§3.2](../info-yaml-v1.md#32-what-an-author-may-write-in-x-site)).

Keep these out of it:

- Facts that any reader could check. These belong in the core fields, so that every site reads them the same way (the core test, spec [§1.1](../info-yaml-v1.md#11-the-core-test)). If the spec has no field for a fact you need, open an issue to propose one.
- A core field with a different value for your site. `ifw check` warns about this. Your schema may narrow a core field for your own use, with a tag limit for example, but it may never widen one (spec §3.1).
- Your own judgments about status, risk, quality or curation. Work those out on your side, and never ask the author for them (spec [§3.3](../info-yaml-v1.md#33-what-a-site-adds-on-its-own-side-not-in-the-authors-file)).

## Layout

```
plugins/<name>/
  package.json        {"name": "ifw-plugin-<name>", "version": "0.0.0", "private": true}
  plugin.json         the manifest; no version
  x-<name>.v1.json    your extension schema
  checks.mjs          optional
  CHANGELOG.md        written by bumpy at each release
```

`<name>` is your site's short name, in lowercase kebab-case. Authors type it in commands (`ifw plugins add <name>`, `ifw init --for <name>`), and your namespace is `x-<name>`.

`package.json` makes the plugin its own package, so that [bumpy](https://github.com/dmno-dev/bumpy), this repo's release tool, can release it separately from the CLI and from other plugins. Start a new plugin at `0.0.0`. Bumpy never releases a `0.0.0`, so your first bump file sets the first real version (`0.1.0` for a `minor`). If you start at any other version, the plugin is released on the next push to `main`, without a version pull request.

Files may sit in subfolders. A release puts them all in one flat folder, so two files can't share a name.

## `plugin.json`

| Field | | What it is |
|---|---|---|
| `name` | required | `<name>`, the same as the folder's. |
| `title` | | Your site's name as people write it. `ifw publish` uses it in messages. |
| `homepage` | | Your site's URL. |
| `description` | | One sentence for `ifw plugins`. |
| `namespace` | | `x-<name>`, the block your schema covers. Needed with `schemas`. |
| `schemas` | | Each public schema URL your block may name, mapped to its file here: `{"https://…/x-<name>/v1.json": "./x-<name>.v1.json"}`. When you add a new major version, keep the old ones listed, so that files that still name them can be checked. |
| `ifw` | | The versions of `ifw` your plugin works with, as a range (`">=0.2.0"`). `ifw plugins add` refuses to install the plugin on a version outside it. Set it if you use something that a newer version of `ifw` added. |
| `publish` | | How `ifw publish <name>` asks you to list a project (below). |
| `seed` | | Where you serve your existing listings (below). |
| `checks` | | A module of extra checks (below). |

Leave out `version`. Bumpy updates the version in `package.json`, and the release copies it into `plugin.json`.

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

`ifw plugins check <file>` checks a schema on its own, and the release checks every schema in `schemas` the same way. A public extension schema must:

- be JSON Schema 2020-12, with an `$id` that is the https URL it is published at, ending in `/v<major>.json`
- describe the block itself (`"type": "object"`) and name no other `x-` namespace
- allow the `schema` key, pinned to its own URL (`"schema": {"const": "<the $id>"}`), because that key is what makes an author's block public

Version the schema the way the core schema is versioned (spec §3.1). You can add an optional field without changing the URL. If you remove or rename a field, or change what a value means, publish a new major version at a new URL (`/v2.json`) and leave the old one as it is. You publish the schema at its URL yourself. The copy in this repo is only for offline use.

`"additionalProperties": false` is a good default, because a typo in an author's block is then reported as an error. Without it, the misspelled field is silently ignored. [The bundled example](../packages/ifw/plugins/examplesite/x-examplesite.v1.json) shows all of this.

## Publish automation

`publish` says how `ifw publish <name>` asks you to list a project. `ifw` sends only the repository, the path of the file, the commit and the entry id. You then read the file from the repo yourself, which proves that the listing comes from the project. How you review it is up to you (spec §3.4).

`type` can be one of these:

- `github-issue` opens an issue on your repo through `gh`, under the author's own GitHub account. `ifw` shows the author the issue and asks first. `repo` (`owner/name`) is required. `labels` are added to the issue, and `title_prefix` goes before the project's name in its title.
- `mock` prints what would be sent and sends nothing, so you can try a plugin out.

If you want to be asked some other way, such as through an API or a form, that needs a new publisher in `ifw` itself. Open an issue first.

## Seeds

If you already list a project, a seed lets its author start a new file from your listing with `ifw init --for <name>`.

With `{"type": "http", "url": "…"}`, `ifw` fetches the URL once it knows the entry's id. The URL may use `{id}`, `{forge}`, `{repo_id}` and `{dir}`. Respond with your listing's core facts, or with a 404 if you don't list the project.

`ifw` keeps only core facts from the response, and drops opinions and your own block. If a value disagrees with what it finds in the repo, it uses the repo's. It marks each value it takes from you for the author to check. [The ifw README](../packages/ifw/README.md#seeds-starting-from-a-sites-listing) has the format and the full rules.

## Checks

`checks` is a JavaScript module whose default export `ifw check` calls for each entry whose block passed your schema. It is installed as a single file, so if it imports anything, bundle it first.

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

Use checks for rules that a schema can't express, such as how one field relates to another or to a core field. A check should look only at the file and, when `local` is true, the repository around it. It shouldn't fetch anything or change any files, so that `ifw check` gives the same answer everywhere.

## Try your plugin

From a checkout of this repo (see [CONTRIBUTING.md](../CONTRIBUTING.md#set-up)):

```sh
export IFW_PLUGIN_PATH=$PWD/plugins/<name>   # use the folder as it is, before any release
pnpm ifw plugins                             # your plugin is listed
pnpm ifw init /tmp/demo --for <name>         # a new file with your block's stub, and your seed if you have one
pnpm ifw check <a repo with your block>      # your schema and checks
pnpm ifw publish <name> --dry-run            # what would be sent (from a repo with an info.yaml)
pnpm ifw plugins pack plugins/<name>         # what the release will be, with the schema checks
```

## Propose and add a plugin

1. [Open a site plugin issue](https://github.com/ifw-working-group/ifw-core/issues/new?template=site-plugin.yml) with the site, the name you'd like, who speaks for the site, and a draft of your schema. A plugin claims a name and a namespace, so the Working Group needs to know that the site is yours (see [GOVERNANCE.md](../GOVERNANCE.md#site-plugins)).
2. Add the folder as described above, and run `pnpm install` so that the lockfile lists the new package.
3. Add a bump file for the package with `pnpm bumpy add --packages "ifw-plugin-<name>:minor" --message "…"`. Write the message for authors, and tell them what your block lets them say.
4. Open a pull request and link it to the issue. CI checks that the plugin and its schemas pack cleanly, and that its namespace is `x-<name>`.

Later changes are also pull requests, each with a bump file:

- `patch` for a fix that doesn't affect anyone's files
- `minor` for something new, such as a field, a seed, or a new major version of the schema next to the old one
- `major` when something stops working, such as when you drop a schema URL from `schemas` or require a newer `ifw`

## How a plugin is released

Bumpy releases plugins along with the CLI (see [.github/workflows/release.yml](../.github/workflows/release.yml)). Merged bump files collect in the "Versioned release" pull request. When that is merged, each plugin whose version changed gets a GitHub release in this repo.

The release is tagged `ifw-plugin-<name>@<version>` and titled `ifw-plugin-<name> v<version>`, so that nobody mistakes it for a release of the CLI (`instrument-firmware@…`). The CLI's release stays the repo's Latest. The plugin's files are attached to the release: `plugin.json`, with the version written in, and each file it names.

Authors then see the plugin in `ifw plugins available`, install it with `ifw plugins add <name>`, and get later versions with `ifw plugins update`.
