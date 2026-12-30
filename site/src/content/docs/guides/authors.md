---
title: For firmware and tool authors
description: Add an info.yaml to your repo, check it, and help sites find your project.
---

To describe your project, you add a file called `info.yaml` to its repo. Sites and tools that read the format pick up the project from there, so you don't have to fill in a form for each one.

You need [Node](https://nodejs.org/) 22 or later to run the commands on this page, but your project can be in any language.

## 1. Create the file

In your project's repo, run:

```sh
npx instrument-firmware init
```

It reads your README, license and git remote, asks you a few questions with what it found already filled in, and writes `info.yaml`.

The rest of this page uses the short name, `ifw`. To get it, install the package:

```sh
npm install -g instrument-firmware
```

## 2. Say what it runs on

Firmware needs `hosts`, a list of the devices it runs on. You name each device by its slug, which is its short name in the hardware lists. You can find it on the [hardware pages](/hardware/) or in the terminal:

```sh
ifw hardware nts-1
```

```yaml
hosts: [korg-nts-1-mk2, korg-nts-1]
```

List every revision your firmware runs on. If your device is missing, run `ifw hardware update` to get the newest lists, and if it still isn't there, [ask for it to be added](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml).

If your project is a tool, such as an editor or a flasher, use `works_with` instead:

```yaml
kind: tool
tool_role: [editor]
works_with:
  - device: korg-nts-1
```

## 3. Say how to get it and what it writes

This part is optional, but installers need it, and it tells people what they want to know before they flash something:

```yaml
install:
  mechanism: [usb-dfu]      # how it gets onto the device
  writes: [app-region]      # everything an install overwrites
  preserves: [user-data]    # what is documented to survive
artifacts:
  - release_asset: "example-*.bin"   # the matching file in your GitHub release
    format: bin
```

Only include what your documentation supports. If you don't know what an install writes, leave it out.

## 4. Check it

```sh
ifw check
```

This lists each problem with its line number and what to do about it. If a problem has only one possible fix, `ifw fix` can make it for you. Keep going until there are no errors.

:::tip[Keep it to facts]
Write what the project does and leave out how good it is. "Four-voice wavetable engine" is fine, but `ifw check` will point out wording like "the best wavetable engine".
:::

## 5. Publish it

Commit and push the file, then run:

```sh
ifw publish
```

This adds the `instrument-firmware` topic to your GitHub repo, which is how sites find it. `ifw` asks before it changes anything, and you can also add the topic by hand on the repo's page.

To ask a particular site to list your project, install its plugin first:

```sh
ifw plugins add altstrument
ifw publish altstrument
```

Each site decides for itself whether to list a project and how to show it.

## Add a badge

You can add a badge to your README to show that your repo has an `info.yaml`. It links to this site, where people can find out what that is:

![IFW: info.yaml](/badge.svg)

```md
[![IFW: info.yaml](https://ifw-wg.org/badge.svg)](https://ifw-wg.org/)
```

The badge is optional and has no effect on how sites find your project. If your other badges use a different [shields.io](https://shields.io/badges/endpoint-badge) style, you can get this one from shields.io too and name the style in the URL:

```md
[![IFW: info.yaml](https://img.shields.io/endpoint?url=https://ifw-wg.org/badge.json&style=flat-square)](https://ifw-wg.org/)
```

The badge doesn't mean that the file is valid. If you want to show that too, [check the file on every pull request](#keeping-it-up-to-date) and add GitHub's [badge for that workflow](https://docs.github.com/en/actions/how-tos/monitor-workflows/add-a-status-badge).

## Keeping it up to date

There isn't much to maintain. Sites read versions, dates and downloads from your releases, so don't copy those into the file. You only need to edit it when a fact changes, for example when you support a new device or add a new way to install.

To catch mistakes on every pull request, add this step to a GitHub Actions job:

```yaml
- run: npx instrument-firmware check --format github
```

## Next

- [Writing an info.yaml](/guides/writing-info-yaml/) covers the rules, the fields people get wrong, and repos that hold several projects.
- [The spec](/reference/spec/#22-all-core-fields) describes every field.
- The [features vocabulary](/reference/features/) lists the terms you can use in `features`.
- If you use a coding agent, [`ifw skills install`](/reference/cli/skills/) teaches it the format.
- If you don't want your project listed, you can [ask every site at once](/guides/writing-info-yaml/#not-wanting-to-be-listed).
