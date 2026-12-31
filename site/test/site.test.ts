import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as core from '../../packages/ifw/src/core.js';
import check from '../../packages/ifw/src/commands/check.js';
import initCommand from '../../packages/ifw/src/commands/init.js';
import plugins from '../../packages/ifw/src/commands/plugins.js';
import { loadRegistry } from '../../packages/ifw/src/lib/hardware.js';
import { commandReference, flag, readCommand } from '../scripts/cli.js';
import { pathOf, siteRecords } from '../scripts/hardware.js';
import { rewriteLinks, rewriteTarget, toPage } from '../scripts/markdown.js';
import { pageMarkdown } from '../scripts/page-markdown.js';
import { PAGES, ROUTES } from '../scripts/pages.js';
import worker, { wantsMarkdown } from '../src/worker.js';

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
  const init = commandReference(await readCommand(initCommand as never));
  assert.ok(init.includes('(`--no-skills` to skip it)'), 'bare flags in descriptions are code');
  assert.doesNotMatch(init.replace(/`[^`]*`/g, ''), /--[a-z]/);
});

test('subcommands are read too', async () => {
  const command = await readCommand(plugins as never);
  assert.equal(command.default, 'list');
  assert.ok(command.subCommands.some((sub) => sub.name === 'ifw plugins add'));
  assert.match(commandReference(command), /## `ifw plugins add`[\s\S]*ifw plugins add <plugin>/);
});

test('the agent skill sends agents to the author guide on this site', () => {
  const { route } = PAGES.find((page) => page.source === 'docs/author-guide.md')!;
  for (const file of ['skills/ifw/SKILL.md', 'src/lib/skills.ts']) {
    assert.ok(readFileSync(join(root, 'packages/ifw', file), 'utf8').includes(`https://ifw-wg.org${route}index.md`), file);
  }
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

test('a built page becomes Markdown, without the parts that are only for the screen', () => {
  const page = pageMarkdown(
    `<head><meta name="description" content="D"></head><body><nav>Menu</nav><main><h1>T</h1>
    <h2 id="a">A</h2><a class="sl-anchor-link" href="#a"><span class="sr-only">Section titled A</span></a>
    <p>See <a href="/x/?a=1&amp;b=2">x</a> <img src="/i.svg" alt="i">.</p><p hidden>Hidden</p>
    <dl><div><dt>Slug</dt><dd><code>s</code></dd></div><div><dt>Maker</dt><dd>M</dd></div></dl>
    <pre data-language="yaml"><code><div class="ec-line"><div>a:</div></div><div class="ec-line"><div>
</div></div><div class="ec-line"><div>  b: 1</div></div></code></pre>
    <button>Copy</button><footer>Edit page</footer></main></body>`,
    '/p/',
    'https://example.org',
  );
  assert.deepEqual([page.title, page.description, page.url], ['T', 'D', 'https://example.org/p/']);
  assert.equal(page.body, '# T\n\n## A\n\nSee [x](https://example.org/x/?a=1&b=2) ![i](https://example.org/i.svg).\n\n- Slug: `s`\n- Maker: M\n\n```yaml\na:\n\n  b: 1\n```\n');
  assert.throws(() => pageMarkdown('<main><h1>T</h1></main>', '/p/', 'https://example.org'), /expected/);
});

test('the badge is the same picture from us and from shields.io', () => {
  const badge = JSON.parse(readFileSync(join(root, 'site/public/badge.json'), 'utf8')) as Record<string, unknown>;
  const svg = readFileSync(join(root, 'site/public/badge.svg'), 'utf8');
  assert.equal(badge.schemaVersion, 1);
  for (const part of [`aria-label="${badge.label}: ${badge.message}"`, `fill="#${badge.color}"`, Buffer.from(String(badge.logoSvg)).toString('base64')]) assert.ok(svg.includes(part), part);
});

test('only a client that asks for Markdown gets it', () => {
  for (const accept of ['text/markdown', 'text/markdown, */*', 'text/markdown;q=0.9, text/html;q=0.8', 'text/html, Text/Markdown']) assert.ok(wantsMarkdown(accept), accept);
  for (const accept of [null, '', '*/*', 'text/*', 'text/html,application/xhtml+xml,*/*;q=0.8', 'text/html, text/markdown;q=0.5', 'text/markdown;q=0']) assert.ok(!wantsMarkdown(accept), String(accept));
});

test('the Worker serves the Markdown beside a page, and the static file for anything else', async () => {
  const files: Record<string, string> = { '/a/': 'html', '/a/index.md': 'markdown' };
  const ASSETS = {
    fetch: async (request: Request) => {
      const body = files[new URL(request.url).pathname];
      return new Response(body ?? 'not found', { status: body ? 200 : 404 });
    },
  };
  const get = async (path: string, accept: string, method = 'GET') => {
    const response = await worker.fetch(new Request(`https://example.org${path}`, { method, headers: { accept } }), { ASSETS });
    assert.equal(response.headers.get('vary'), 'Accept');
    return `${response.status} ${await response.text()}`;
  };
  assert.equal(await get('/a/', 'text/markdown'), '200 markdown');
  assert.equal(await get('/a/?q=1', 'text/markdown'), '200 markdown');
  assert.equal(await get('/a/', 'text/html'), '200 html');
  assert.equal(await get('/a/', 'text/markdown', 'POST'), '200 html');
  assert.equal(await get('/none/', 'text/markdown'), '404 not found');
});
