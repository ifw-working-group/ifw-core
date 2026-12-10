import { existsSync } from 'node:fs';
import { defineCommand } from 'citty';
import { fail } from '../lib/args.js';
import { paint } from '../lib/report.js';
import { isOffline, syncPaths, type SyncResult } from '../lib/sync.js';

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function line(result: SyncResult): string {
  const counts = `${plural(result.releases, 'release')}, ${plural(result.assets, 'asset')}, ${plural(result.files, 'file')}`;
  const pad = (text: string) => text.padEnd(10);
  if (result.status === 'failed') return `${paint('red', pad('failed'))}${result.file}: ${result.message}`;
  if (result.status === 'skipped') return `${paint('dim', pad('skipped'))}${result.file}: ${result.message}`;
  if (result.status === 'unchanged') return `${paint('dim', pad('unchanged'))}${result.file} (${counts}; releases from ${result.source})`;
  const verb = result.dryRun ? 'would write' : 'written';
  return `${paint('green', result.dryRun ? verb : pad(verb))}${result.dryRun ? ' ' : ''}${result.file} (${counts}; releases from ${result.source})`;
}

export default defineCommand({
  meta: {
    name: 'sync',
    description: 'Write `info-lock.yaml` beside each entry: releases and asset hashes from the forge, repo file hashes and dependency pins (spec section 4.3). Adds `based_on` to a GitHub fork.',
  },
  args: {
    paths: {
      type: 'positional',
      required: false,
      description: 'Entry files or directories (every entry under it). Default: the current directory.',
    },
    'dry-run': { type: 'boolean', description: 'Print each lock and write nothing.' },
    offline: {
      type: 'boolean',
      description: 'Do not ask the forge: releases come from the repo\'s tags, with no assets. Also when IFW_OFFLINE=1.',
    },
  },
  async run({ args }) {
    const paths = args._.length ? [...new Set(args._.map(String))] : ['.'];
    const missing = paths.filter((path) => !existsSync(path));
    if (missing.length) return fail(`not found: ${missing.join(', ')}`);

    const dryRun = Boolean(args['dry-run']);
    const offline = isOffline(args.offline);
    const results = await syncPaths(paths, { dryRun, offline });
    if (results.length === 0) {
      return fail(`no entries found in ${paths.join(', ')}. An entry is a directory holding an \`info.yaml\`; \`ifw init\` writes one.`);
    }

    if (offline) console.log(paint('dim', 'offline: releases come from git tags, with no assets.'));
    for (const result of results) {
      console.log(line(result));
      for (const warning of result.warnings) console.log(`  ${paint('yellow', 'warning')}  ${warning}`);
      if (result.basedOn) console.log(`  ${dryRunPrefix(result)}based_on: ${result.basedOn} (this repo is a fork)`);
      if (result.dryRun && result.text && result.status !== 'failed') console.log(`\n${result.text.trimEnd()}\n`);
    }

    const failed = results.filter((result) => result.status === 'failed').length;
    const changed = results.filter((result) => result.status === 'written').length;
    const unchanged = results.filter((result) => result.status === 'unchanged').length;
    console.log(
      `\n${results.length} ${results.length === 1 ? 'entry' : 'entries'}: ${changed} ${dryRun ? 'would be written' : 'written'}, ${unchanged} unchanged${failed ? `, ${paint('red', `${failed} failed`)}` : ''}.`,
    );
    if (failed) process.exitCode = 1;
  },
});

const dryRunPrefix = (result: SyncResult): string => (result.dryRun ? 'would add ' : 'added ');