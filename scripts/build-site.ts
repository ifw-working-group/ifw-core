/**
 * Builds the schema site, as static files for Cloudflare (Pages, or Workers
 * static assets):
 *
 *   pnpm site:build [--out <dir>]      (default: dist/site/)
 *
 * It serves:
 * - every schema in schemas/, at the path of its `$id` (`/info/v1.json`…),
 *   so a validator or editor that fetches a `schema` URL gets the file `ifw`
 *   bundles
 * - the `features` vocabulary, as its release has it, with its version:
 *   `/vocabulary/features.json`
 * - the hardware lists, one JSON array per type, of the records as written
 *   (each keeps its `schema`), sorted by slug: `/registry/manufacturers.json`,
 *   `/registry/devices.json`, `/registry/families.json`, `/registry/platforms.json`
 *
 * The build fails when a schema's `$id` doesn't match where it sits in
 * schemas/, when the schemas disagree on the host, when an absolute `$ref`
 * points at a schema the site wouldn't serve, when the hardware lists have
 * errors (`ifw`'s own checks), or when a data file names a schema the site
 * doesn't serve.
 *
 * Next to them it writes `_headers` (media types, CORS for browser
 * validators, caching) and `_redirects` (the bare host to the schemas'
 * README). Deploying the output is left to the release workflow, once the
 * domain and the Cloudflare project exist.
 *
 * `--schemas`, `--registry` and `--vocabulary` name other directories (tests).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { TYPE_DIRS, loadRegistry } from '../packages/ifw/src/lib/hardware.js';
import { HARDWARE_TYPES } from '../packages/ifw/src/lib/schema.js';
import { releaseFiles } from './vocabulary-pack.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(name);
  return at === -1 ? fallback : resolve(args[at + 1]!);
};
const out = option('--out', join(root, 'dist/site'));
const schemasDir = option('--schemas', join(root, 'schemas'));
const registryDir = option('--registry', join(root, 'registry'));
const vocabularyDir = option('--vocabulary', join(root, 'vocabulary'));

const README = 'https://github.com/ifw-working-group/ifw-core/blob/main/schemas/README.md';
const SCHEMA_TYPE = 'application/schema+json; charset=utf-8';
const DATA_TYPE = 'application/json; charset=utf-8';

interface SiteFile {
  path: string;
  text: string;
  type: string;
}

const problems: string[] = [];
const schemas: (SiteFile & { refs: string[] })[] = [];
const hosts = new Set<string>();

/** Every absolute `$ref` in a schema, without its fragment. */
function refsOf(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) for (const item of node) refsOf(item, found);
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string' && /^https?:/.test(value)) found.push(value.replace(/#.*$/, ''));
      else refsOf(value, found);
    }
  }
  return found;
}

// ---- schemas, at their `$id`s ----
for (const name of readdirSync(schemasDir, { withFileTypes: true })) {
  if (!name.isDirectory()) continue;
  for (const file of readdirSync(join(schemasDir, name.name)).filter((f) => /^v\d+\.json$/.test(f))) {
    const where = `schemas/${name.name}/${file}`;
    const text = readFileSync(join(schemasDir, name.name, file), 'utf8');
    const schema = JSON.parse(text) as { $id?: unknown };
    const id = typeof schema.$id === 'string' ? /^https:\/\/([^/]+)(\/.*)$/.exec(schema.$id) : null;
    if (!id) {
      problems.push(`${where}: \`$id\` must be an https URL`);
      continue;
    }
    hosts.add(id[1]!);
    if (id[2] !== `/${name.name}/${file}`) problems.push(`${where}: \`$id\` ${String(schema.$id)} doesn't match where the file sits`);
    schemas.push({ path: id[2]!, text, type: SCHEMA_TYPE, refs: refsOf(schema) });
  }
}

const [host] = hosts;
if (hosts.size !== 1) problems.push(`the schemas must share one host; they name ${[...hosts].join(', ') || 'none'}`);
const served = new Set(schemas.map((f) => `https://${host}${f.path}`));
for (const file of schemas) {
  for (const ref of file.refs) if (ref.startsWith(`https://${host}/`) && !served.has(ref)) problems.push(`${file.path}: \`$ref\` ${ref} is not a schema this site serves`);
}

// ---- the vocabulary, as released ----
const data: SiteFile[] = [];
const vocabularyText = releaseFiles(vocabularyDir)['features.json']!;
const vocabularySchema = (JSON.parse(vocabularyText) as { $schema?: unknown }).$schema;
if (!served.has(String(vocabularySchema))) problems.push(`vocabulary/features.json: \`$schema\` ${String(vocabularySchema)} is not a schema this site serves`);
data.push({ path: '/vocabulary/features.json', text: vocabularyText, type: DATA_TYPE });

// ---- the hardware lists, one array per type ----
for (const problem of loadRegistry(registryDir).problems) {
  if (problem.severity === 'error') problems.push(`registry/${problem.file}: ${problem.message}`);
}
for (const type of HARDWARE_TYPES) {
  const dir = join(registryDir, TYPE_DIRS[type]);
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort() : [];
  const records = names.map((name) => parse(readFileSync(join(dir, name), 'utf8'), { version: '1.2', maxAliasCount: 100 }) as { schema?: unknown });
  records.forEach((record, i) => {
    if (!served.has(String(record.schema))) problems.push(`registry/${TYPE_DIRS[type]}/${names[i]}: \`schema\` ${String(record.schema)} is not a schema this site serves`);
  });
  data.push({ path: `/registry/${TYPE_DIRS[type]}.json`, text: `${JSON.stringify(records)}\n`, type: DATA_TYPE });
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

// ---- write ----
const files: SiteFile[] = [...schemas, ...data];
rmSync(out, { recursive: true, force: true });
for (const file of files) {
  mkdirSync(dirname(join(out, file.path)), { recursive: true });
  writeFileSync(join(out, file.path), file.text);
}

// One rule per file, so no pattern syntax is relied on.
const headers = files
  .slice()
  .sort((a, b) => a.path.localeCompare(b.path))
  .map((file) =>
    [
      file.path,
      `  Content-Type: ${file.type}`,
      '  Access-Control-Allow-Origin: *',
      '  Cache-Control: public, max-age=3600',
      '  X-Content-Type-Options: nosniff',
    ].join('\n'),
  );
writeFileSync(join(out, '_headers'), `${headers.join('\n')}\n`);
writeFileSync(join(out, '_redirects'), `/ ${README} 302\n`);

console.log(`built ${schemas.length} schemas, the vocabulary and ${HARDWARE_TYPES.length} hardware lists for https://${host}/ in ${out}`);
