# Security policy

## Reporting a vulnerability

Report it privately through GitHub: on this repo's **Security** tab, choose **Report a vulnerability** ([direct link](https://github.com/ifw-working-group/ifw-core/security/advisories/new)). Please don't open a public issue, pull request or discussion about it.

Say what is affected, how to reproduce it, and what an attacker could do with it. A maintainer will reply within a week. We'll agree a disclosure date with you, and credit you in the advisory unless you'd rather not be named.

## What is in scope

- **`ifw`**, the CLI in [packages/ifw](packages/ifw/). It runs on authors' machines, reads repos, calls the forge's API and `gh`, and downloads extension schemas with `--online`. For example: a crafted `info.yaml`, `.ifw.yaml`, plugin or forge response that makes it run code, read or write outside the repo, leak a token, or hang.
- **The spec's consumer rules** in [docs/validation.md](docs/validation.md) and the [spec](info-yaml-v1.md). Every site that reads `info.yaml` follows them, so a gap there affects them all. For example: a way to get a tampered release asset offered as genuine, to get past the `sha256` rules, or to make a small file expand into a huge one when parsed.
- **The JSON Schemas** in [schemas/](schemas/), where a schema accepts something the consumer rules say must be rejected.
- **This repo's GitHub workflows.**

Out of scope: problems in a particular site, installer or firmware project that reads `info.yaml` (report them to that project), and the accuracy of hardware records (open an issue).

## Supported versions

Everything here is a draft. Fixes go to the `main` branch only.
