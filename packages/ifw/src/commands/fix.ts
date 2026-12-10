import { existsSync, realpathSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { defineCommand } from 'citty';
import { fail } from '../lib/args.js';
import { fixText } from '../lib/fix.js';
import { clearRepoCache, defaultsChain, loadRepo } from '../lib/repo.js';
import { paint, report } from '../lib/report.js';
import { checkPaths, relativeTo } from '../lib/validate.js';

/**
 * The entry and `.ifw.yaml` files a path covers: a file itself, or every entry
 * under a directory. An `info.yaml` with no `schema` gets one only where the
 * author clearly means it: in the directory named (or the current one), or
 * below a `.ifw.yaml`, which shows the repo uses the spec. Elsewhere it may be
 * some other project's file that shares the name, and it is left alone.
 */
async function filesFor(path: string): Promise<string[]> {
  const abs = realpathSync(path);
  if (!statSync(abs).isDirectory()) return [abs];
  const repo = await loadRepo(abs);
  const below = (dir: string) => abs === repo.root || dir === abs || dir.startsWith(`${abs}/`);
  const entries = repo.candidates.filter((candidate) => {
    if (!below(candidate.dir)) return false;
    if (candidate.status === 'entry') return true;
    return candidate.status === 'no-schema' && (candidate.dir === abs || defaultsChain(repo, candidate.dir).length > 0);
  });
  const files = new Set<string>();
  for (const entry of entries) {
    for (const defaults of defaultsChain(repo, entry.dir)) {
      if (dirname(defaults) === abs || dirname(defaults).startsWith(`${abs}/`) || abs === repo.root) files.add(realpathSync(defaults));
    }
    files.add(entry.path);
  }
  return [...files];
}

export default defineCommand({
  meta: {
    name: 'fix',
    description: 'Make the changes that have one right answer: pin an id, quote versions, rename fields from earlier drafts, normalise tags.',
  },
  args: {
    paths: {
      type: 'positional',
      required: false,
      description: 'Entry files, `.ifw.yaml` files or directories (every entry under it). Default: the current directory.',
    },
    'dry-run': { type: 'boolean', description: 'List the changes and write nothing.' },
    offline: { type: 'boolean', description: 'Do not ask the forge for the repo id; mint an id instead of computing it.' },
  },
  async run({ args }) {
    const paths = args._.length ? [...new Set(args._.map(String))] : ['.'];
    const missing = paths.filter((path) => !existsSync(path));
    if (missing.length) return fail(`not found: ${missing.join(', ')}`);

    const files = [...new Set((await Promise.all(paths.map(filesFor))).flat())];
    if (files.length === 0) return fail(`no entries found in ${paths.join(', ')}. \`ifw init\` writes one.`);

    const offline = Boolean(args.offline) || process.env.IFW_OFFLINE === '1';
    const dryRun = Boolean(args['dry-run']);
    for (const file of files) {
      const shown = relativeTo(file);
      const result = await fixText(file, await readFile(file, 'utf8'), { dir: dirname(resolve(file)), offline });
      if (result.problem) {
        fail(`${shown} was not changed: ${result.problem}`);
        continue;
      }
      if (result.changes.length === 0) {
        console.log(`${paint('green', '✔')} ${shown}: nothing to fix`);
        continue;
      }
      console.log(`${paint('bold', shown)}${dryRun ? paint('dim', '  (dry run, not written)') : ''}`);
      for (const change of result.changes) console.log(`  ${paint('green', '+')} ${change}`);
      if (!dryRun) await writeFile(file, result.text);
    }
    if (dryRun) return;

    // A file that gained `schema` is an entry now; scan again before checking.
    clearRepoCache();
    const results = await checkPaths(paths, { local: true });
    console.log(`\n${report(results, 'pretty')}`);
    if (results.some((result) => !result.valid)) process.exitCode = 1;
  },
});
