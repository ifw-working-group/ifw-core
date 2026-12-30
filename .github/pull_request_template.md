## What and why

<!-- What this changes, and why. Link the issue it closes: "Closes #123". -->

## Area

- [ ] Spec or schemas (discussed in an issue first; the spec, schemas, fixtures and validation rules change together)
- [ ] Hardware lists (`registry/`)
- [ ] `features` vocabulary (agreed in an issue first; `TERMS.md` regenerated and the changelog updated)
- [ ] `ifw` CLI
- [ ] Documentation only

## Checks

- [ ] `pnpm test` and `pnpm typecheck` pass
- [ ] If this changes what `ifw` ships (the CLI, schemas or vocabulary), the hardware lists or a site plugin, it has a bump file in `.bumpy/` for that package (`pnpm bumpy add`)
- [ ] New or changed hardware records cite their `sources`, and their ids came from `pnpm registry:new`
- [ ] I've read [CONTRIBUTING.md](https://github.com/ifw-working-group/ifw-core/blob/main/CONTRIBUTING.md), and my contribution is licensed as it describes
