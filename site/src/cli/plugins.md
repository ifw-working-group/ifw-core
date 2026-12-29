Manages site plugins. A plugin teaches `ifw` about one site: the schema of its `x-<site>` block and, optionally, how to ask it for a listing.

<!-- reference -->

## Example

```sh
ifw plugins available         # what has been released
ifw plugins add altstrument   # the newest version
ifw plugins                   # what you have
ifw plugins update            # every installed plugin
```

Plugins are released from ifw-core on GitHub. `add` checks each file against the SHA-256 that GitHub reports for it. A plugin may include a `checks` module, which is JavaScript that `ifw check` runs.

`pack` and `check` are for people writing a plugin: see [site plugins](/guides/site-plugins/).
