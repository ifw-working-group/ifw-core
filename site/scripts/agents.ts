/**
 * Writes what tools and agents read, into the built site:
 *
 *   pnpm --filter ifw-site build      (its last step)
 *
 * - `<page>/index.md`: every page as Markdown. src/worker.ts serves it at the
 *   page's own address to a client that asks for `text/markdown`
 * - `llms.txt`: what the site has, and where (https://llmstxt.org/), in the
 *   order of the sidebar. `llms-full.txt`: all of the docs in one file
 * - `.well-known/agent-skills/`: the skill that `ifw skills` installs
 * - `.well-known/api-catalog`: the data on the schema host (RFC 9727)
 * - `.well-known/ai-catalog.json`: the skill and the data, for registries of
 *   such things (https://agenticresourcediscovery.org/)
 * - `_headers`: the types of these files, and the home page's links to them
 *
 * robots.txt is in public/. It fails when a page has no title or description,
 * or when the sidebar leaves a docs page out.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Element } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toString } from 'hast-util-to-string';
import { parse } from 'yaml';
import { TYPE_DIRS } from '../../packages/ifw/src/lib/hardware.js';
import { HARDWARE_TYPES, schemaUrl } from '../../packages/ifw/src/lib/schema.js';
import { frontmatter } from './markdown.js';
import { find, hasClass, pageMarkdown, type PageMarkdown } from './page-markdown.js';

const SITE = 'https://ifw-wg.org';
const DATA = 'https://schema.ifw-wg.org';
const SUMMARY =
  'IFW ("instrument firmware") is an open format for describing custom firmware and tools for music hardware. An author puts one `info.yaml` in the project\'s own repo, and every site, installer and tool that reads the format gets the same facts. It is maintained by the Instrument Firmware Working Group. The spec is a draft: it is ready to try, but names may still change before v1 is final.';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = join(root, 'site/dist');

function write(path: string, text: string): void {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  writeFileSync(join(dist, path), text);
}
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

// ---- every page, as Markdown ----
const pages = new Map<string, PageMarkdown>();
for (const file of readdirSync(dist, { recursive: true, encoding: 'utf8' }).sort()) {
  if (!/(^|\/)index\.html$/.test(file)) continue;
  const path = `/${file.replace(/index\.html$/, '')}`;
  const page = pageMarkdown(readFileSync(join(dist, file), 'utf8'), path, SITE);
  pages.set(path, page);
  write(`${path}index.md`, `${frontmatter({ title: page.title, description: page.description, url: page.url })}\n${page.body}`);
}

// ---- llms.txt ----
interface Section {
  label: string;
  paths: string[];
}

/** The sidebar's groups. Pages outside a group go under "Start here". */
function sidebar(): Section[] {
  const nav = find(fromHtml(readFileSync(join(dist, 'about/index.html'), 'utf8')), (element) => element.tagName === 'ul' && hasClass(element, 'top-level'));
  if (!nav) throw new Error('about/index.html: expected the sidebar');
  const links = (element: Element): string[] =>
    element.children.flatMap((child) => (child.type !== 'element' ? [] : child.tagName === 'a' ? [String(child.properties.href)] : links(child)));
  const start: Section = { label: 'Start here', paths: [] };
  const groups: Section[] = [];
  for (const item of nav.children) {
    if (item.type !== 'element') continue;
    const summary = find(item, (element) => element.tagName === 'summary');
    if (summary) groups.push({ label: toString(summary).trim(), paths: links(item) });
    else start.paths.push(...links(item));
  }
  return [start, ...groups];
}

const sections = sidebar();
const listed = new Set(sections.flatMap((section) => section.paths));
const docs = [...pages.keys()].filter((path) => path !== '/' && !/^\/hardware\/./.test(path));
const unlisted = docs.filter((path) => !listed.has(path));
const unknown = [...listed].filter((path) => !pages.has(path));
if (unlisted.length || unknown.length) throw new Error(`the sidebar leaves out: ${unlisted.join(', ') || 'nothing'}; it names pages that don't exist: ${unknown.join(', ') || 'none'}`);

const data = [
  ...HARDWARE_TYPES.map((type) => ({
    name: TYPE_DIRS[type],
    url: `${DATA}/registry/${TYPE_DIRS[type]}.json`,
    schema: schemaUrl(type),
    description: `Every record in the hardware list of ${TYPE_DIRS[type]}, as a JSON array.`,
  })),
  {
    name: 'features',
    url: `${DATA}/vocabulary/features.json`,
    schema: (JSON.parse(readFileSync(join(root, 'vocabulary/features.json'), 'utf8')) as { $schema: string }).$schema,
    description: 'The terms that `features` may use, with their definitions.',
  },
];

