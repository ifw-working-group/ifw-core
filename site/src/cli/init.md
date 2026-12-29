Writes an `info.yaml`, prefilled from what the repo already says: the README, the licence file, `package.json` and git. It asks about the rest.

<!-- reference -->

## What it fills in

- **Detected facts:** name, summary, licence and author. It prints where each came from.
- **`id`:** computed from the repository, so it is the id every site would compute. With `--offline`, or with no recognised forge, it mints one instead. Never edit it.
- **Defaults:** fields that a `.ifw.yaml` higher up already sets are left out.

With `--yes` it asks nothing and marks what is missing with `TODO`. In a repo with a README and a licence, that looks like this:

```yaml
# yaml-language-server: $schema=https://schema.ifw-wg.org/info/v1.json
schema: https://schema.ifw-wg.org/info/v1.json
id: ent_5VRP0NJCM9QH9P6XS69T92HEC4  # permanent; never edit
name: Example Firmware
kind: firmware
summary: Replaces the NTS-1 stock OS with a four-voice wavetable engine.
authors:
  - name: Jane Doe
    url: https://github.com/janedoe
license: MIT
hosts: []  # TODO: device, variant or platform slugs in kebab-case, for example korg-nts-1; the one you first wrote for goes first
```

The file it writes may still have errors. That is expected: fill in the `TODO` lines, then run [`ifw check`](/reference/cli/check/).

## Starting from a site's listing

```sh
ifw plugins add altstrument
ifw init --for altstrument
```

`--for` adds a commented stub of that site's `x-<site>` block. If the site already lists your project and offers its listing as a starting point, `init` fills gaps from it. It takes facts only, what your repo says wins, and each value taken is marked `# from <site>: check`.
