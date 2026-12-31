---
name: ifw-copy
description: Write or copy-edit IFW's own prose (docs site pages, landing page, READMEs, guides, CLI help and messages, changelogs) so that it follows docs/style-guide.md and doesn't sound machine-written. Use it whenever you add or change user-facing text in this repo, even as a small part of a code change, and when someone asks to humanize, polish, tighten, proofread or review the copy. Not for filling in a project's info.yaml; that's the `ifw` skill.
---

# Writing and editing IFW's copy

[docs/style-guide.md](../../../docs/style-guide.md) has the rules and the examples. Read all of it before you change any text. If this file and the guide disagree, follow the guide.

By default, edit the files directly and then report. If the user asked for a review or for suggestions, list the problems with proposed wording and leave the files alone.

## Find the source

Some pages on the site are generated, and edits to them are lost. Check the table under "Changing the docs site" in [CONTRIBUTING.md](../../../CONTRIBUTING.md) for the file to edit. A file that git ignores is a generated one.

Text also hides outside Markdown: strings in `.astro` components, page `title` and `description` fields, option descriptions in `packages/ifw/src/commands/`, and issue templates.

Stay within the files the user named. If they named none, use the ones changed on this branch (`git diff --name-only origin/main...HEAD`).

## Edit

1. Read the whole page and work out who it is for, using "Different pages, different registers" and "Who is reading" in the guide.
2. Write down what the page tells the reader, section by section. This is what has to survive.
3. Rewrite whole sections from those points. Swapping words inside the existing sentences keeps the rhythm that made them sound generated, so work a paragraph at a time.
4. Reread it as the reader. Look for the habits the guide lists, including in the sentences you just wrote: slogans and "X, not Y" contrasts are easy to reintroduce.
5. Read the headings and labels on their own, in order, and check them against "Headings" in the guide. They attract slogans more than body text does, and a clever one usually has a plainer version that tells the reader more.

Before rewriting a section, decide whether it needs it. If it already reads well, leave it alone: a smaller diff is easier to review, and rewriting for its own sake makes text worse.

The facts have to stay the same. Rewriting makes it easy to turn "may" into "will", drop a condition, soften a claim with "usually", or add a plausible reason that nobody checked. Making a vague sentence specific is a new claim too: "asks about the rest" once became "asks about anything it couldn't find", which `ifw init` doesn't do. Check those against the code. The only things to add are those the guide asks for, such as a term's explanation or the note that the spec is a draft, and only if the repo supports them. List them in your report. If a passage is unclear, look in the spec or the code for what it means. If you still can't tell, keep the original wording and mention it in your report. The same goes for something that looks wrong: report it instead of quietly correcting it.

Don't change code blocks, commands, field names, URLs, quoted output, license names or text that readers are meant to copy unless that's the task. The spec's rules are off limits in a copy edit, as the guide explains.

## Check

Compare each file with the version in git:

```sh
node .claude/skills/ifw-copy/scripts/compare.mjs <file>...          # against HEAD
node .claude/skills/ifw-copy/scripts/compare.mjs --base <ref> <file>...
```

It lists code blocks, inline code, links, numbers and headings that were added or removed. Some differences are fine, such as a repeated `ifw` that is now a pronoun, but you should be able to explain each one. It can't see a changed meaning, so also read the old and new text side by side for lost conditions and for claims that got stronger or weaker.

If a heading changed, its anchor did too. Search the repo for links to the old one. For anything on the docs site, run `pnpm docs:build`, which fails on broken internal links. For `ifw`'s messages, run `pnpm test:ifw`, and check whether the docs quote the message.

## Report

Keep it short:

- the files you changed, and the main thing that changed in each
- facts or explanations you added, and where each comes from
- anything you were unsure about, or that looked factually wrong, with its location
- headings whose anchors changed
- the checks you ran and their results

Don't commit unless the user asks.
