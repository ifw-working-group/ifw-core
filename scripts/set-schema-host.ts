/**
 * Moves the spec's schema URLs to another host, across the repo:
 *
 *   pnpm schema-host <host> [--dry-run]
 *
 * The current host is the one in schemas/info/v1.json's `$id`. Every tracked
 * text file has `https://<current host>/` rewritten to `https://<host>/`, and
 * the spec's `https://<tbd>/` with it: the schemas' `$id`s, `$ref`s and
 * `const`s, the hardware lists, the examples, the fixtures and the docs.
 * Changelogs and pending bump files are history, so they are left alone.
 *
 * Data files (`.yaml`, `.yml`, `.json`) that still name a former host
 * (FORMER_SCHEMA_HOSTS) are moved to `https://<host>/` too: records a branch
 * added before the last move. Prose and code are left alone there, since they
 * name a former host on purpose. Run with the current host, the script does
 * only that, so a branch can merge main and catch up:
 *
 *   pnpm schema-host <current host>
 *
 * `ifw` reads the host from the `$id`s, so nothing else in its code changes.
 * The old host must be in FORMER_SCHEMA_HOSTS (packages/ifw/src/lib/schema.ts)
 * so the files authors already published keep working; the script says so
 * when it isn't. Mentions of the bare host (no `https://`) are listed at the
 * end for a person to reword.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMER_SCHEMA_HOSTS } from '../packages/ifw/src/lib/schema.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const rootAt = args.indexOf('--root');
const root = rootAt === -1 ? fileURLToPath(new URL('../', import.meta.url)) : args[rootAt + 1]!;
const host = args.find((arg, i) => !arg.startsWith('--') && (rootAt === -1 || i !== rootAt + 1));

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
if (!host || !HOSTNAME.test(host)) {
  console.error('usage: pnpm schema-host <host> [--dry-run]   (a lowercase hostname, e.g. schema.example.org)');
  process.exit(2);
}

const id = (JSON.parse(readFileSync(join(root, 'schemas/info/v1.json'), 'utf8')) as { $id: string }).$id;
const current = /^https:\/\/([^/]+)\//.exec(id)?.[1];
if (!current) {
  console.error(`schemas/info/v1.json has no https \`$id\` (${id})`);
  process.exit(1);
}
/** Only catching up data files on a former host: the schemas are already at `host`. */
const catchUp = current === host;

/** History (what a release or a pending bump said at the time), this script, and the conformance case that names a former host on purpose. */
const skip = (file: string): boolean => /(^|\/)CHANGELOG\.md$/.test(file) || file.startsWith('.bumpy/') || file === 'scripts/set-schema-host.ts' || file === 'conformance/cases/former-schema-host/repo/info.yaml';

const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const to = `https://${host}/`;
const from = catchUp ? [] : [`https://${current}/`, 'https://<tbd>/'];
const formerFrom = FORMER_SCHEMA_HOSTS.filter((h) => h !== host && h !== current).map((h) => `https://${h}/`);
const isData = (file: string): boolean => /\.(ya?ml|json)$/.test(file);
let changed = 0;
let replacements = 0;
const bare: string[] = [];

for (const file of files) {
  if (skip(file)) continue;
  const path = join(root, file);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    continue; // deleted in the working tree
  }
  if (text.includes('\0')) continue; // binary
  let next = text;
  for (const old of isData(file) ? [...from, ...formerFrom] : from) {
    const count = next.split(old).length - 1;
    if (count === 0) continue;
    replacements += count;
    next = next.split(old).join(to);
  }
  if (next !== text) {
    changed += 1;
    if (!dryRun) writeFileSync(path, next);
  }
  if (!catchUp && next.includes(current)) bare.push(file);
}

const moved = (catchUp ? formerFrom : [`https://${current}/`, ...formerFrom]).join(', ') || 'no former host';
console.log(`${dryRun ? 'would rewrite' : 'rewrote'} ${replacements} URLs in ${changed} files: ${moved} -> ${to}`);
if (!catchUp && !FORMER_SCHEMA_HOSTS.includes(current)) {
  console.log(`\n${current} is not in FORMER_SCHEMA_HOSTS (packages/ifw/src/lib/schema.ts). Add it, or files that name it stop being entries.`);
}
if (bare.length) {
  console.log(`\nThese still mention ${current} without https://; reword them by hand where they mean the live host:`);
  for (const file of bare) console.log(`  ${file}`);
}
