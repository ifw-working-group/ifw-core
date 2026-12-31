Prints one of the spec's JSON Schemas, or the extension schema of a site whose plugin is installed.

<!-- reference -->

## Examples

```sh
ifw schema                  # info.yaml
ifw schema ifw              # .ifw.yaml
ifw schema dev              # a device record
ifw schema x-examplesite    # a site's block
```

The same schemas are published at `https://schema.ifw-wg.org/`, as described in [JSON Schemas](/reference/schemas/). `ifw init` puts the schema's URL in a comment on the first line of the file. Editors that use the YAML language server read it and complete field names as you type.
