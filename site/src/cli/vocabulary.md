Lists the terms that `features` may use. The same list is on the [features vocabulary](/reference/features/) page.

<!-- reference -->

## Example

```sh
ifw vocabulary
```

Anything that isn't a term goes in `tags`. `ifw check` suggests the nearest term for a misspelling, and [`ifw fix`](/reference/cli/fix/) moves an unknown one to `tags`. To propose a new term, [open an issue](https://github.com/ifw-working-group/ifw-core/issues/new?template=vocabulary-term.yml).

## Getting the newest terms

```sh
ifw vocabulary update
```

Like the [hardware lists](/reference/cli/hardware/#getting-the-newest-lists), the vocabulary has [releases of its own](https://github.com/ifw-working-group/ifw-core/blob/main/vocabulary/README.md#releases). This installs the newest from GitHub, in `~/.local/share/ifw/vocabulary/` or under `IFW_HOME`. `ifw` uses it when it is newer than the copy it carries.

Run it before `ifw fix` if you use a term added lately. Otherwise `fix` doesn't know the term and moves it to `tags`.
