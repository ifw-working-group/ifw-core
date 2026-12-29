---
'instrument-firmware': minor
---

`instrument-firmware/core` is a library of the rules every consumer of `info.yaml` applies: parsing, resolution, releases, fallback ids and tolerant ingestion. `ingest` takes the parsed files and the forge's releases, and returns the entry to list with what was dropped and why, why the file is rejected, or `optedOut` when the author says `listing: none`. It never fetches. Only `./core` and `./package.json` can be imported from the package.

`ifw check --resolved` also prints what consumers drop from each entry, or why they reject or don't list it. A field that can't vary by version is now ignored in a `versions` key, as well as being an error.
