/**
 * Adds a record to the shared hardware lists with a freshly minted id:
 *
 *   pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>" [field=value …]
 *
 * Writes registry/<type dir>/<slug>.yaml with `schema`, `id`, `slug` and
 * `name`, plus any `field=value` pairs given (a comma-separated value for
 * `members` and `aliases` becomes a list). Fill in the rest by hand, add
 * `sources`, then run `pnpm test`. Ids are minted once and never change.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { TYPE_DIRS, type HardwareType } from '../packages/ifw/src/lib/hardware.js';
import { mintId } from '../packages/ifw/src/lib/identity.js';
import { schemaUrl } from '../packages/ifw/src/lib/schema.js';

const LISTS = new Set(['members', 'aliases', 'sources']);

const [type, slug, name, ...rest] = process.argv.slice(2);
if (!type || !(type in TYPE_DIRS) || !slug || !name) {
  console.error('usage: pnpm registry:new <mfr|dev|fam|plt> <slug> "<Name>" [field=value …]');
  process.exit(2);
}
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.error(`\`${slug}\` is not a kebab-case slug`);
  process.exit(2);
}
const t = type as HardwareType;
const dir = join(fileURLToPath(new URL('../registry/', import.meta.url)), TYPE_DIRS[t]);
const file = join(dir, `${slug}.yaml`);
if (existsSync(file)) {
  console.error(`${file} already exists`);
  process.exit(1);
}

const record: Record<string, unknown> = { schema: schemaUrl(t), id: mintId(Date.now(), t), slug, name };
for (const pair of rest) {
  const at = pair.indexOf('=');
  if (at < 1) {
    console.error(`\`${pair}\` is not field=value`);
    process.exit(2);
  }
  const field = pair.slice(0, at);
  const value = pair.slice(at + 1);
  record[field] = LISTS.has(field) ? value.split(',').map((v) => v.trim()).filter(Boolean) : /^\d+$/.test(value) ? Number(value) : value;
}

mkdirSync(dir, { recursive: true });
writeFileSync(file, stringify(record, { lineWidth: 0 }));
console.log(`wrote ${file}`);
