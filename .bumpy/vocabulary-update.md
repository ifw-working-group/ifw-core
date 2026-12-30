---
instrument-firmware: minor
---

New `features` terms no longer wait for a release of `ifw`. The vocabulary has releases of its own, and `ifw vocabulary update` installs the newest one this `ifw` can read, checked against GitHub's SHA-256. The package still carries a copy, and whichever is newer is used. `ifw vocabulary` says which version it lists. `instrument-firmware/core` always reads the package's own copy, unless given another: `prune(entry, { vocabulary: loadVocabulary(folder) })`.
