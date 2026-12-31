# Changelog







## 0.4.1
<sub>2026-12-31</sub>

- [#52](https://github.com/ifw-working-group/ifw-core/pull/52)  *(patch)*
  `ifw init` recognizes a license by its own title instead of any license its text mentions. GPL-3.0 and MPL-2.0 are no longer taken for AGPL-3.0, GPL-2.0 is recognized, and the license text can follow a preamble. A plain slug in `works_with` now gets one error that shows what to write, such as `- device: korg-nts-1`, and `ifw fix` makes that change for hardware in the lists.

## 0.4.0
<sub>2026-12-31</sub>

- [#50](https://github.com/ifw-working-group/ifw-core/pull/50)  *(minor)*
  Removes `ifw guide`. The author guide is no longer part of the package: read it at https://ifw-wg.org/guides/writing-info-yaml/. The skill that `ifw skills install` adds now sends coding agents there. If you have it installed, run `ifw skills install --force` to update it.

## 0.3.0
<sub>2026-12-30</sub>

- [#44](https://github.com/ifw-working-group/ifw-core/pull/44)  *(minor)*
  `ifw publish <site>` checks for an open request for the same entry, not the same repository, so each project in a monorepo can be sent. The issue now gives the entry id even when the file doesn't pin one.
- [#49](https://github.com/ifw-working-group/ifw-core/pull/49)  *(minor)*
  New `features` terms no longer wait for a release of `ifw`. The vocabulary has releases of its own, and `ifw vocabulary update` installs the newest one this `ifw` can read, checked against GitHub's SHA-256. The package still carries a copy, and whichever is newer is used. `ifw vocabulary` says which version it lists. `instrument-firmware/core` always reads the package's own copy, unless given another: `prune(entry, { vocabulary: loadVocabulary(folder) })`.
- [#47](https://github.com/ifw-working-group/ifw-core/pull/47)  *(minor)*
  New devices and corrections to the hardware lists no longer wait for a release of `ifw`. The lists have releases of their own, and `ifw hardware update` installs the newest into `~/.local/share/ifw/registry/` (`IFW_HOME` moves it), checked against GitHub's SHA-256. The package still carries a copy, so `ifw` works offline and with nothing installed; whichever copy is newer is used. `instrument-firmware/core` always reads the package's own copy, unless given another: `loadRegistry` also reads a folder holding a release's `registry.json`.

## 0.2.1
<sub>2026-12-29</sub>

- [#40](https://github.com/ifw-working-group/ifw-core/pull/40)  *(patch)*
  Records other names that devices are sold under (`sold_as`): rebrands of the M-VAVE FM-1, SMK-37 Pro, Tank-G, Tank-B, Blackbox, Pocket AMP and SMC-PAD Pocket, the Casio SK-1, VZ-1 and VZ-10M, and the Atari 2600. Adds the EROK MKE-P37 and Donner Starrykey-37 Play.

## 0.2.0
<sub>2026-12-29</sub>

- [#34](https://github.com/ifw-working-group/ifw-core/pull/34)  *(minor)*
  The spec's schemas move from the placeholder host `instrument-firmware.example` to `https://schema.ifw-wg.org/`. `ifw init` and `ifw fix` write the new URLs (`https://schema.ifw-wg.org/info/v1.json`), and the bundled schemas and hardware lists use them.

  Files written by earlier versions keep working: `ifw check` reads a `schema` on the placeholder host as the same schema, with an info, and the hardware lists accept it. Run `ifw fix` to move a file over; it rewrites `schema` and the `yaml-language-server` comment. Crawlers that search code for `instrument-firmware.example/info/v1.json` should search for `schema.ifw-wg.org/info/v1.json` as well.

  `IFW_SCHEMAS` names another schemas directory.
- [#26](https://github.com/ifw-working-group/ifw-core/pull/26)  *(minor)*
  Site plugins are released from ifw-core on their own version lines, apart from `ifw`, as GitHub releases tagged `ifw-plugin-<name>@<version>`, and installed by name:

  - `ifw plugins available` lists the released plugins; `ifw plugins add <name>[@<version>]` installs one into `~/.local/share/ifw/plugins/` (`IFW_HOME` moves it), checking each file against GitHub's SHA-256; `ifw plugins update` and `ifw plugins remove` manage them. `ifw plugins` says where each plugin came from.
  - `plugin.json` may give `ifw`, the range of `ifw` versions the plugin works with; `add` refuses a release outside it.
  - `ifw plugins pack` lays a plugin folder out as its release, with the version from its package.json.
  - Plugins load bundled, then installed, then from `IFW_PLUGIN_PATH`, which still wins for a plugin being worked on.
- [#26](https://github.com/ifw-working-group/ifw-core/pull/26)  *(minor)*
  A site plugin can offer a seed: the site's existing listing of a project. `ifw init --for <site>` starts the new `info.yaml` from it, keeping only core facts (never `x-` blocks, `hosts[].tested`, `project_status`, `deprecated`, `version_status`, `draft`, `listing` or `releases`), letting what `init` finds in the repo win, and marking each seeded value `# from <site>: check`. Plain `ifw init` contacts no site, and `--offline` asks none.
- [#38](https://github.com/ifw-working-group/ifw-core/pull/38)  *(minor)*
  The hardware lists use `sold_as` instead of `rebadge_of` for one product sold under several brands (spec §5). The main device lists the other names, each with a source, and a name only needs its own record when a project builds or tests for it separately. It makes no promise about firmware: naming a device in `hosts` no longer covers the same product under other brands, so list each one your firmware runs on. `ifw hardware` finds a device by any name it is sold under, and `ifw check` names the main device when `hosts` has a rebrand with no record.
-  *(minor)*
  `instrument-firmware/core` is a library of the rules every consumer of `info.yaml` applies: parsing, resolution, releases, fallback ids and tolerant ingestion. `ingest` takes the parsed files and the forge's releases, and returns the entry to list with what was dropped and why, why the file is rejected, or `optedOut` when the author says `listing: none`. It never fetches. Only `./core` and `./package.json` can be imported from the package.

  `ifw check --resolved` also prints what consumers drop from each entry, or why they reject or don't list it. A field that can't vary by version is now ignored in a `versions` key, as well as being an error.
-  *(minor)*
  Authors can list versions by hand in `releases` when the forge has no releases or tags for a project, such as a folder in a monorepo or a project with no forge (spec §2.4, §4.3). Each has a `version` and an optional `date`. Where the forge has a version, the forge wins; an older hand-written one is kept as history, and `ifw check` reports a newer one as not released yet. A `release_asset` on a hand-written version is an error. `ifw fix` quotes `releases` versions.

  The default `recommended_version` is now the newest release that isn't a pre-release: one the forge flags, or a version like `2.0.0-beta.1`. It was the newest release of any kind. When every release is a pre-release, it is still the newest.
- [#32](https://github.com/ifw-working-group/ifw-core/pull/32)  *(patch)*
  Adds 58 devices, 20 manufacturers and the M5Stack Stamp-S3A platform to the hardware lists, including the Cardputer v1.1 and Cardputer-Adv, the Music Thing 8mu and the Fishman TriplePlay.
- [#37](https://github.com/ifw-working-group/ifw-core/pull/37)  *(patch)*
  Authors can ask every site not to list a project with `listing: none` (spec §4.6). An `info.yaml` with only `schema` and `listing: none` is valid, and a `.ifw.yaml` can set it in `defaults` for every entry below. `ifw check` asks for nothing else on such an entry, and warns when a `.ifw.yaml` sets it with no entry below. `ifw publish` refuses to publish it. `listing` can't be set under `versions`.

## 0.1.1
<sub>2026-12-17</sub>

- [#30](https://github.com/ifw-working-group/ifw-core/pull/30)  *(patch)* - `ifw init` shows the IFW logo, as text, before its questions. With `--yes` it doesn't.

## 0.1.0
<sub>2026-12-16</sub>

- [#23](https://github.com/ifw-working-group/ifw-core/pull/23)  *(minor)*
  First release on npm. `npx instrument-firmware check` (or `npm i -g instrument-firmware`, then `ifw`) runs the CLI without a checkout. The package carries its own copy of the JSON Schemas, the hardware lists and the `features` vocabulary, and is licensed MIT (code) and CC0 1.0 (schemas and data).
