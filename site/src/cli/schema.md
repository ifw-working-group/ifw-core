Prints one of the spec's JSON Schemas, or the extension schema of a site whose plugin you have.

<!-- reference -->

## Examples

```sh
ifw schema                  # info.yaml
ifw schema ifw              # .ifw.yaml
ifw schema dev              # a device record
ifw schema x-examplesite    # a site's block
```

The same schemas are published at `https://schema.ifw-wg.org/`: see [JSON Schemas](/reference/schemas/). Editors that use the YAML language server read the URL from the comment `ifw init` writes on the first line, and complete field names as you type.
