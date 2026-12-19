---
'instrument-firmware': patch
---

Authors can ask every site not to list a project with `listing: none` (spec §4.6). An `info.yaml` with only `schema` and `listing: none` is valid, and a `.ifw.yaml` can set it in `defaults` for every entry below. `ifw check` asks for nothing else on such an entry, and `ifw publish` refuses to publish it. `listing` can't be set under `versions`.
