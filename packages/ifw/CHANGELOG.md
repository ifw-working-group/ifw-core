# Changelog


## 0.1.1
<sub>2026-12-17</sub>

- [#30](https://github.com/ifw-working-group/ifw-core/pull/30)  *(patch)* - `ifw init` shows the IFW logo, as text, before its questions. With `--yes` it doesn't.

## 0.1.0
<sub>2026-12-16</sub>

- [#23](https://github.com/ifw-working-group/ifw-core/pull/23)  *(minor)*
  First release on npm. `npx instrument-firmware check` (or `npm i -g instrument-firmware`, then `ifw`) runs the CLI without a checkout. The package carries its own copy of the JSON Schemas, the hardware lists and the `features` vocabulary, and is licensed MIT (code) and CC0 1.0 (schemas and data).
