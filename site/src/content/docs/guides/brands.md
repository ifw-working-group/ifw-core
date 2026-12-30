---
title: For brands and device makers
description: Check how your products are listed, describe your own firmware, and help the developers who build for your hardware.
---

If people write firmware or tools for something you make, IFW already affects how your product is described. IFW is a shared format for describing those projects. The author writes a small text file called `info.yaml`, and sites and tools read it to find out what the project is and which hardware it runs on.

This page is for manufacturers, small builders and open-hardware projects. Each step stands on its own, so you can stop after any of them. You can do steps 1 and 4 by email. Steps 2 and 3 mean adding a file to your code, so you may want to hand them to a developer.

## Why it matters to you

Sites that read `info.yaml` take device names, revisions and makers from one shared list. If your product is misspelled or filed under the wrong maker, you can fix it once in that list, and the correction reaches all of them.

The files also help people avoid bad installs, because they can say:

- which revisions the firmware runs on, so that firmware for the first version isn't mistaken for firmware for the mk2
- what an install overwrites
- which version of your stock firmware it needs

Sites can show all of this before someone tries an install.

A listing doesn't mean that you take part in IFW, or that you endorse any firmware.

## 1. Check your products

Search the [hardware lists](/hardware/) for your company's name. Your page shows every device listed for you, and it has its own link that you can pass around, like [Korg's](/hardware/manufacturers/korg/).

For each device, check:

- the name, and any earlier or shorter names under **Aliases**
- the revisions (an mk2 is a device of its own, separate from the original)
- the platform, which is the chip, module or board that runs the firmware
- the USB ids it reports, both in normal use and in its bootloader, the part that loads new firmware
- any other brands it's sold under

To fix or add something, email [hello@ifw-wg.org](mailto:hello@ifw-wg.org) with what should change and a link to a page that shows it. If you use GitHub, you can [fill in the form](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml) there instead, or edit the record yourself. Each page links to its file, and [CONTRIBUTING.md](https://github.com/ifw-working-group/ifw-core/blob/main/CONTRIBUTING.md#adding-or-fixing-hardware) explains the steps.

Whichever you choose, say that you make the product. A maker's own word, with a page to back it up, is the strongest source there is.

:::note[Rebranded products]
Listing the brands a product is sold under helps people find it, but it doesn't promise that firmware for one works on another. Each project lists the devices it runs on.
:::

## 2. Describe your own firmware

Put an `info.yaml` in each repo you publish, including official firmware, SDKs, editors and updaters.

It works for closed source too. Say so with `source_status`, and link to the product's page:

```yaml title="info.yaml"
schema: https://schema.ifw-wg.org/info/v1.json
id: ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C
name: Example Synth OS
kind: firmware
summary: The stock operating system for the NTS-1 mkII.
firmware_type: full-replacement
source_status: closed
authors:
  - name: Example Instruments
license: proprietary
hosts: [korg-nts-1-mk2]
homepage: https://example.com/synth/downloads
install:
  mechanism: [vendor-updater]
  writes: [app-region]
  preserves: [user-data]
```

IFW has a command-line tool that helps with this: `ifw init` writes most of the file for you, and `ifw check` tells you what is missing. The [guide for authors](/guides/authors/) has the steps. The format is still a draft, so field names may change before v1 is final.

## 3. Point developers to it

People who write firmware for your device start from your SDK and its docs, so that's a good place to mention `info.yaml`. If the SDK has a project template, add a file to it with `hosts`, the list of devices a project runs on, already set to your device's slug, which is its short name in the hardware lists (`korg-nts-1-mk2`, for example). New projects then start with the file in place.

You can also add a line to your developer docs. Here is one to copy:

> Describe your project with an `info.yaml` file, so that sites and tools can list it correctly. Use `<your-device-slug>` in `hosts`. See https://ifw-wg.org/guides/authors/.

If you run a directory of community projects, it can read the files too. The [guide for sites, installers and tools](/guides/consumers/) explains how.

## 4. Help decide what comes next

Some of what matters most to makers is still open. Device records don't yet say how a device can be updated, how to reach its bootloader, or how to recover it after a failed install. You know those facts for your products better than anyone, so please join a [discussion on GitHub](https://github.com/ifw-working-group/ifw-core/discussions) or email [hello@ifw-wg.org](mailto:hello@ifw-wg.org).

[About IFW](/about/#the-working-group) explains how the Instrument Firmware Working Group, which maintains the format, makes decisions.
