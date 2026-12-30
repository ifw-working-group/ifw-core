/**
 * Lays the hardware lists out as the assets of their release:
 *
 *   pnpm registry:pack [--registry <dir>] [--out <dir>]   (default: registry/.release/)
 *
 * Writes `registry.json`: the package's `name`, `version` and `ifw` range from
 * registry/package.json, and one array per type of the records as written,
 * sorted by slug. Next to it, `manifest.json` has the first three alone, so
 * `ifw` can tell which releases it can read without downloading each one. Other
 * files in the folder are left alone. `ifw hardware update` installs it (registry-install.ts in
 * packages/ifw). Bumpy's publish step runs this and uploads the result
 * (`ifw-registry` in .bumpy/_config.json). Fails when the lists have errors.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPE_DIRS, loadRegistry } from '../packages/ifw/src/lib/hardware.js';
import { REGISTRY_ASSET, REGISTRY_MANIFEST } from '../packages/ifw/src/lib/paths.js';
import { checkRegistryFile } from '../packages/ifw/src/lib/registry-install.js';
import { HARDWARE_TYPES } from '../packages/ifw/src/lib/schema.js';

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(name);
  return at === -1 ? fallback : resolve(args[at + 1]!);
};
const dir = option('--registry', fileURLToPath(new URL('../registry/', import.meta.url)));
const out = option('--out', join(dir, '.release'));

const registry = loadRegistry(dir);
const errors = registry.problems.filter((problem) => problem.severity === 'error');
if (errors.length) {
  for (const { file, message } of errors) console.error(`registry/${file}: ${message}`);
  process.exit(1);
}

const { name, version, ifw } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
const lists = Object.fromEntries(
  HARDWARE_TYPES.map((type) => [
    TYPE_DIRS[type],
    registry.records.filter((record) => record.type === type).sort((a, b) => (a.slug < b.slug ? -1 : 1)).map((record) => record.data),
  ]),
);
const file = checkRegistryFile({ name, version, ifw, ...lists }, join(dir, 'package.json'));

mkdirSync(out, { recursive: true });
writeFileSync(join(out, REGISTRY_ASSET), `${JSON.stringify(file)}\n`);
writeFileSync(join(out, REGISTRY_MANIFEST), `${JSON.stringify({ name, version, ifw })}\n`);
console.log(`packed ${registry.records.length} records as ${name}@${version} in ${join(out, REGISTRY_ASSET)}`);
