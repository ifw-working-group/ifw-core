import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as core from '../../packages/ifw/src/core.js';
import check from '../../packages/ifw/src/commands/check.js';
import plugins from '../../packages/ifw/src/commands/plugins.js';
import { loadRegistry } from '../../packages/ifw/src/lib/hardware.js';
import { commandReference, flag, readCommand } from '../scripts/cli.js';
import { pathOf, siteRecords } from '../scripts/hardware.js';
import { rewriteLinks, rewriteTarget, toPage } from '../scripts/markdown.js';
import { PAGES, ROUTES } from '../scripts/pages.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const docs = join(root, 'site/src/content/docs');
const target = (link: string, source: string) => rewriteTarget(link, source, ROUTES, root);

test('links between repo files become links between pages, or to GitHub', () => {
  assert.equal(target('docs/validation.md#warnings', 'info-yaml-v1.md'), '/reference/validation/#warnings');
  assert.equal(target('../info-yaml-v1.md#3-site-extensions', 'plugins/README.md'), '/reference/spec/#3-site-extensions');
  assert.equal(target('../packages/ifw/README.md#the-library-instrument-firmwarecore', 'docs/validation.md'), '/reference/library/');
  assert.equal(target('README.md', 'vocabulary/TERMS.md'), 'https://github.com/ifw-working-group/ifw-core/blob/main/vocabulary/README.md');
  assert.equal(target('../conformance/', 'docs/validation.md'), 'https://github.com/ifw-working-group/ifw-core/tree/main/conformance');
  assert.equal(target('#44-identity', 'info-yaml-v1.md'), '#44-identity');
  assert.equal(target('https://example.org/a.md', 'info-yaml-v1.md'), 'https://example.org/a.md');
  assert.throws(() => target('no-such-file.md', 'info-yaml-v1.md'), /points at nothing/);
});

test('links in code are left alone', () => {
  const shout = (text: string) => rewriteLinks(text, (link) => link.toUpperCase());
  assert.equal(shout('[a](b) `[a](b)` [c](d "t")'), '[a](B) `[a](b)` [c](D "t")');
  assert.equal(shout('```md\n[a](b)\n```\n[a](b)'), '```md\n[a](b)\n```\n[a](B)');
});

test('the heading becomes the title', () => {
  const page = { source: 'info-yaml-v1.md', route: '/x/', description: 'D' };
  assert.match(toPage('<!-- note -->\n\n# `a`: "b"\n\nText.\n', page, ROUTES, root), /^---\ntitle: "a: \\"b\\""\ndescription: "D"\n[\s\S]*---\n\nText\.\n$/);
  assert.throws(() => toPage('No heading', page, ROUTES, root), /expected the file to start/);
});

test('a command page has every argument and option the command has', async () => {
  const command = await readCommand(check as never);
  const text = commandReference(command);
  assert.match(text, /^```sh\nifw check \[options\] \[paths\]\n```/);
  for (const [name] of command.args) assert.ok(text.includes(name), name);
  assert.ok(text.includes('`--format <pretty\\|json\\|github>`'));
  assert.equal(flag('yes', { type: 'boolean', alias: 'y' }), '`-y`, `--yes`');
});

test('subcommands are read too', async () => {
  const command = await readCommand(plugins as never);
  assert.equal(command.default, 'list');
  assert.ok(command.subCommands.some((sub) => sub.name === 'ifw plugins add'));
  assert.match(commandReference(command), /## `ifw plugins add`[\s\S]*ifw plugins add <plugin>/);
});

test('the library page names every function and constant the library exports', () => {
  const page = readFileSync(join(docs, 'reference/library.mdx'), 'utf8');
  assert.deepEqual(Object.keys(core).filter((name) => !page.includes(`\`${name}\``)), []);
});

test('every hardware record has a page, and links only to records that have one', () => {
  const reg = loadRegistry();
  const records = siteRecords(reg);
  assert.equal(records.length, reg.records.filter((record) => record.status !== 'withdrawn').length);
  const paths = new Set(records.map((record) => record.path));
  assert.equal(paths.size, records.length);
  for (const record of records) {
    const refs = [...record.facts.flatMap((fact) => fact.refs ?? []), ...record.lists.flatMap((list) => list.refs), ...record.soldAs.flatMap((sold) => sold.ref ?? [])];
    for (const ref of refs) assert.ok(paths.has(ref.path), `${record.slug} links to ${ref.path}`);
    for (const fact of record.facts) assert.ok(!fact.value?.includes('[object'), `${record.slug}: ${fact.label}`);
  }
  assert.equal(pathOf({ type: 'dev', slug: 'daisy-seed' }), '/hardware/devices/daisy-seed/');
});

test('the landing page and its header link to pages that exist', () => {
  const generated = new Set(['/hardware/', '/reference/cli/', ...PAGES.map((page) => page.route)]);
  const links = ['landing/Landing.astro', 'SocialIcons.astro'].flatMap((file) =>
    [...readFileSync(join(root, 'site/src/components', file), 'utf8').matchAll(/(?:href|action)(?:=|: )["'](\/[^"'?#]*)(?:[?#]([^"']*))?["']/g)],
  );
  assert.ok(links.length > 15);
  for (const [, path, hash] of links) {
    if (generated.has(path!)) continue;
    const page = ['.md', '.mdx'].map((extension) => join(docs, `${path!.slice(1, -1)}${extension}`)).find((file) => existsSync(file));
    assert.ok(page, path);
    if (!hash) continue;
    const headings = [...readFileSync(page, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, text]) => text!.toLowerCase().replace(/[^\w -]/g, '').replace(/ /g, '-'));
    assert.ok(headings.includes(hash), `${path}#${hash}`);
  }
});

test('the whole info.yaml examples on the site are valid', () => {
  let found = 0;
  for (const file of readdirSync(join(docs, 'guides'))) {
    const page = join(docs, 'guides', file);
    for (const [, yaml] of readFileSync(page, 'utf8').matchAll(/```yaml title="info\.yaml"\n([\s\S]*?)```/g)) {
      found += 1;
      const { rejected, dropped, warnings } = core.ingest({ entry: core.parseInfo('info.yaml', yaml!) });
      assert.deepEqual({ rejected, dropped, warnings }, { rejected: [], dropped: [], warnings: [] }, page);
    }
  }
  assert.equal(found, 1);
  const home = core.ingest({ entry: core.parseInfo('info.yaml', readFileSync(join(root, 'site/examples/info.yaml'), 'utf8')) });
  assert.deepEqual([home.rejected, home.dropped, home.warnings], [[], [], []]);
});
