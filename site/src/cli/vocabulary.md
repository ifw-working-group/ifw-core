Lists the terms that `features` may use. The same list is on the [features vocabulary](/reference/features/) page.

<!-- reference -->

## Example

```sh
ifw vocabulary
```

Anything that isn't a term goes in `tags`. `ifw check` suggests the nearest term for a misspelling, and [`ifw fix`](/reference/cli/fix/) moves an unknown one to `tags`. To propose a new term, [open an issue](https://github.com/ifw-working-group/ifw-core/issues/new?template=vocabulary-term.yml).
