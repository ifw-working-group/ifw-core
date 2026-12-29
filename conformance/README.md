# Conformance fixtures

What every consumer of `info.yaml` must make of a file, so a file never shows on one site and not another ([Consumer behaviour on errors](../docs/validation.md#consumer-behaviour-on-errors)). Each case is a small repo, maybe a release list, and the expected result: the entry as consumers keep it, what they drop and why, why they reject the file, or that the author opted out of listings.

The reference implementation is the `instrument-firmware/core` library in [packages/ifw](../packages/ifw/) (`ingest`), and [packages/ifw/test/conformance.test.ts](../packages/ifw/test/conformance.test.ts) runs it against every case. A consumer written in another language proves it matches by running its own pipeline over the same cases.

## A case

```
cases/<name>/
  case.json       what to do
  repo/           the repo's files: info.yaml, any .ifw.yaml above it, and files it names
  releases.json   the repo's releases (optional)
  expected.json   the result
```

**`case.json`**

| Key | Meaning |
|---|---|
| `description` | what the case shows |
| `entry` | the entry's directory in `repo/`, `/`-separated; default `.` |
| `entries` | how many entries the repo has; default 1. With more than one, an entry needs `release_tags` to get releases (spec §4.3) |
| `version` | resolve for this version instead of `recommended_version` or the newest release that isn't a pre-release |

**`releases.json`**: the repo's forge releases (or, for a repo with none, its tags) as the consumer fetched them, in any order. Each is `{ tag, date?, draft?, prerelease?, assets? }`; `assets` is a list of names, or of objects with a `name` as the forges' APIs return them. No case needs the network.

**Inputs a consumer gathers:** the entry's `info.yaml` (or `info.yml`), and each `.ifw.yaml` (or `.ifw.yml`) from `repo/` down to the entry's directory, root first. File names in results are relative to `repo/`. A path an artifact, part, media item or `built_with.environment` names is checked against `repo/`, relative to the entry's directory. Hardware references resolve against this repo's [registry/](../registry/), and `features` against [vocabulary/features.json](../vocabulary/features.json), at the same commit as the cases.

## `expected.json`

| Key | Meaning |
|---|---|
| `entry` | what consumers keep: the entry after defaults (§2.5 step 1), the file (step 2) and the `versions` key for the version resolved (step 3), with invalid units removed. Absent when the file is rejected, and when the author opted out |
| `optedOut` | present when the entry says `listing: none` (spec §4.6): don't list the project, from the file or from anything else known about it, and take down an existing listing. It holds the entry's `id`, if it has a valid one: with the repo URL, all a consumer may keep. `releases` is then empty, and there is no `version` or `release` |
| `rejected` | why the file is rejected: a syntax error in the entry or a `.ifw.yaml` above it, or a required field missing or invalid after defaults. Empty when it is kept |
| `dropped` | each unit removed: one artifact, host, `works_with` item, media item or `releases` item, or one field (a top-level key, or one key of `install` or `built_with`). `pointer` is the unit; `at`, when present, the invalid value inside it; `file`, when present, says the pointer is into that file rather than the resolved entry: a field a `.ifw.yaml`'s `defaults`, or the `versions` key that applies, may not set |
| `warnings` | kept, but reported: unknown keys |
| `releases` | the entry's release list, newest first (spec §4.3): the forge's, with drafts left out and `version` taken from the tag, then older versions from the author's `releases`, marked `authored` |
| `pending` | versions in the author's `releases` that aren't released yet, when there are any |
| `version`, `versionKey`, `release` | the version resolved for, the `versions` key applied, and that version's release |

Pointers are JSON pointers into the resolved entry, using the indices of the entry before anything was dropped. Lists in results are sorted by pointer, with indices compared as numbers.

**What must match:** `entry`, `optedOut`, `releases`, `pending`, `version`, `versionKey`, `release`; whether the file is rejected; and the `pointer`, `at` and `file` of each dropped item and warning. The `reason` texts and the pointers of `rejected` items are the reference implementation's words, so a person can see why; a consumer need not reproduce them. Object key order is not significant.

## Changing the cases

A change to a case changes what every consumer must do, so it goes through the Schema Working Group like a spec change. In `packages/ifw`, `UPDATE_CONFORMANCE=1 pnpm test` rewrites every `expected.json` from the reference implementation; review the diff before committing it.
