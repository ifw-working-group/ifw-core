`ifw` writes, checks, fixes and publishes `info.yaml` files. It is the npm package `instrument-firmware`, and needs Node 22 or later.

## Install

```sh
npm install -g instrument-firmware
ifw --version
```

Or run any command without installing it:

```sh
npx instrument-firmware check
```

The package includes a copy of the schemas, the hardware lists and the `features` vocabulary from when it was released. To get hardware and terms added since then, run [`ifw hardware update`](/reference/cli/hardware/#getting-the-newest-lists) and [`ifw vocabulary update`](/reference/cli/vocabulary/#getting-the-newest-terms).

## Commands

<!-- commands -->

Every command prints its options with `--help`. <!-- version -->

## Exit codes

| Code | Means |
|---|---|
| `0` | The command worked. For `ifw check`, this means there are no errors. Warnings and infos alone still give `0`, unless you pass `--strict`. |
| `1` | A check found errors, or the command couldn't do what you asked. The message says why. |

## Network access

`ifw check`, `ifw hardware`, `ifw vocabulary`, `ifw schema` and `ifw guide` work offline. These use the network:

- `ifw init` and `ifw fix` ask the repo's forge (GitHub, for example) for its numeric id, to compute the entry id. `--offline` stops them.
- `ifw init --for <site>` asks that site for its listing of the project, if it offers one.
- `ifw check --online` downloads extension schemas and reads the forge's releases.
- `ifw publish` changes your GitHub repo's topics or opens an issue, through the `gh` CLI. It shows what it will do and asks first. For a site, it also asks the forge for the repo's numeric id when the file has no `id`. `--dry-run` stays offline.
- `ifw hardware update`, `ifw vocabulary update` and `ifw plugins available`, `add` and `update` read releases from GitHub.

## Environment variables

| Variable | What it does |
|---|---|
| `IFW_OFFLINE` | `1` is the same as `--offline` on `ifw init` and `ifw fix`. |
| `IFW_HOME` | Where installed plugins, hardware lists and vocabulary go. Default: `$XDG_DATA_HOME/ifw`, or `~/.local/share/ifw`. |
| `IFW_PLUGIN_PATH` | A plugin folder, or a folder of them, to use without installing, for trying a plugin before it is released. |
| `IFW_PLUGIN_REPO` | `owner/repo` to read releases of plugins, hardware lists and the vocabulary from, instead of `ifw-working-group/ifw-core`. |
| `IFW_GITHUB_REPO` | `owner/repo` that `ifw publish <site>` opens its issue on, instead of the site's. For testing. |
| `IFW_REGISTRY` | A directory of hardware lists to use instead of the bundled or installed ones: one YAML file per record, or a release's `registry.json`. |
| `IFW_VOCABULARY` | A `features` vocabulary file to use instead of the bundled or installed one. |
| `IFW_SCHEMAS` | A directory of the spec's schemas to use instead of the bundled ones. |
| `GITHUB_TOKEN` | Used when reading releases from GitHub. Optional: it raises the rate limit. |
