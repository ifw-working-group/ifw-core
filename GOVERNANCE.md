# Governance

The core schema and the `features` vocabulary are governed by the **Schema Working Group**. It is meant to represent every party that builds on the schema: a catalog site, an installer, a service, a tool, or anything else that consumes `info.yaml` or wants its own `x-<namespace>` extension. It expands as new parties take part. Members usually also represent their own project, so decisions follow checkable rules rather than judgment calls, and happen in public.

## Process

Proposals and decisions are public issues on this repo, and the vocabulary is versioned with a changelog. This answers [RFC 0001](rfcs/0001-shared-schema.md) rollup question #2 (who governs changes). Once RFC 0001 settles the core, each later change is its own proposal, not a reopening of the whole RFC.

**Spec-defined lists and fields** change through spec versions: additions are minor, renames and removals are major.

## Hardware lists

The manufacturer, device, family and platform records in [registry/](registry/) (spec §5) are governed by the same group, with lighter rules than the spec, because they grow all the time:

- **Adding** a record is a pull request: run `pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>"` to mint its id, fill in the fields, and list the pages that back them in `sources`: the maker's own pages where they exist, otherwise neutral references (datasheets, official repositories, standards registries, Wikidata, Wikipedia), never a catalog or site that consumes these lists. `pnpm test` checks the record and how it links to the others. Anyone may propose one; a manufacturer's own pull request about its products is the strongest source.
- **Ids are permanent.** They are never changed, reused or deleted. A rename moves the old slug into `aliases`; a duplicate gets `replaced_by`; a mistake gets `status: withdrawn`.
- **Families** need a source showing that one build runs on every member, and a `scope` saying what that build is: system firmware, plugins, or ROMs.
- **Designs** (`kind: design` platforms) are for open hardware that several makers build. A maker's build is a device whose `platform` is the design.
- **Later,** records may come from manufacturers or another shared mechanism the group agrees on. Ids stay the same whatever the source, which is why they are minted rather than derived from names.

## `features` vocabulary

Each term has a one-sentence definition and a list of aliases: its former names, kept permanently after a rename or merge so existing files still resolve. There are no synonyms: `ifw check` suggests the nearest term by spelling, and nothing rewrites to it. The vocabulary is built into the published JSON Schema, and each new term is a minor release. The terms, the rules a new term must meet, and where the seed came from are in [vocabulary/](vocabulary/README.md); changes are recorded in its [changelog](vocabulary/CHANGELOG.md).
