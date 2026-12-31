Searches the shared hardware lists for the slug to write in `hosts` or `works_with`. The same records are on the [hardware pages](/hardware/).

<!-- reference -->

## Finding a slug

```sh
ifw hardware "cube baby"
```

```text
devices
  cuvave-cube-baby  Cuvave Cube Baby  dev_01M9TRFTGZNXWAKCXM75K0H548
                    by cuvave; pedal; effects, amp-modeler; same product as m-vave-cube-baby
  m-vave-cube-baby  M-VAVE Cube Baby  dev_01M9TNAAQPPB8Y545BTEDVEMPQ
                    by m-vave; pedal; effects, amp-modeler; also sold as Cuvave Cube Baby
```

The first column is the slug. `hosts` and `works_with` take a device, a family or a platform, never a manufacturer.

## Getting the newest lists

```sh
ifw hardware update
```

The lists have [releases of their own](https://github.com/ifw-working-group/ifw-core/blob/main/registry/README.md#releases), so new devices are available before the next version of `ifw`. This command downloads the newest release from GitHub, checks it against the SHA-256 that GitHub reports, and installs it in `~/.local/share/ifw/registry/`, or under `IFW_HOME`.

`ifw` also includes a copy of the lists from when it was released, and uses whichever copy is newer. Only `update` downloads anything. If the newest lists need a newer `ifw`, `update` installs the newest ones that your version can read and tells you.

In CI, run it before `ifw check` to accept devices added since the last release of `ifw`.

## Filtering

```sh
ifw hardware --form pedal --category controller
ifw hardware korg --type dev
```

## For scripts

```sh
ifw hardware --json
```

With no search text, this prints every record, including what each family and platform covers. References between records are normalized to ids.

If your hardware isn't there after an `ifw hardware update`, [ask for it to be added](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml). `ifw check` reports a made-up slug as an error.
