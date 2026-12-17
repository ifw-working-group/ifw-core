/**
 * Builds the schema site: every schema in schemas/ at the path of its `$id`,
 * as static files for Cloudflare (Pages, or Workers static assets):
 *
 *   pnpm site:build [--out <dir>]      (default: dist/site/)
 *
 * The site is the `$id`s and nothing else, so a validator or editor that
 * fetches a `schema` URL gets the file `ifw` bundles. The build fails when a
 * schema's `$id` doesn't match where it sits in schemas/, when the schemas
 * disagree on the host, or when an absolute `$ref` points at a schema the
 * site wouldn't serve.
 *
 * Next to the schemas it writes `_headers` (the JSON Schema media type, CORS
 * for browser validators, caching) and `_redirects` (the bare host to the
 * schemas' README). Deploying the output is left to the release workflow,
 * once the domain and the Cloudflare project exist.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt === -1 ? join(root, 'dist/site') : resolve(args[outAt + 1]!);
const schemasAt = args.indexOf('--schemas');
const schemasDir = schemasAt === -1 ? join(root, 'schemas') : resolve(args[schemasAt + 1]!);

const README = 'https://github.com/ifw-working-group/ifw-core/blob/main/schemas/README.md';
const problems: string[] = [];
const files: { path: string; text: string; refs: string[] }[] = [];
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
    files.push({ path: id[2]!, text, refs: refsOf(schema) });
  }
}

const [host] = hosts;
if (hosts.size !== 1) problems.push(`the schemas must share one host; they name ${[...hosts].join(', ') || 'none'}`);
const served = new Set(files.map((f) => `https://${host}${f.path}`));
for (const file of files) {
  for (const ref of file.refs) if (ref.startsWith(`https://${host}/`) && !served.has(ref)) problems.push(`${file.path}: \`$ref\` ${ref} is not a schema this site serves`);
}

if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
for (const file of files) {
  mkdirSync(dirname(join(out, file.path)), { recursive: true });
  writeFileSync(join(out, file.path), file.text);
}

// One rule per file, so no pattern syntax is relied on.
const headers = files
  .map((f) => f.path)
  .sort()
  .map((path) =>
    [
      path,
      '  Content-Type: application/schema+json; charset=utf-8',
      '  Access-Control-Allow-Origin: *',
      '  Cache-Control: public, max-age=3600',
      '  X-Content-Type-Options: nosniff',
    ].join('\n'),
  );
writeFileSync(join(out, '_headers'), `${headers.join('\n')}\n`);
writeFileSync(join(out, '_redirects'), `/ ${README} 302\n`);

console.log(`built ${files.length} schemas for https://${host}/ in ${out}`);
