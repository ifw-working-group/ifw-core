Installs instructions that teach a coding agent to write and update `info.yaml`. The skill follows the [author guide](/guides/writing-info-yaml/).

<!-- reference -->

## Where it installs

| Agent | File |
|---|---|
| `claude` | `.claude/skills/ifw/SKILL.md` |
| `agents-md` | a marked block in `AGENTS.md` |

```sh
ifw skills install                      # for the agents detected in the project
ifw skills install --agent agents-md    # for one of them
```

A file you have edited is left alone unless you pass `--force`.
