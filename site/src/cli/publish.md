Makes a project findable. With no site named, it adds the `instrument-firmware` topic to your GitHub repo, which crawlers search for. With a site, it asks that one site to list the project.

<!-- reference -->

## Before it does anything

- The entry must pass [`ifw check`](/reference/cli/check/).
- The file must be committed and pushed, because sites read it from the repo.
- An entry that says `draft: true` or `listing: none` is not published.
- It needs the [GitHub CLI](https://cli.github.com/), signed in. It acts under your account, so it shows what it will do and asks.

## Examples

```sh
ifw publish --dry-run       # show what would change
ifw publish                 # add the topic
ifw publish altstrument     # ask one site, after `ifw plugins add altstrument`
```

A request to a site is a pointer: the repository, the path of the file, the commit and the entry id. The site reads the file itself, and decides whether to list the project. If the file has no `id`, `ifw` works one out from the repo and folder and sends that.

A site gets one request per entry, so each project in a monorepo can be sent. If an open issue already asks for the same entry, `ifw` links to it and sends nothing.

## Telling people

You can also [add a badge](/guides/authors/#add-a-badge) to your README.

## Projects that aren't on GitHub

Crawlers only search GitHub topics for now. Give a site your repo's URL instead, through its own request form.
