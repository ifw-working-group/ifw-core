Lists the terms allowed in `features`. The [features vocabulary](/reference/features/) page has the same list.

<!-- reference -->

## Example

```sh
ifw vocabulary
```

Anything that isn't in the list goes in `tags`. `ifw check` suggests the nearest term for a misspelling, and [`ifw fix`](/reference/cli/fix/) moves unknown terms to `tags`. To propose a new term, [open an issue](https://github.com/ifw-working-group/ifw-core/issues/new?template=vocabulary-term.yml).

## Getting the newest terms

```sh
ifw vocabulary update
```

Like the [hardware lists](/reference/cli/hardware/#getting-the-newest-lists), the vocabulary has [releases of its own](https://github.com/ifw-working-group/ifw-core/blob/main/vocabulary/README.md#releases). This installs the newest one from GitHub, in `~/.local/share/ifw/vocabulary/` or under `IFW_HOME`. `ifw` uses it if it is newer than the copy that came with `ifw`.

If you use a recently added term, run this before `ifw fix`. Otherwise `fix` doesn't recognize the term and moves it to `tags`.
