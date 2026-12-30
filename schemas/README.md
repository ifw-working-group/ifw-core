# JSON Schemas

Draft 2020-12 schemas, hand-written and the source of truth: `ifw` loads them with Ajv rather than generating them.

| Schema | Validates |
|---|---|
| [info/v1.json](info/v1.json) | one `info.yaml` as written |
| `info/v1.json#/$defs/resolved` | an entry after `.ifw.yaml` defaults and `versions` overrides are applied: required fields, `hosts` for firmware, `hosts` or `works_with` for tools, a `homepage` or purchase artifact when the source isn't open. None of these apply to an entry with `listing: none` (spec §4.6) |
| [ifw/v1.json](ifw/v1.json) | `.ifw.yaml` |
| [mfr/v1.json](mfr/v1.json), [dev](dev/v1.json), [fam](fam/v1.json), [plt](plt/v1.json) | one record of the [hardware lists](../registry/): a manufacturer, device, family or platform |
| [hardware/v1.json](hardware/v1.json) | definitions the four record schemas share: ids, slugs, references, links |
| [vocabulary/v1.json](vocabulary/v1.json) | the `features` vocabulary, [vocabulary/features.json](../vocabulary/features.json) |

Required fields are checked on the resolved entry, not the file, because they may be inherited from `.ifw.yaml` defaults (spec §4.2).

The schemas are strict, so editors flag mistakes. Four extra keywords carry what plain JSON Schema can't; other validators ignore them:

| Keyword | Read by `ifw` as |
|---|---|
| `severity: "warning"` | a failure of this schema is a [warning](../docs/validation.md#warnings), not an error (e.g. an unquoted version) |
| `errorMessage` | the message for a failure of this schema; it replaces the failures raised beneath it |
| `vocabulary` | the governed list a value is checked against (`features`) |
| `formerFields` | what to say about a field an earlier draft had (`targets`, `status`…) |

Unknown keys (`unevaluatedProperties` / `additionalProperties`) are always warnings. Rules that need other files, the forge or the hardware lists (host resolution, SPDX parsing, overlapping ranges, duplicate keys, `<<` merge keys, release-asset matching) are in `ifw`, not the schemas (see [validation rules](../docs/validation.md)).

## Where they're published

Each schema is published at its `$id`. The same site serves the data the schemas describe, so sites and crawlers can read it without going through GitHub:

| URL | What |
|---|---|
| `https://schema.ifw-wg.org/<name>/v1.json` | each schema above |
| `https://schema.ifw-wg.org/vocabulary/features.json` | the `features` vocabulary, [vocabulary/features.json](../vocabulary/features.json) with its version written in. Each version is also a [GitHub release](../vocabulary/README.md#releases) |
| `https://schema.ifw-wg.org/registry/manufacturers.json`, `devices.json`, `families.json`, `platforms.json` | the [hardware lists](../registry/): one JSON array per type, of the records as written, sorted by slug. Each version is also a [GitHub release](../registry/README.md#releases) |

`pnpm site:build` writes the site to `dist/site/`, with a `_headers` file (media types, CORS) and a `_redirects` file. It fails when an `$id` doesn't match where its file sits, when the hardware lists have errors, or when a data file names a schema the site doesn't serve. Its root redirects to the docs site, `https://ifw-wg.org/reference/schemas/`. The site is an assets-only Cloudflare Worker, `ifw-schema-site` ([cloudflare.config.ts](../cloudflare.config.ts)); `pnpm site:deploy` builds and deploys it, and the release workflow runs that after each publish.

The schemas are at `https://schema.ifw-wg.org/`. Drafts used the placeholder host `instrument-firmware.example` ([#33](https://github.com/ifw-working-group/ifw-core/issues/33)), which `ifw` 0.1.x wrote into files; `ifw` reads it as the same schema, with an info, and `ifw fix` moves a file over (`FORMER_SCHEMA_HOSTS` in `packages/ifw/src/lib/schema.ts`). If the host ever changes again, `pnpm schema-host <host>` moves every URL in the repo in one go. Run with the current host (`pnpm schema-host schema.ifw-wg.org`), it moves only the data files still on a former host, such as records a branch added before the move.

## Tests

`pnpm test` at the repo root checks every schema against the files in [test/fixtures/](../test/fixtures/). Each fixture is expected to be `valid` (no findings), to give only a `warning`, or to be `invalid` (at least one error), sorted into errors and warnings the way `ifw check` does.
