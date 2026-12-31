---
title: About IFW
description: Why IFW exists, what it does and doesn't do, and how the Instrument Firmware Working Group makes decisions.
---

IFW is a shared way to describe custom firmware and tools for music hardware. The name stands for instrument firmware, the software that runs inside synths, pedals and other gear. A project's author writes the facts once, in a small text file called `info.yaml` that sits next to the code, and every site, installer and tool that reads the format gets the same facts.

IFW is maintained by the Instrument Firmware Working Group and doesn't belong to any one site or company.

## The problem

People write new firmware for synths, pedals and modules all the time, and news of it spreads through Discord servers, forums, Reddit, code repositories and a growing number of catalog sites.

Each of those catalog sites has to find the projects, read their documentation and classify everything from scratch, and a single device can have more than a thousand projects. Because the sites share no ids or names, two of them can only guess whether they list the same project. The facts also go out of date, because one change to the code can alter which devices a release runs on, and nobody updates every copy.

Authors aren't asked about any of this. Other people describe their work, and when something is wrong, they have to get it corrected on each site separately.

## The goal

A project should only need to be described once, next to its code, where its author can keep the description right. Sites can then spend their time on what makes them different instead of on collecting facts. Musicians can find firmware for the device they own, and see what an install overwrites before they try it.

Authors control what is said about their project. They can also ask every site at once [not to list it](/guides/writing-info-yaml/#not-wanting-to-be-listed).

## What belongs in the file

A field belongs in the shared format only when anyone reading the project's code and documentation would write the same value. That an install overwrites the bootloader, the part of a device that loads new firmware, is a fact. "Risky" is a judgment, and sites draw that line in different places, so the format has no field for it. Each site works out its own labels from the facts.

## What IFW is made of

- The [`info.yaml` spec](/reference/spec/), which defines the format, and its [JSON Schemas](/reference/schemas/), which software can use to check a file.
- The [hardware lists](/hardware/): manufacturers, devices, families of compatible devices, and the platforms they're built on, such as a chip or a board. Each one has a permanent id.
- The [features vocabulary](/reference/features/), a list of terms with one agreed meaning each.
- [`ifw`](/reference/cli/), a command-line tool for writing and checking the files, and [a library](/reference/library/) for sites that read them.

## What IFW doesn't do

IFW isn't a catalog. It lists hardware but no firmware projects, and it doesn't host firmware files. What a site lists, how it looks and how it makes money are up to that site.

IFW doesn't rate projects either, or judge their risk, their quality or their legal standing.

## Project status

The spec is a draft. It works end to end and is ready to try, but field names may still change before v1 is final. The [roadmap](https://github.com/ifw-working-group/ifw-core/blob/main/docs/roadmap.md) lists what is planned, and [RFC 0001](https://github.com/ifw-working-group/ifw-core/blob/main/rfcs/0001-shared-schema.md), the proposal for the overall design, records what is settled and what is still open.

## The Working Group

The Working Group is meant to represent everyone who builds on the format: catalog sites, installers, tools, firmware authors and hardware makers. It grows as new people take part.

Decisions are made in public. Proposals are issues on GitHub, where IFW's code is kept, and changes to the features vocabulary are recorded in a changelog. Most members also speak for their own project, so rules that anyone can check come before judgment calls. Those rules are in [GOVERNANCE.md](https://github.com/ifw-working-group/ifw-core/blob/main/GOVERNANCE.md).

To take part, join a [discussion](https://github.com/ifw-working-group/ifw-core/discussions) or open an [issue](https://github.com/ifw-working-group/ifw-core/issues). If you'd rather not use GitHub, email [hello@ifw-wg.org](mailto:hello@ifw-wg.org).

## Licenses

Everything is free to use:

| What | License |
|---|---|
| The schemas, the hardware lists and the features vocabulary | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): no attribution needed |
| The spec, the documentation and the logo | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `ifw` and the other code | [MIT](https://github.com/ifw-working-group/ifw-core/blob/main/LICENSE) |
