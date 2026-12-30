Manages site plugins. A plugin gives `ifw` the schema of one site's `x-<site>` block and, optionally, a way to ask that site for a listing.

<!-- reference -->

## Example

```sh
ifw plugins available         # what has been released
ifw plugins add altstrument   # the newest version
ifw plugins                   # what you have
ifw plugins update            # every installed plugin
```

Plugins are released from ifw-core on GitHub. `add` checks each file against the SHA-256 that GitHub reports for it. A plugin may include a `checks` module, which is JavaScript that `ifw check` runs.

`pack` and `check` are for people writing a plugin, as described in [site plugins](/guides/site-plugins/).
