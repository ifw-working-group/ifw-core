# Style guide

This is how IFW's documentation should read. It covers the docs site, the READMEs, the author guide, `ifw`'s messages, changelogs and release notes. The spec's rules are held to a stricter standard, described [below](#the-spec).

Coding agents can apply it with the [`ifw-copy` skill](../.claude/skills/ifw-copy/SKILL.md), which also checks that an edit didn't change a command, a link or a number.

## The voice

Write like someone who knows the subject explaining it to a colleague. Use full sentences that connect to each other, and let their length vary. Say what happens and why it matters to the reader, then move on to the next thing.

The examples in this guide show tone. Some are shortened, so don't paste them over a page, which may need facts that the example leaves out.

Here is the same passage before and after:

> **Before:** Every site does the same work. Each one finds the projects, reads the READMEs and classifies them again. A single device can have more than a thousand projects.

> **After:** Each of those sites has to find the projects, read the READMEs and classify everything from scratch. For a popular device that can mean more than a thousand projects, and when one of them adds support for a new revision, nobody goes back and updates every copy.

The second version is longer, but it's easier to follow because each sentence picks up where the last one stopped.

## Different pages, different registers

| Page | How it reads |
|---|---|
| Landing page | The most personality, with a light touch: confident, specific, and wry now and then. |
| About page and guides | The voice above. |
| Reference: CLI commands, the library, hardware pages | Terse, like a man page. |
| `ifw`'s messages | One line that says what is wrong and what to do about it. |
| Changelogs and release notes | What changed for the person upgrading, starting with a verb. |
| The spec | Exact. See [below](#the-spec). |

### The landing page

The personality goes in the body text. [Headings](#headings) stay plain here too, starting with the main one, which says what IFW is. If there is a joke, it should come from something musicians would recognize, and the page should still make sense to someone who misses it. One or two on the page is plenty.

> Is your hardware on the list?
>
> Probably: there are hundreds of devices, along with the chips and boards inside them.

Don't write it like a product launch ("Write it once. Listed everywhere.").

### Reference pages

People come here to look something up, so fragments and tables are fine, and a sentence can start with its verb.

> **Before:** Makes the changes that have one right answer, keeps your comments, then runs `ifw check` on the result. […] It never guesses. Anything that needs your judgment stays as an error or a warning.

> **After:** Fixes problems that have a single possible correction, then runs `ifw check`. Preserves comments.
>
> Problems without a single correction are reported as errors or warnings and left unchanged.

Keep any article or verb that the sentence would be unclear without.

### The spec

In [info-yaml-v1.md](../info-yaml-v1.md) and [validation.md](validation.md), the wording is the rule. Two people implementing it have to reach the same result, so repeating a term is better than varying it, and a stiff sentence is better than an ambiguous one. Don't restyle a rule in passing. If a rule is hard to read, change it in a pull request of its own, where the group can check that the meaning is the same.

## Headings

A heading tells the reader what they'll find in the section or what they can do there. Prefer the ordinary wording that other sites would use over something clever, and start with a verb when the section asks the reader to act.

These headings from the landing page were all replaced:

| Before | After | Why |
|---|---|---|
| Describe your firmware once | Open metadata standards for music hardware and software | A slogan. A newcomer couldn't tell what IFW is. |
| It takes about three commands | Get started with three commands | A wry remark, where the reader needs to know that this is how to start. |
| Decided in the open | Join the group | Praises how the group works. The section is there to invite people. |
| A catalog lists it | On a catalog site | A tiny sentence with a thing as its subject. A label only has to say where you're looking. |

Read the headings of a page in order, without the text. They should work as a table of contents. A question is fine when it's one the reader is asking, as in "Is your hardware on the list?".

## Habits to avoid

These make text sound generated, and they were all over the first draft of the site. One of them now and then does no harm, but several on a page do.

### Slogans and neat endings

Cut any sentence that only sums up the one before it or sounds good on its own. A section can end on its last useful fact.

> **Before:** One idea runs through it: **a file means the same thing everywhere.** The rules for reading are shared, and what you do with the result is yours.

> **After:** Every site should read a given file the same way, so the rules for parsing and validating it are part of the spec. How you rank, label or present projects is up to you.

### "X, not Y"

Setting up a contrast in order to knock half of it down is a tic: "Facts, not opinions", "It's a standard, not a product." Usually the half you mean is enough.

> **Before:** Show them as the author's statement, not as yours.

> **After:** Make it clear on the page that these come from the author.

Keep the contrast when readers are likely to believe the other half. "The badge doesn't mean that the file is valid" is useful, because people will assume it does. So is "IFW isn't a catalog" on the about page.

### Bullets with bold labels

A run of bullets that each start with a bold phrase and a colon or period chops an explanation into pieces, and the reader has to work out how they relate. Give the main point in a sentence or two, then use a short list if there are several parallel things left.

> **Before:**
>
> - **Your names, spelled your way.** Sites that read `info.yaml` take device names, revisions and makers from one shared list. A correction there reaches all of them.
> - **Fewer wrong installs.** Files name the exact revision they run on, so firmware for the first version isn't mistaken for firmware for the mk2.
> - **Facts about installing.** Files say what an install overwrites and which stock version it needs. Sites can show that before someone tries it.

> **After:** If your product is misspelled or filed under the wrong maker, you can fix it once and every site that reads `info.yaml` picks up the correction.
>
> The files also help people avoid bad installs, because they can say:
>
> - which revisions the firmware runs on
> - what an install overwrites
> - which stock version it needs

Lists are good for steps, checklists, options to choose from, and things to look up. Drop the bold labels and start each item with the thing itself. Bold is for the name of a button or field as it appears on screen, or for one warning that nobody should miss.

Don't swap the bullets for a wall of text. If a paragraph runs past four or five sentences, split it, or go back to a plain list.

### Clipped, stiff sentences

Several short declarative sentences in a row sound like a telegram. Join the ones that belong together with "because", "so", "but" or "which". Reword anything you wouldn't say out loud:

| Instead of | Write |
|---|---|
| From that follow the rest | (cut it) |
| what your repo says wins | if the two disagree, `ifw` keeps what's in your repo |
| changes that have one right answer | problems with only one possible fix |
| It is looked after by | It's maintained by |
| Your labels are your own, worked out from the facts by your own rules | You decide how to label projects |

### Smaller things to watch for

- Colons that build up to a reveal. A colon is fine before a list, an example or a definition.
- Things in threes, when there are really two or five.
- Files, sites and rules that act like people. "The file holds no opinions" can be "`info.yaml` has no fields for opinions".
- Em dashes. A comma, parentheses or a new sentence nearly always works.
- Words that sell or pad: seamless, powerful, robust, simply, easily, just, leverage, ensure, "it's worth noting".
- A closing paragraph that repeats the page.

Don't overcorrect. Made-up anecdotes, forced slang and exclamation marks sound just as false.

## Who is speaking

Never use "we", "us" or "our" for the people behind IFW. Name who is acting: "the Working Group", "a maintainer", "`ifw`", "sites that read the format". Contact lines name the address, so "email us" becomes "email hello@ifw-wg.org".

Call the reader "you". On the about page, where the reader could be anyone, name the group you mean instead: "authors", "musicians", "manufacturers". Invitations and contact lines still say "you" there, as in "If you'd rather not use GitHub, email hello@ifw-wg.org".

Don't use the passive to avoid "we". "It was decided that" leaves out who decided, which is the part readers want to know.

## Who is reading

| Pages | Assume they know | Explain |
|---|---|---|
| Author guides, site guides, reference | git, YAML, a terminal, their own device or site | IFW's own terms, such as slug, entry and host |
| Landing page, about page, brands guide | the music hardware they make or play | anything about code, files or GitHub, in a few words, and IFW's own terms |

The brands guide may be read by a product manager who has never opened a repo. Tell them what they can do by email, and which sections to hand to a developer. Those sections can then assume what the author guides assume.

If a page can do without a term, leave the term out. Otherwise explain it where the page first uses it, and use that same word from then on. Explain at most one per sentence, and give it a sentence of its own if an aside would get in the way. These wordings keep the pages consistent:

| Term | In a few words |
|---|---|
| repo | the folder, usually on GitHub, that holds a project's code |
| firmware | the software that runs inside a device |
| bootloader | the part of a device that loads new firmware |
| SDK | the kit developers use to write firmware for a device |
| slug | a device's short name in the hardware lists, such as `korg-nts-1-mk2` |
| host | a device, family or platform that a project runs on |
| platform | the chip, module or board that runs the firmware |
| entry | one project described by one `info.yaml`; a repo can hold several |
| spec | the document that defines the format |

## Facts

- State only what the spec, the code or a linked page supports. If you don't know, leave it out or ask.
- When you're editing for style and find something that looks wrong, raise it separately so that the correction gets reviewed as one.
- Be specific: "adds a topic to your GitHub repo" says more than "publishes your project".
- Say plainly what isn't finished. The spec is a draft and field names may change, and pages that ask people to adopt it should say so.
- Don't promise what sites will do. Whether and how a site lists a project is up to that site.
- A listing doesn't imply that a brand is involved or approves. `sold_as` doesn't promise that firmware works on both products.
- Name real projects and products only when it's true today and useful to the reader.

## Mechanics

- American spelling: license, behavior, color, normalize, recognize, judgment.
- Contractions are fine: it's, don't, isn't.
- Headings use sentence case.
- Link the words that describe the page. Avoid "here" and "this page".
- Put file names, fields, values and commands in `code`. Keep them exactly as they are, whatever their spelling.
- Spell out one to nine in prose. Use digits from 10 up, for versions and units (Node 22, 4 MB), and for numbered steps ("step 1").
- Every command and code example has to work as written.

Older files, including the spec and `ifw`'s messages, still use British spelling. Don't leave a file with a mix: when you edit its prose, convert all of it, or leave its spelling for later if the edit is only a line or two. A heading's anchor changes with its spelling, so check for links to it. Some of `ifw`'s messages are checked by tests or quoted in the docs, so change those together.

### Names

| Write | Notes |
|---|---|
| IFW | Explain it once on a page that newcomers land on: "IFW stands for instrument firmware". |
| the Instrument Firmware Working Group | "The Working Group" after the first mention. |
| `ifw` | The command. Its npm package is `instrument-firmware`. |
| `info.yaml` | The file. "An `info.yaml`", or "the file" once it's clear. |
| the hardware lists | "Registry" only for the folder and the package. |
| the features vocabulary | A single item in it is a "term". |
| altstrument | Lowercase, even at the start of a sentence. |
| authors, brands, sites | "Consumer" is the spec's word for anything that reads the files. Explain it before using it in a guide. |

## Before you're done

Read the page out loud, or imagine doing so. Then ask:

1. Would a person say this sentence to a colleague?
2. Could any sentence be cut without losing a fact?
3. Is everything it says still true, with the same conditions as before?
