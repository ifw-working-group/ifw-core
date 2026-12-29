---
title: About IFW
description: Why IFW exists, what it does and doesn't do, and how the Instrument Firmware Working Group makes decisions.
---

IFW is a shared way to describe custom firmware and tools for music hardware. The author writes the facts once, in an `info.yaml` file in the project's own repo. Every site, installer and tool that reads the format gets the same facts.

It is looked after by the Instrument Firmware Working Group. It doesn't belong to any one site or company.

## The problem

People write new firmware for synths, pedals and modules all the time. News of it spreads through Discord servers, forums, Reddit, code repositories and a growing number of catalog sites.

- **Every site does the same work.** Each one finds the projects, reads the READMEs and classifies them again. A single device can have more than a thousand projects.
- **Nothing lines up.** With no shared ids or names, two sites can only guess whether they list the same project.
- **Facts go stale.** Which devices a release runs on can change with one commit, and nobody updates every copy.
- **Authors aren't asked.** Their work is described by other people, and they have to correct each site separately.

## The goal

Describe a project once, next to its code, where its author can keep it right. From that follow the rest:

- **Sites** spend their time on what makes them different, instead of on collecting facts.
- **Musicians** find firmware for the device they own, and see what an install writes before they try it.
- **Authors** control what is said about their project. They can also [ask not to be listed](/guides/writing-info-yaml/#not-wanting-to-be-listed), once, for every site.

## Facts, not opinions

A field belongs in the shared format only when anyone reading the repo would write the same value. "Writes the bootloader" is a fact. "Risky" is a judgment, and sites draw that line in different places. So the file holds the facts, and each site works out its own labels from them.

## What IFW is made of

- **The format:** the [`info.yaml` spec](/reference/spec/) and its [JSON Schemas](/reference/schemas/).
- **The [hardware lists](/hardware/):** manufacturers, devices, families and platforms, each with a permanent id.
- **The [features vocabulary](/reference/features/):** terms with one agreed meaning each.
- **[`ifw`](/reference/cli/):** the command-line tool, and [a library](/reference/library/) for sites that read the files.

## What IFW doesn't do

- It isn't a catalog. It lists hardware, not firmware projects.
- It doesn't decide what a site lists, how it looks or how it makes money.
- It doesn't rate projects, or judge their risk, their quality or their legal standing.
- It doesn't host firmware files.

## Where it stands

The spec is a draft. It works end to end and is ready to try, but field names may still change before v1 is final. The [roadmap](https://github.com/ifw-working-group/ifw-core/blob/main/docs/roadmap.md) lists what is planned, and [RFC 0001](https://github.com/ifw-working-group/ifw-core/blob/main/rfcs/0001-shared-schema.md) records what is settled and what is open.

## The Working Group

The group is meant to represent everyone who builds on the format: catalog sites, installers, tools, firmware authors and hardware makers. It grows as new people take part.

- **Decisions are public.** Proposals are issues on GitHub, and changes to the vocabulary have a changelog.
- **Decisions follow written rules.** Most members also speak for their own project, so rules that anyone can check come before judgment calls. They are in [GOVERNANCE.md](https://github.com/ifw-working-group/ifw-core/blob/main/GOVERNANCE.md).

To take part, join a [discussion](https://github.com/ifw-working-group/ifw-core/discussions) or open an [issue](https://github.com/ifw-working-group/ifw-core/issues). If you'd rather not use GitHub, email [hello@ifw-wg.org](mailto:hello@ifw-wg.org).

## Licences

Everything is free to use:

| What | Licence |
|---|---|
| The schemas, the hardware lists and the features vocabulary | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): no attribution needed |
| The spec, the documentation and the logo | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `ifw` and the other code | [MIT](https://github.com/ifw-working-group/ifw-core/blob/main/LICENSE) |
