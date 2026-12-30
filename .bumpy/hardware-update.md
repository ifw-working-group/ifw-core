---
instrument-firmware: minor
---

New devices and corrections to the hardware lists no longer wait for a release of `ifw`. The lists have releases of their own, and `ifw hardware update` installs the newest into `~/.local/share/ifw/registry/` (`IFW_HOME` moves it), checked against GitHub's SHA-256. The package still carries a copy, so `ifw` works offline and with nothing installed; whichever copy is newer is used. `instrument-firmware/core` always reads the package's own copy, unless given another: `loadRegistry` also reads a folder holding a release's `registry.json`.
