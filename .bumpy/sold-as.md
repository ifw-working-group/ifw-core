---
'instrument-firmware': minor
---

The hardware lists use `sold_as` instead of `rebadge_of` for one product sold under several brands (spec §5). The main device lists the other names, each with a source, and a name only needs its own record when a project builds or tests for it separately. It makes no promise about firmware: naming a device in `hosts` no longer covers the same product under other brands, so list each one your firmware runs on. `ifw hardware` finds a device by any name it is sold under, and `ifw check` names the main device when `hosts` has a rebrand with no record.
