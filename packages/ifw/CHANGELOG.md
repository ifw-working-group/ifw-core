# Changelog



## 0.2.0
<sub>2026-12-18</sub>

- [#34](https://github.com/ifw-working-group/ifw-core/pull/34)  *(minor)*
  The spec's schemas move from the placeholder host `instrument-firmware.example` to `https://schema.ifw-wg.org/`. `ifw init` and `ifw fix` write the new URLs (`https://schema.ifw-wg.org/info/v1.json`), and the bundled schemas and hardware lists use them.

  Files written by earlier versions keep working: `ifw check` reads a `schema` on the placeholder host as the same schema, with an info, and the hardware lists accept it. Run `ifw fix` to move a file over; it rewrites `schema` and the `yaml-language-server` comment. Crawlers that search code for `instrument-firmware.example/info/v1.json` should search for `schema.ifw-wg.org/info/v1.json` as well.

  `IFW_SCHEMAS` names another schemas directory.
- [#32](https://github.com/ifw-working-group/ifw-core/pull/32)  *(patch)*
  Adds 58 devices, 20 manufacturers and the M5Stack Stamp-S3A platform to the hardware lists, including the Cardputer v1.1 and Cardputer-Adv, the Music Thing 8mu and the Fishman TriplePlay.

## 0.1.1
<sub>2026-12-17</sub>

- [#30](https://github.com/ifw-working-group/ifw-core/pull/30)  *(patch)* - `ifw init` shows the IFW logo, as text, before its questions. With `--yes` it doesn't.

## 0.1.0
<sub>2026-12-16</sub>

- [#23](https://github.com/ifw-working-group/ifw-core/pull/23)  *(minor)*
  First release on npm. `npx instrument-firmware check` (or `npm i -g instrument-firmware`, then `ifw`) runs the CLI without a checkout. The package carries its own copy of the JSON Schemas, the hardware lists and the `features` vocabulary, and is licensed MIT (code) and CC0 1.0 (schemas and data).
