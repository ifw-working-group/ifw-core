# Contributing

Thanks for helping. This repo holds a spec, the data it refers to, and a CLI, and each changes in its own way. Find the kind of change you have below.

Questions and early ideas go in [Discussions](https://github.com/ifw-working-group/ifw-core/discussions). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems are reported privately: see [SECURITY.md](SECURITY.md).

## Set up

You need Node 22 (see [.node-version](.node-version)) and pnpm 10, which `corepack enable` provides.

```sh
git clone https://github.com/ifw-working-group/ifw-core.git
cd ifw-core
corepack enable
pnpm install
pnpm test          # schemas, hardware lists and vocabulary
pnpm typecheck
pnpm test:ifw      # the CLI's own tests
```

`pnpm ifw <args>` runs the CLI from source.

## Adding or fixing hardware

The [hardware lists](registry/) (manufacturers, devices, families and platforms) grow all the time, and they are the easiest place to start. If you only want to ask for a record, [open a hardware request](https://github.com/ifw-working-group/ifw-core/issues/new?template=hardware-record.yml).

To add one yourself:

1. Check it isn't there already: `pnpm ifw hardware <name>` searches slugs, aliases and names.
2. Mint its id: `pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>"`. Never write an id by hand.
3. Fill in the fields. The [schemas](schemas/) and [spec §5](info-yaml-v1.md#5-hardware-lists) say what each one means; existing records of the same type are good models.
4. List the pages that back the facts in `sources`: the maker's own pages where they exist, otherwise neutral references (datasheets, official repositories, standards registries, Wikidata, Wikipedia). Never a catalog or site that consumes these lists.
5. Run `pnpm test`.
6. Add a [bump file](#bump-files): `pnpm bumpy add --packages "ifw-registry:patch" --message "Adds the <Name>."`. The hardware lists have [releases of their own](registry/README.md#releases), so a new record doesn't need a release of `ifw`. If you'd rather not, a maintainer will add it.

Ids are permanent. To rename a record, move the old slug into `aliases`. A duplicate gets `replaced_by`, and a mistake gets `status: withdrawn`; neither is deleted. The full rules are in [GOVERNANCE.md](GOVERNANCE.md#hardware-lists).

If you make the hardware, a pull request about your own products is the strongest source there is. Say so in the pull request.

## Proposing a `features` term

New terms start as an issue, not a pull request: [propose a term](https://github.com/ifw-working-group/ifw-core/issues/new?template=vocabulary-term.yml). A term has to pass the rules in [vocabulary/README.md](vocabulary/README.md#what-makes-a-term), and the proposal needs evidence that projects use it. Once it is agreed, the pull request changes [vocabulary/features.json](vocabulary/features.json), regenerates [TERMS.md](vocabulary/TERMS.md) with `pnpm vocabulary:md`, and adds a [bump file](#bump-files): `pnpm bumpy add --packages "ifw-vocabulary:minor" --message "Adds \`<term>\`."`. The vocabulary has [releases of its own](vocabulary/README.md#releases), so a new term doesn't need a release of `ifw`, and bumpy writes the [changelog](vocabulary/CHANGELOG.md) from the bump file.

## Changing the spec or schemas

Open an issue first ([propose a spec change](https://github.com/ifw-working-group/ifw-core/issues/new?template=spec-change.yml)) so the Working Group can discuss it before anyone writes it. Typos and broken links don't need one.

A pull request that changes the spec keeps these in step:

- [info-yaml-v1.md](info-yaml-v1.md), the spec;
- the [JSON Schemas](schemas/), with a fixture in [test/fixtures/](test/fixtures/) for each new rule, under `valid/`, `warning/` or `invalid/`;
- [docs/validation.md](docs/validation.md), if an error or warning changes;
- `ifw` and its tests, if the CLI checks or fixes the rule;
- the [author guide](packages/ifw/guide/author-guide.md), if authors need to know.

## Changing `ifw`

Bug reports and fixes are welcome without discussion. For a new command or option, open an issue first. The CLI's layout and how checking works are in [packages/ifw/README.md](packages/ifw/README.md). Add a test for each behaviour you change, and run `pnpm typecheck` and `pnpm test` in `packages/ifw`. Each pull request that touches the CLI gets a preview build; the bot comments with the `npx` command.

## Adding or changing a site plugin

A site's plugin lives in [plugins/](plugins/), one folder per site: its extension schema, and optionally how `ifw publish` asks the site for a listing, a seed and checks. A pull request adding one is what makes a site's extension public knowledge. Start with a [site plugin issue](https://github.com/ifw-working-group/ifw-core/issues/new?template=site-plugin.yml), so the Working Group knows the site is asking for it ([GOVERNANCE.md](GOVERNANCE.md#site-plugins)). [plugins/README.md](plugins/README.md) is the guide: what belongs in a block, the manifest, examples, and how to try a plugin before it is released. Each plugin is its own package, `ifw-plugin-<name>`, with its own bump files and releases.

## Changing the docs site

[ifw-wg.org](https://ifw-wg.org/) is an [Astro](https://astro.build/) site in [site/](site/), built with [Starlight](https://starlight.astro.build/).

```sh
pnpm docs:dev      # http://localhost:4321/, after generating the pages below
pnpm docs:test
pnpm docs:build    # what CI runs: also checks types and every internal link
```

Much of it is generated from the rest of the repo by [site/scripts/generate.ts](site/scripts/generate.ts), so edit the source, not the page. Run `pnpm docs:dev` again to see a change to one of these:

| Pages | Edit |
|---|---|
| The spec, validation, schemas, features, "Writing an info.yaml" and "Site plugins" | the Markdown files listed in [site/scripts/pages.ts](site/scripts/pages.ts) |
| A command's arguments and options | the command in [packages/ifw/src/commands/](packages/ifw/src/commands/) |
| A command's explanation and examples | [site/src/cli/](site/src/cli/). A new command needs a file here, or the build fails |
| Hardware pages | [registry/](registry/) |
| The landing page | [site/src/components/landing/](site/src/components/landing/) and [site/examples/info.yaml](site/examples/info.yaml) |
| Everything else | [site/src/content/docs/](site/src/content/docs/), and the code examples in [site/examples/](site/examples/) |

For tools and coding agents, the build also writes each page as Markdown, `llms.txt`, and files under `.well-known/` that point to the `ifw` skill and the published data ([site/scripts/agents.ts](site/scripts/agents.ts)). A new page in the sidebar is picked up by itself. [site/src/worker.ts](site/src/worker.ts) serves the Markdown at a page's own address when a client asks for `text/markdown`. [site/public/robots.txt](site/public/robots.txt) says what crawlers may do.

Each pull request from a branch of this repo gets a preview of the site, linked from its "View deployment" button. Merging to `main` deploys the site ([.github/workflows/site.yml](.github/workflows/site.yml)). It needs no bump file.

## Bump files

`ifw` is released to npm as `instrument-firmware` with [bumpy](https://github.com/dmno-dev/bumpy). A pull request that changes what the package ships carries a bump file: a short Markdown file in [.bumpy/](.bumpy/) that names the bump level and says what changed, for the changelog. That means changes to `packages/ifw` (except its tests, examples and README) and to the schemas, which the package carries a copy of. A change to the hardware lists carries one for `ifw-registry`, a change to the vocabulary one for `ifw-vocabulary`, and a change to a site plugin one for `ifw-plugin-<name>`. CI checks for it and comments the release plan on the pull request.

```sh
pnpm bumpy add                                  # asks which bump and what to say
pnpm bumpy add --packages "instrument-firmware:patch" --message "<what changed, for people who use ifw>"
```

While the package is below 1.0, a change that could make existing files fail `ifw check`, or change a command's behaviour, is `minor`; anything else is `patch`. For the hardware lists, new and corrected records are `patch`, and a change to what records can say is `minor`. For the vocabulary, a new term is `minor`, a rename or removal is `major`, and a clearer definition is `patch`. Write the message for people who use `ifw`, not for reviewers. If the scope of the pull request changes, update its bump file.

## Releases

Maintainers don't publish by hand. When pull requests with bump files are merged, the release workflow ([.github/workflows/release.yml](.github/workflows/release.yml)) opens or updates a "Versioned release" pull request with the new version and changelog. Merging it stages the package on npm with provenance, and creates the git tag and the GitHub release; a maintainer then approves the staged release on npmjs.com with 2FA. A site plugin's release is a GitHub release only, tagged `ifw-plugin-<name>@<version>`, with the plugin's files attached; the hardware lists' and the vocabulary's are the same, tagged `ifw-registry@<version>` and `ifw-vocabulary@<version>`. The CLI's release stays the repo's Latest. The workflow publishes through npm trusted publishing, with no token. That trust is configured with [fledgling](https://github.com/dmno-dev/fledgling) from the `fledgling` block in the root `package.json`: if the workflow or environment name changes, update it there and run `npx fledgling sync`.

## Writing

[docs/style-guide.md](docs/style-guide.md) says how the docs, the site and `ifw`'s messages should read: plain facts, in full sentences that a person would say, with American spelling. Most of it is before-and-after examples. If you use a coding agent, the [`ifw-copy` skill](.claude/skills/ifw-copy/SKILL.md) applies the guide to the pages you name and checks that commands, links and numbers survived. Claude Code finds it by itself; tell other agents to read the file.

## Pull requests

- Keep one change per pull request, and say what it changes and why.
- `pnpm test` and `pnpm typecheck` must pass; CI runs them on every pull request.
- Link the issue it closes, if there is one.

## Licence of contributions

By contributing, you agree that your contribution is licensed under the licence of the part of the repo it changes: MIT for code, CC BY 4.0 for the spec and documentation, CC0 1.0 for schemas and data. The [README](README.md#licence) has the details.
