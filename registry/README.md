# Hardware lists

The manufacturers (`mfr_`), devices (`dev_`), families (`fam_`) and platforms (`plt_`) that `hosts` and `works_with` in `info.yaml` resolve against. One YAML file per record, named after its slug. The rules are in the spec, [§5](../info-yaml-v1.md#5-hardware-lists); governance is in the [README](../README.md#hardware-lists).

- **Add a record:** `pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>"`, fill in the fields, list the pages that back them in `sources`, then `pnpm test`.
- **Search:** `ifw hardware <name>`; `ifw hardware --json` prints every record with references normalised to ids.

## Where the data came from

- The first 50 records were written for this repo, each fact checked against the pages in its `sources`.
- Most manufacturers and devices were imported from the [altstrument](https://altstrument.org) catalog on 2026-12-14. Its catalog data is licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Each imported record lists its altstrument page in `sources`. The data was changed on import:
  - only identity was kept: names, manufacturers, product links, and the platform where altstrument names one exact chip or board;
  - pages that cover several products (for example "MPC Live / Live II / X / One / Key 61") were split into one device per product;
  - families were added only where the page says the products run the same build;
  - altstrument's catalog-only pages (cross-device tool groups, PortMaster-compatible handhelds) were left out, and "FV-1 based pedals" became the `spin-fv-1` platform.
- These lists are authoritative over altstrument: where the two disagree, altstrument follows. Altstrument's slugs that differ from these are kept as aliases.
