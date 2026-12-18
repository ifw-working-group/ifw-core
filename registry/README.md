# Hardware lists

The manufacturers (`mfr_`), devices (`dev_`), families (`fam_`) and platforms (`plt_`) that `hosts` and `works_with` in `info.yaml` resolve against. One YAML file per record, named after its slug. The rules are in the spec, [§5](../info-yaml-v1.md#5-hardware-lists); governance is in [GOVERNANCE.md](../GOVERNANCE.md#hardware-lists).

- **Add a record:** `pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>"`, fill in the fields, list the pages that back them in `sources`, then `pnpm test`.
- **Search:** `ifw hardware <name>`; `ifw hardware --json` prints every record with references normalised to ids.
- **Read them over HTTP:** `https://schema.ifw-wg.org/registry/<manufacturers|devices|families|platforms>.json`, one JSON array per type of the records as written, sorted by slug ([schemas/README.md](../schemas/README.md#where-theyre-published)).

## Sources

Every record cites the pages that back its facts in `sources`: the maker's own product, documentation or about pages wherever they exist, and otherwise neutral references (chip datasheets, official SDK and firmware repositories, standards bodies' registries such as the MIDI Association's SysEx ID table, Wikidata, Wikipedia, dated press coverage). Records don't cite the catalogs and sites that consume these lists, so the lists stay neutral between them.

These lists are the reference for the sites that read them: where a site's own catalog names hardware differently, the site follows. A site's earlier slugs may be kept as aliases so its existing pages keep resolving.

## Where the data came from

- The first 50 records were written for this repo.
- The initial set of manufacturers and devices was seeded from the [altstrument](https://altstrument.org) catalog (data licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) on 2026-12-14, then changed: only identity was kept (names, makers, product links); pages covering several products were split into one device per product; families were added only where the products run the same build; catalog-only pages were left out. Every record has since been re-sourced from first-party or neutral pages. altstrument's maintainers release the seeded data under this repo's CC0 1.0 licence.
- Later fields (platforms, USB ids, status, form, categories, release years, series, cross-references) were researched per record from the sources each cites.
