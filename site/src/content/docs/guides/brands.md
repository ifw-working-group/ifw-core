---
title: For brands and device makers
description: Check how your products are listed, describe your own firmware, and help the developers who build for your hardware.
---

If people write firmware or tools for something you make, IFW already affects how your product is described. This page is for manufacturers, small builders and open-hardware projects. Each step stands on its own, so you can stop after any of them.

## Why it matters to you

- **Your names, spelled your way.** Sites that read `info.yaml` take device names, revisions and makers from one shared list. A correction there reaches all of them.
- **Fewer wrong installs.** Files name the exact revision they run on, so firmware for the first version isn't mistaken for firmware for the mk2.
- **Facts about installing.** Files say what an install overwrites and which stock version it needs. Sites can show that before someone tries it.

A listing doesn't mean that you take part in IFW, or that you endorse any firmware.

## 1. Check your products

Search the [hardware lists](/hardware/) for your name. Your page shows every device listed for you, and it has its own link you can pass around: [Korg's](/hardware/manufacturers/korg/), for example.

Check these on each device:

- the name, and any earlier or shorter names under **Aliases**
- **revisions:** an mk2 that takes different firmware is a device of its own
- the **platform:** the chip, module or board that runs the firmware
- the **USB ids** it reports, in normal use and in its bootloader
- other brands it is **sold under**

To fix or add something, use whichever suits you:

- **Email** [hello@ifw-wg.org](mailto:hello@ifw-wg.org) with what should change and a page that shows it.
- **[Fill in the form](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml)** on GitHub.
- **Edit the record.** Each page links to its file. [CONTRIBUTING.md](https://github.com/ifw-working-group/ifw-core/blob/main/CONTRIBUTING.md#adding-or-fixing-hardware) explains the steps.

Say that you make the product. A maker's own word, with a page to back it, is the strongest source there is.

:::note[Rebranded products]
Listing the brands a product is sold under helps people find it. It is not a promise that firmware for one works on another: each project lists the devices it runs on.
:::

## 2. Describe your own firmware

Put an `info.yaml` in the repos you publish: official firmware, SDKs, editors and updaters. It works for closed source too. Say so with `source_status`, and link to the product's page:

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

`ifw init` writes most of this for you, and `ifw check` tells you what is missing. The [guide for authors](/guides/authors/) has the steps.

## 3. Point developers to it

People who write firmware for your device start from your SDK and its docs, so that is a good place to mention `info.yaml`:

- Add one to your **SDK's project template**, with `hosts` already set to your device's slug. New projects then start with it.
- Add a line to your **developer docs**. You can copy this:

> Describe your project with an `info.yaml` file, so that sites and tools can list it correctly. Use `<your-device-slug>` in `hosts`. See https://ifw-wg.org/guides/authors/.

- If you **run a directory** of community projects, you can read the files yourself: see [sites, installers and tools](/guides/consumers/).

## 4. Help decide what comes next

Some of what matters most to makers is still open. Device records don't yet say how a device can be updated, how to reach its bootloader, or how to recover it after a failed install. You know those facts for your products better than anyone.

Join a [discussion on GitHub](https://github.com/ifw-working-group/ifw-core/discussions), or email [hello@ifw-wg.org](mailto:hello@ifw-wg.org). [About IFW](/about/#the-working-group) says how the group works.
