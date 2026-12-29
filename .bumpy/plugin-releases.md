---
'instrument-firmware': minor
---

Site plugins are released from ifw-core on their own version lines, apart from `ifw`, as GitHub releases tagged `ifw-plugin-<name>@<version>`, and installed by name:

- `ifw plugins available` lists the released plugins; `ifw plugins add <name>[@<version>]` installs one into `~/.local/share/ifw/plugins/` (`IFW_HOME` moves it), checking each file against GitHub's SHA-256; `ifw plugins update` and `ifw plugins remove` manage them. `ifw plugins` says where each plugin came from.
- `plugin.json` may give `ifw`, the range of `ifw` versions the plugin works with; `add` refuses a release outside it.
- `ifw plugins pack` lays a plugin folder out as its release, with the version from its package.json.
- Plugins load bundled, then installed, then from `IFW_PLUGIN_PATH`, which still wins for a plugin being worked on.
