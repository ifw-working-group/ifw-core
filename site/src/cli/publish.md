Helps sites find your project. Without a site's name, it adds the `instrument-firmware` topic to your GitHub repo, which crawlers search for. With one, it asks that site to list the project.

<!-- reference -->

## Before it does anything

- The entry must pass [`ifw check`](/reference/cli/check/).
- The file must be committed and pushed, because sites read it from the repo.
- An entry that says `draft: true` or `listing: none` is not published.
- You need to be signed in to the [GitHub CLI](https://cli.github.com/). `ifw publish` acts under your account, so it shows what it will do and asks first.

## Examples

```sh
ifw publish --dry-run       # show what would change
ifw publish                 # add the topic
ifw publish altstrument     # ask one site, after `ifw plugins add altstrument`
```

A request to a site contains only the repository, the path of the file, the commit and the entry id. The site reads the file itself and decides whether to list the project. If the file has no `id`, `ifw` computes one from the repo and folder and sends that.

Each entry is a separate request, so you can send every project in a monorepo. If an open issue already asks for the same entry, `ifw` links to it and sends nothing.

## Add a badge

To show that your repo has an `info.yaml`, you can also [add a badge](/guides/authors/#add-a-badge) to your README.

## Projects that aren't on GitHub

For now, crawlers only search GitHub topics. For a repo hosted somewhere else, use the site's own request form to send it the URL.
