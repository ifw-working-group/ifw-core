Checks `info.yaml` and `.ifw.yaml` files against the spec and reports each problem with its line number. `ifw validate` is the same command.

<!-- reference -->

## Reading the output

```sh
ifw check
```

```text
info.yaml
   2:1  info     no `artifacts`: installers cannot offer a download, and sites fall back to the release page
   2:1  info     no `install` facts: sites cannot say what an install writes
  11:1  error    hosts: needs at least one item

✖ info.yaml: 1 error, 2 info (checked against info v1)
```

| Level | Means |
|---|---|
| error | The file is invalid. Sites drop the part that is wrong, or reject the file. |
| warning | The value is kept, but is probably not what you meant. |
| info | A suggestion. |

The [validation](/reference/validation/) page lists every rule.

## Seeing what sites see

```sh
ifw check --resolved
```

`--resolved` also prints the entry with `.ifw.yaml` defaults and `versions` overrides applied, and lists the parts that sites would drop. Add `--at 1.2.0` to resolve it for that version.

## In CI

```sh
npx instrument-firmware check --format github
```

`--format github` turns each problem into an annotation on the pull request. `--format json` is for scripts and coding agents.
