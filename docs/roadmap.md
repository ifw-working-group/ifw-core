# Roadmap

What is planned but not built yet. Proposals for anything here are welcome as issues or [discussions](https://github.com/ifw-working-group/ifw-core/discussions).

## Planned

These will be added to this repo as the work moves forward:

- **`features` as an enum in the JSON Schema**, built from [vocabulary/features.json](../vocabulary/features.json), so editors autocomplete it offline. Until then `ifw` checks it.
- **Device facts on hardware records**: install mechanisms offered, bootloader access and recovery paths, so `ifw check` can warn about a mechanism the host doesn't offer.
- **GitHub Action** around `ifw`. See [packages/ifw](../packages/ifw/).
- **`llms.txt`** pointing to the author guide. See [below](#author-and-ai-assistant-support).
- **Crawler**: a scheduled job that crawls repos with the `instrument-firmware` topic, used for vocabulary nominations.

## Author and AI-assistant support

- **One source of truth:** an author guide in this repo ([author-guide.md](author-guide.md)), which the docs site shows at [Writing an info.yaml](https://ifw-wg.org/guides/writing-info-yaml/). It states the facts-only rule plainly, with examples of descriptive and evaluative wording.
- **Thin pointers to it:** an `llms.txt` (planned) and an author skill ([packages/ifw/skills/ifw/SKILL.md](../packages/ifw/skills/ifw/SKILL.md); `ifw skills install` adds it to a repo). Each says the guide wins over it, so they never drift from it.
- **Fix-oriented messages from `ifw check`,** so a person or an assistant can draft, check and repeat. For evaluative words it suggests a concrete rewrite. The recommended path is `ifw init` → `ifw check`.
- **Editor support** comes from the `# yaml-language-server: $schema=…` comment that `ifw init` writes. The schema is not registered with SchemaStore by filename, because `info.yaml` is too generic and would match unrelated files.
- **Discovery:** the schema site lists the JSON Schema and vocabulary in an RFC 9727 API catalog, and its robots.txt welcomes AI input.
- **Polite crawling:** the crawler follows robots.txt, Content-Signal and exclusion lists, even for repos carrying the topic.
