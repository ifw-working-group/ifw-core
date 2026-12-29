---
'instrument-firmware': minor
---

A site plugin can offer a seed: the site's existing listing of a project. `ifw init --for <site>` starts the new `info.yaml` from it, keeping only core facts (never `x-` blocks, `hosts[].tested`, `project_status`, `deprecated`, `version_status`, `draft`, `listing` or `releases`), letting what `init` finds in the repo win, and marking each seeded value `# from <site>: check`. Plain `ifw init` contacts no site, and `--offline` asks none.
