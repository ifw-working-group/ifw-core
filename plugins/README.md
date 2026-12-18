# Site plugins

A site's `x-<site>` block works without anything here. An author can write one with a `schema` URL, and `ifw check --online` fetches that schema and checks the block against it (spec §3.1). Adding a plugin here, by pull request, is what makes the extension public knowledge. `ifw` then has an offline copy of the schema, lists the site, and can do what the plugin adds:

- **the schema extension**, which every plugin has: the site's public schema for its block, keyed by its URL;
- **publish automation**: how `ifw publish <site>` asks the site for a listing;
- **a seed**: where the site serves its existing listing of a project, for `ifw init --for <site>`;
- **checks**: a module for rules the schema can't express, which `ifw check` runs.

Each plugin is released on its own version line, apart from the CLI. A new schema version or seed URL doesn't wait for an `ifw` release, and an `ifw` release doesn't touch the plugins.

## Layout

```
plugins/<name>/
  package.json        { "name": "ifw-plugin-<name>", "version": "0.1.0", "private": true }
  plugin.json         the manifest, without a version
  x-<name>.v1.json    the extension schema (any path; files may sit in subfolders)
  CHANGELOG.md        written by bumpy
```

`plugin.json` is described in [packages/ifw/README.md](../packages/ifw/README.md#extensions-and-site-plugins). It leaves out `version`: the version is the package's, which bumpy bumps. It may give `ifw`, the range of CLI versions the plugin works with (`">=0.2.0"`), and `ifw plugins add` refuses a release that this `ifw` can't use. A `checks` module is installed as one file, so bundle it if it imports anything.

`ifw plugins pack plugins/<name>` lays the plugin out as its release, and checks its schemas as `ifw plugins check` does. It is what the release runs, so run it before opening the pull request. `IFW_PLUGIN_PATH=plugins/<name>` makes `ifw` use the folder as it is, to try the plugin before it is released.

## Adding or changing a plugin

1. Add or change the folder. For a new plugin, run `pnpm install` so the lockfile lists the package.
2. Add a bump file for `ifw-plugin-<name>` (`pnpm bumpy add`), as for any change to a package: the CI check asks for one.
3. Open the pull request. Changing a schema's meaning is a new schema URL (`/v2.json`), not an edit to the old one (spec §3.1).

## How a plugin is released

Bumpy releases plugins with the CLI (see [.github/workflows/release.yml](../.github/workflows/release.yml)). When the "Versioned release" pull request is merged, each plugin whose version changed gets a GitHub release of this repo:

- tagged and titled `ifw-plugin-<name>@<version>` / `ifw-plugin-<name> v<version>`, so it can't be mistaken for a release of the CLI (`instrument-firmware@…`), which stays the repo's Latest release;
- with the plugin's files as its assets, flat: `plugin.json`, with the version written in, and each file it names.

Authors then run `ifw plugins available` to see what has been released, and `ifw plugins add <name>` to install it. `ifw plugins update` moves to newer releases.
