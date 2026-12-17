---
'instrument-firmware': patch
---

Gets ready for the schema site's real domain. `ifw check` reads a `schema` URL on the placeholder host `instrument-firmware.example` as the same schema at the current host, with an info, and `ifw fix` moves it there, along with the `yaml-language-server` comment. The hardware lists accept it too. While the schemas still use the placeholder, nothing changes for authors. `IFW_SCHEMAS` names another schemas directory.
