Searches the shared hardware lists. Use it to find the slug to write in `hosts` or `works_with`. The same records are on the [hardware pages](/hardware/).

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

## Filtering

```sh
ifw hardware --form pedal --category controller
ifw hardware korg --type dev
```

## For scripts

```sh
ifw hardware --json
```

With no search text this prints every record, with references normalised to ids, and lists what each family and platform covers.

If your hardware isn't there, [ask for it](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml). Don't invent a slug: `ifw check` reports it as an error.
