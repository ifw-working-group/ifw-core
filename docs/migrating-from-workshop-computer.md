# Workshop Computer metadata → `info.yaml` v1

How each field of the Workshop Computer (WC) program metadata maps to `info.yaml` v1. See the [spec](../info-yaml-v1.md) for the target fields.

| WC | v1 |
|---|---|
| `Name` | `name` |
| `short-description` | `summary` |
| `summary`, `readme` | `description` / `links.manual` |
| `Creator` | `authors[]` |
| `Version` | dropped (derived from releases); `recommended_version` when it isn't the newest release |
| `Status` | dropped from core (a site extension may keep it as a maturity label) |
| `License` | `license` |
| `date-*` | dropped (derived) |
| `Language` | `built_with` ("C++ (Pico SDK + ComputerCard)" → `languages: [cpp]`, `dependencies: [pico-sdk, computercard]`) |
| `Editor`, `host` | `links.editor`, or a companion entry in `works_with` (role `companion`) |
| `repository`, `discussion` | `repo` (derived; `source` only when the code is elsewhere), `links.discussion` |
| `demo-link`, `audio-sample` | `media[]` |
| `tags` | `features` (terms in the vocabulary, via aliases) + `tags` (the rest, normalised to kebab-case) |
| `panel`, `controls` | not in core v1 (a site extension, e.g. `x-altstrument.interface`) |
| `uf2[]` | `artifacts[]` (`flash_size: 16mb` → `host: <16mb variant>`) |
| (none) | `hosts: [music-thing-workshop-computer]`, `firmware_type: app` |
