---
'instrument-firmware': minor
---

Authors can list versions by hand in `releases` when the forge has no releases or tags for a project, such as a folder in a monorepo or a project with no forge (spec §2.4, §4.3). Each has a `version` and an optional `date`. Where the forge has a version, the forge wins; an older hand-written one is kept as history, and `ifw check` reports a newer one as not released yet. A `release_asset` on a hand-written version is an error. `ifw fix` quotes `releases` versions.

The default `recommended_version` is now the newest release that isn't a pre-release: one the forge flags, or a version like `2.0.0-beta.1`. It was the newest release of any kind. When every release is a pre-release, it is still the newest.
