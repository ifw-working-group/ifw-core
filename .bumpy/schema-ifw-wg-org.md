---
'instrument-firmware': minor
---

The spec's schemas move from the placeholder host `instrument-firmware.example` to `https://schema.ifw-wg.org/`. `ifw init` and `ifw fix` write the new URLs (`https://schema.ifw-wg.org/info/v1.json`), and the bundled schemas and hardware lists use them.

Files written by earlier versions keep working: `ifw check` reads a `schema` on the placeholder host as the same schema, with an info, and the hardware lists accept it. Run `ifw fix` to move a file over; it rewrites `schema` and the `yaml-language-server` comment. Crawlers that search code for `instrument-firmware.example/info/v1.json` should search for `schema.ifw-wg.org/info/v1.json` as well.

`IFW_SCHEMAS` names another schemas directory.