const link = (path: string): string => {
  const page = pages.get(path)!;
  return `- [${page.title}](${page.url}index.md): ${page.description}`;
};
write(
  'llms.txt',
  `# IFW

> ${SUMMARY}

Every page is also Markdown: request it with \`Accept: text/markdown\`, or add \`index.md\` to its address. The \`ifw\` command is the npm package \`instrument-firmware\`.

${sections.map((section) => `## ${section.label}\n\n${section.paths.map(link).join('\n')}\n`).join('\n')}
## Data

- [info.yaml JSON Schema](${schemaUrl('info')}): Validates an \`info.yaml\`.
${data.map(({ name, url, description }) => `- [${name}.json](${url}): ${description}`).join('\n')}

## Optional

- [All of these docs in one file](${SITE}/llms-full.txt): The pages above, except the hardware lists.
- [Agent skill](${SITE}/.well-known/agent-skills/ifw/SKILL.md): Instructions for a coding agent that writes or checks an \`info.yaml\`.
- [Source](https://github.com/ifw-working-group/ifw-core): The spec, the schemas, the hardware lists and the CLI.
`,
);
write(
  'llms-full.txt',
  `# IFW\n\n> ${SUMMARY}\n\n${[...listed]
    .filter((path) => path !== '/hardware/')
    .map((path) => `---\n\nSource: ${pages.get(path)!.url}\n\n${pages.get(path)!.body}`)
    .join('\n')}`,
);

// ---- the skill ----
const skill = readFileSync(join(root, 'packages/ifw/skills/ifw/SKILL.md'), 'utf8');
const { name, description } = parse(/^---\n([\s\S]*?)\n---/.exec(skill)![1]!) as { name: string; description: string };
const skillPath = `/.well-known/agent-skills/${name}/SKILL.md`;
write(skillPath, skill);
write(
  '.well-known/agent-skills/index.json',
  json({
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [{ name, type: 'skill-md', description, url: skillPath, digest: `sha256:${createHash('sha256').update(skill).digest('hex')}` }],
  }),
);

// ---- the data on the schema host ----
write(
  '.well-known/api-catalog',
  json({
    linkset: data.map(({ url, schema }) => ({
      anchor: url,
      'service-desc': [{ href: schema, type: 'application/schema+json' }],
      'service-doc': [{ href: `${SITE}/reference/schemas/`, type: 'text/html' }],
    })),
  }),
);
write(
  '.well-known/ai-catalog.json',
  json({
    specVersion: '0.9',
    host: { displayName: 'Instrument Firmware Working Group', identifier: 'ifw-wg.org', documentationUrl: `${SITE}/llms.txt` },
    entries: [
      {
        identifier: `urn:air:ifw-wg.org:${name}:skill`,
        displayName: name,
        type: 'application/agent-skills+md',
        url: `${SITE}${skillPath}`,
        description,
        representativeQueries: ['add an info.yaml to my synth firmware repo', 'check my info.yaml for errors', 'get my firmware listed on a catalog site'],
      },
      {
        identifier: 'urn:air:ifw-wg.org:data:api-catalog',
        displayName: 'Music hardware lists and features vocabulary',
        type: 'application/linkset+json',
        url: `${SITE}/.well-known/api-catalog`,
        description: 'Synths, pedals, modules, boards and their makers, with stable ids and aliases, and the terms for what firmware does. Static JSON, CC0.',
        representativeQueries: ['which Eurorack modules run on a Daisy Seed', 'stable id for the Korg NTS-1', 'list of manufacturers of music hardware'],
      },
    ],
  }),
);

// ---- types and links ----
const LINKS = [
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"; type="application/ai-catalog+json"',
  '</reference/cli/>; rel="service-doc"; type="text/html"',
];
const rules: [path: string, headers: string[]][] = [
  ['/', [`Link: ${LINKS.join(', ')}`]],
  ['/*.md', ['Content-Type: text/markdown; charset=utf-8']],
  ['/llms.txt', ['Content-Type: text/plain; charset=utf-8']],
  ['/llms-full.txt', ['Content-Type: text/plain; charset=utf-8']],
  ['/.well-known/*', ['Access-Control-Allow-Origin: *']],
  ['/.well-known/api-catalog', ['Content-Type: application/linkset+json']],
  ['/.well-known/ai-catalog.json', ['Content-Type: application/ai-catalog+json']],
];
write('_headers', rules.map(([path, headers]) => `${path}\n${headers.map((header) => `  ${header}\n`).join('')}`).join(''));

console.log(`wrote ${pages.size} pages as Markdown, llms.txt (${listed.size} pages), ${name}'s skill and ${data.length} data files' catalog`);
