Makes the changes that have one right answer, keeps your comments, then runs [`ifw check`](/reference/cli/check/) on the result.

<!-- reference -->

## What it changes

- Adds `schema` and pins an `id`.
- Quotes versions that YAML would read as numbers, so `1.50` stays `"1.50"`.
- Renames fields from earlier drafts, such as `targets` to `hosts`.
- Normalises tags, and moves terms between `features` and `tags`.
- Writes the current slug for a hardware alias or a merged record.

It never guesses. Anything that needs your judgment stays as an error or a warning.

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
