/**
 * Writes the site's generated pages and data from the rest of the repo:
 *
 *   pnpm --filter ifw-site generate
 *
 * - the spec, the validation rules, the author guide and the other files in
 *   pages.ts, as Starlight pages
 * - one page per `ifw` command, from the command's own definition and the
 *   prose in src/cli/<command>.md
 * - the hardware lists, as data for src/pages/hardware/
 *
 * Everything it writes is gitignored; `dev` and `build` run it first. It fails
 * when a command has no prose, when prose has no command, or when a link in a
 * repo file points at nothing.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CommandDef } from 'citty';
import { parse } from 'yaml';
import { commandReference, readCommand, type Command } from './cli.js';
import { siteRecords } from './hardware.js';
import { GITHUB, frontmatter, plain, toPage } from './markdown.js';
import { PAGES, ROUTES } from './pages.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const site = join(root, 'site');
const docs = join(site, 'src/content/docs');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

// ---- the repo's Markdown files ----
for (const page of PAGES) write(join(docs, `${page.route.slice(1, -1)}.md`), toPage(read(page.source), page, ROUTES, root));

// ---- the CLI ----
const cliOut = join(docs, 'reference/cli');
rmSync(cliOut, { recursive: true, force: true });

const commandsDir = join(root, 'packages/ifw/src/commands');
const commands = new Map<string, Command>();
for (const file of readdirSync(commandsDir).sort()) {
  const name = file.replace(/\.ts$/, '');
  const { default: definition } = (await import(join(commandsDir, file))) as { default?: CommandDef };
  // Part of another command, such as hardware-update.ts, which hardware.ts runs.
  if (!definition) continue;
  const command = await readCommand(definition);
  if (command.name !== `ifw ${name}`) throw new Error(`packages/ifw/src/commands/${file} defines \`${command.name}\``);
  commands.set(name, command);
}

const prose = readdirSync(join(site, 'src/cli')).map((file) => file.replace(/\.md$/, ''));
const missing = [...commands.keys()].filter((name) => !prose.includes(name));
const stale = prose.filter((name) => name !== 'index' && !commands.has(name));
if (missing.length) throw new Error(`write site/src/cli/<command>.md for: ${missing.join(', ')}`);
if (stale.length) throw new Error(`site/src/cli/ describes commands ifw doesn't have: ${stale.join(', ')}`);

/** The order authors meet the commands in. The rest follow, by name. */
const ORDER = ['init', 'check', 'fix', 'publish', 'hardware', 'vocabulary'];
const order = (name: string): number => (ORDER.indexOf(name) + 1 || ORDER.length + 1);

const { version } = JSON.parse(read('packages/ifw/package.json')) as { version: string };
/** Bump files for the CLI: changes on main that no release has yet. */
const pending = readdirSync(join(root, '.bumpy')).filter((file) => {
  if (!file.endsWith('.md') || file === 'README.md') return false;
  const head = /^---\n([\s\S]*?)\n---/.exec(read(`.bumpy/${file}`));
  const bump = (head && (parse(head[1]!) as Record<string, string> | null))?.['instrument-firmware'];
  return bump !== undefined && bump !== 'none';
});
const versionNote = pending.length
  ? `Describes \`ifw\` ${version} and ${pending.length === 1 ? 'one change' : `${pending.length} changes`} on \`main\` that ${pending.length === 1 ? "isn't" : "aren't"} released yet.`
  : `Describes \`ifw\` ${version}.`;

/** Fills one `<!-- name -->` marker, which the prose must have. */
function fill(text: string, file: string, name: string, content: string): string {
  const marker = `<!-- ${name} -->`;
  if (!text.includes(marker)) throw new Error(`site/src/cli/${file} needs a \`${marker}\` line`);
  return text.replace(marker, () => content);
}

for (const [name, command] of commands) {
  const text = fill(read(`site/src/cli/${name}.md`), `${name}.md`, 'reference', commandReference(command));
  write(
    join(cliOut, `${name}.md`),
    `${frontmatter({
      title: command.name,
      description: plain(command.description),
      editUrl: `${GITHUB}/edit/main/site/src/cli/${name}.md`,
      sidebar: { order: order(name) },
    })}${text}\n\n---\n\n${versionNote} Options come from the command's [source](${GITHUB}/blob/main/packages/ifw/src/commands/${name}.ts).\n`,
  );
}

const table = ['| Command | |', '|---|---|', ...[...commands].map(([name, command]) => `| [\`${command.name}\`](/reference/cli/${name}/) | ${command.description} |`)].join('\n');
write(
  join(cliOut, 'index.md'),
  `${frontmatter({
    title: 'ifw command line',
    description: 'Install ifw, the CLI that writes, checks, fixes and publishes info.yaml files, and find each of its commands.',
    editUrl: `${GITHUB}/edit/main/site/src/cli/index.md`,
    sidebar: { label: 'Overview', order: 0 },
  })}${fill(fill(read('site/src/cli/index.md'), 'index.md', 'commands', table), 'index.md', 'version', versionNote)}`,
);

// ---- the hardware lists ----
const records = siteRecords();
write(join(site, 'src/data/hardware.json'), JSON.stringify(records));

// ---- the logo ----
write(join(site, 'public/favicon.svg'), read('logo/favicon.svg'));
write(join(site, 'src/assets/ifw-mark-black.svg'), read('logo/ifw-mark-black.svg'));
write(join(site, 'src/assets/ifw-mark-white.svg'), read('logo/ifw-mark-white.svg'));
writeFileSync(join(site, 'public/social.png'), readFileSync(join(root, 'logo/ifw-social-1280x640.png')));

console.log(`generated ${PAGES.length} pages, ${commands.size} commands and ${records.length} hardware records`);
