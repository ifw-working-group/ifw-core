Fixes problems that have a single possible correction, then runs [`ifw check`](/reference/cli/check/) on the result. Preserves comments.

<!-- reference -->

## What it changes

- Adds `schema` and pins an `id`.
- Quotes versions that YAML would read as numbers, so `1.50` stays `"1.50"`.
- Renames fields from earlier drafts, such as `targets` to `hosts`.
- Normalizes tags, and moves terms between `features` and `tags`.
- Writes the current slug for a hardware alias or a merged record.
- Writes a plain hardware slug in `works_with` as `device: <slug>`.

Problems without a single correction are reported as errors or warnings and left unchanged.

## Example

```sh
ifw fix --dry-run
```

```text
info.yaml  (dry run, not written)
  + renamed `Name` to `name`
  + renamed `targets` to `hosts`
  + added `schema`
  + quoted `recommended_version` ("1.50")
```
