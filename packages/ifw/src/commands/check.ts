import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineCommand } from 'citty';
import { stringify } from 'yaml';
import { fail, schemasFromFlags } from '../lib/args.js';
import { dottedPath } from '../lib/diagnostics.js';
import { prune } from '../lib/prune.js';
import { paint, REPORT_FORMATS, report, type ReportFormat } from '../lib/report.js';
import { entryFields } from '../lib/schema.js';
import { checkPaths } from '../lib/validate.js';

export default defineCommand({
  meta: {
    name: 'check',
    description: 'Check entries and `.ifw.yaml` defaults against the spec: schemas, resolution, public extensions and the rules a schema cannot express.',
  },
  args: {
    paths: {
      type: 'positional',
      required: false,
      description: 'Files or directories. A directory means every entry under it. Default: the current directory.',
    },
    resolved: {
      type: 'boolean',
      description: 'Also print each entry as consumers see it, after defaults and `versions` are applied, and what consumers drop from it or why they reject it.',
    },
    at: { type: 'string', valueHint: 'version', description: 'Resolve entries for this version instead of `recommended_version` or the newest release that is not a pre-release.' },
    schema: {
      type: 'string',
      valueHint: 'path',
      description: 'Use this extension schema file for blocks that name its `$id`, for a site drafting one. Repeatable.',
    },
    online: { type: 'boolean', description: 'Download extension schemas that are not bundled, ask unknown hosts whether they are forges, and read the forge\'s releases (instead of the repo\'s tags), to find a `release_asset` that matches several assets.' },
    strict: { type: 'boolean', description: 'Exit with 1 on warnings as well as errors.' },
    format: {
      type: 'enum',
      options: REPORT_FORMATS,
      default: 'pretty',
      description: 'Output: pretty, json (for agents and scripts) or github (workflow annotations).',
    },
  },
  async run({ args, rawArgs }) {
    const paths = args._.length ? [...new Set(args._.map(String))] : ['.'];
    const missing = paths.filter((path) => !existsSync(path));
    if (missing.length) return fail(`not found: ${missing.join(', ')}`);

    let schemas;
    try {
      schemas = await schemasFromFlags(rawArgs);
    } catch (error) {
      return fail((error as Error).message);
    }

    const results = await checkPaths(paths, { schemas, online: Boolean(args.online), version: args.at ? String(args.at) : undefined });
    if (results.length === 0) {
      return fail(`no entries found in ${paths.join(', ')}. An entry is a directory holding an \`info.yaml\` whose \`schema\` is the spec's URL; \`ifw init\` writes one.`);
    }
    console.log(report(results, args.format as ReportFormat));

    if (args.resolved && args.format !== 'json') {
      for (const result of results) {
        if (!result.resolved) continue;
        const version = result.version ? ` for ${result.version}${result.versionKey ? ` (versions."${result.versionKey}")` : ''}` : '';
        // In the spec's field order, whichever layer each value came from.
        const order = entryFields();
        const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
        const sorted = Object.fromEntries(Object.entries(result.resolved).sort(([a], [b]) => rank(a) - rank(b)));
        console.log(`\n${paint('bold', `${result.file}, resolved${version}:`)}\n${stringify(sorted, { lineWidth: 0 }).trimEnd()}`);
        // What consumers keep of it (docs/validation.md, Consumer behaviour on errors), by the library's `prune`.
        const dir = dirname(resolve(result.file));
        const pruned = prune(result.resolved, { files: (path) => existsSync(resolve(dir, path)), release: result.release });
        const where = (pointer: string) => paint('bold', dottedPath(pointer) || 'the entry');
        if (pruned.optedOut) console.log(`\n${paint('yellow', 'Consumers don\'t list this entry:')} it says \`listing: none\` (spec §4.6).`);
        if (pruned.rejected.length) {
          console.log(`\n${paint('red', 'Consumers reject this file:')}`);
          for (const problem of pruned.rejected) console.log(`  ${where(problem.pointer)}: ${problem.reason}`);
        }
        if (pruned.dropped.length) {
          console.log(`\n${paint('yellow', pruned.rejected.length ? 'Before rejecting it, consumers drop:' : 'Consumers drop:')}`);
          for (const item of pruned.dropped) {
            const inner = item.at ? ` (${dottedPath(item.at)})` : '';
            console.log(`  ${where(item.pointer)}${inner}: ${item.reason}`);
          }
        }
      }
    }

    const failed = results.some((result) => !result.valid || (args.strict && result.diagnostics.some((d) => d.severity === 'warning')));
    if (failed) process.exitCode = 1;
  },
});
