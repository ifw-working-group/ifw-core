---
title: For firmware and tool authors
description: Add an info.yaml to your repo, check it, and make your project findable.
---

You add one file, `info.yaml`, to your repo. Sites and tools that read the format pick up your project from it, so you don't fill in a form for each one.

You need [Node](https://nodejs.org/) 22 or later. Your project can be in any language.

## 1. Create the file

In your project's repo:

```sh
npx instrument-firmware init
```

It reads your README, licence and git remote, asks about the rest, and writes `info.yaml`.

The commands below use the short name, `ifw`. To get it, install the package:

```sh
npm install -g instrument-firmware
```

## 2. Say what it runs on

Firmware needs `hosts`: the devices it runs on, by their slug. Find a slug on the [hardware pages](/hardware/), or in the terminal:

```sh
ifw hardware nts-1
```

```yaml
hosts: [korg-nts-1-mk2, korg-nts-1]
```

List each revision your firmware runs on. If your device is missing, run `ifw hardware update` to get the newest lists. If it still isn't there, [ask for it](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml).

A tool, such as an editor or a flasher, uses `works_with` instead:

```yaml
kind: tool
tool_role: [editor]
works_with:
  - device: korg-nts-1
```

## 3. Say how to get it and what it writes

This part is optional, but it is what installers need and what people want to know before they flash something:

```yaml
install:
  mechanism: [usb-dfu]      # how it gets onto the device
  writes: [app-region]      # everything an install overwrites
  preserves: [user-data]    # what is documented to survive
artifacts:
  - release_asset: "example-*.bin"   # the matching file in your GitHub release
    format: bin
```

State only what your documentation supports. If you don't know what an install writes, leave it out.

## 4. Check it

```sh
ifw check
```

Each problem comes with its line and what to do about it. `ifw fix` makes the changes that have one right answer. Repeat until there are no errors.

:::tip[Keep it to facts]
Write what the project does, not how good it is. "Four-voice wavetable engine" is a fact; "the best wavetable engine" is not. `ifw check` points out wording like that.
:::

## 5. Publish it

Commit and push the file. Then:

```sh
ifw publish
```

This adds the `instrument-firmware` topic to your GitHub repo, which is how sites find it. It asks before it changes anything. You can also add the topic by hand on the repo's page.

To ask one site directly, install its plugin first:

```sh
ifw plugins add altstrument
ifw publish altstrument
```

Whether and how a site lists your project is up to that site.

## Add a badge

A badge in your README tells people that your repo has an `info.yaml`, and what one is:

![IFW: info.yaml](/badge.svg)

```md
[![IFW: info.yaml](https://ifw-wg.org/badge.svg)](https://ifw-wg.org/)
```

It's optional, and has no effect on how sites find your project. If your other [shields.io](https://shields.io/badges/endpoint-badge) badges use another style, ask shields.io for this one and name the style:

```md
[![IFW: info.yaml](https://img.shields.io/endpoint?url=https://ifw-wg.org/badge.json&style=flat-square)](https://ifw-wg.org/)
```

The badge doesn't say that the file is valid. If you [check it on every pull request](#keeping-it-up-to-date), GitHub has a [badge for that workflow](https://docs.github.com/en/actions/how-tos/monitor-workflows/add-a-status-badge).

## Keeping it up to date

There is little to maintain. Sites read versions, dates and downloads from your releases, so don't copy those into the file. Edit it when a fact changes, such as a new device or a new way to install.

To catch mistakes on every pull request, add this to a GitHub Actions job:

```yaml
- run: npx instrument-firmware check --format github
```

## Next

- [Writing an info.yaml](/guides/writing-info-yaml/): the rules, the fields people get wrong, and repos that hold several projects.
- [The spec](/reference/spec/#22-all-core-fields): every field.
- [Features vocabulary](/reference/features/): the terms for `features`.
- Using a coding agent? [`ifw skills install`](/reference/cli/skills/) teaches it the format.
- Don't want to be listed? [Say so once](/guides/writing-info-yaml/#not-wanting-to-be-listed), for every site.
