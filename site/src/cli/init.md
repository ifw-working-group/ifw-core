Writes an `info.yaml`, prefilled from the repo's README, license file, `package.json` and git. Asks a few questions first, with what it found as the default answers.

<!-- reference -->

## What it fills in

- Name, summary, license and author, as detected in the repo. It prints where each one came from.
- `id`, computed from the repository, so that it matches the id every site would compute. With `--offline`, or with no recognized forge, `init` mints a new one instead. Never edit it.

Fields that a `.ifw.yaml` higher up already sets are left out.

With `--yes`, `init` asks nothing and marks what is missing with `TODO`. In a repo with a README and a license, the result looks like this:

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

The new file may still have errors. Fill in the `TODO` lines, then run [`ifw check`](/reference/cli/check/).

## Starting from a site's listing

```sh
ifw plugins add altstrument
ifw init --for altstrument
```

`--for` adds a commented stub of that site's `x-<site>` block. If the site already lists your project and offers its listing as a starting point, `init` also uses the listing to fill in what it couldn't find in the repo. It takes only facts, keeps what's in your repo if the two disagree, and marks each value it takes with `# from <site>: check`.
