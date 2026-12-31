Installs a skill (instructions for a coding agent) for writing and updating `info.yaml`. It follows the [author guide](/guides/writing-info-yaml/).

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

Files you have edited are left unchanged unless you pass `--force`.
