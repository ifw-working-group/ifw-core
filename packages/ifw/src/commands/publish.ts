import { existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { defineCommand } from 'citty';
import { fail } from '../lib/args.js';
import { ENTRY_FILENAMES, findInfoFile, loadInfo } from '../lib/document.js';
import { currentBranch, fileState, headIsPushed, headSha, pathInRepo, remoteUrl, repoRoot } from '../lib/git.js';
import { parseForge } from '../lib/identity.js';
import { DISCOVERY_TOPIC } from '../lib/paths.js';
import { findPlugin, plugins, type Plugin } from '../lib/plugins.js';
import { loadRepo } from '../lib/repo.js';
import { paint, report } from '../lib/report.js';
import { checkPaths, relativeTo } from '../lib/validate.js';
import { PUBLISHERS, type Provenance, type Publisher } from '../publishers/index.js';
import { topicPublisher } from '../publishers/topic.js';

/** Where the file sits in its repository, and whether a site could fetch it yet. */
export function collectProvenance(file: string): Provenance {
  const absolute = resolve(file);
  const cwd = dirname(absolute);
  const root = repoRoot(cwd);
  const repo = remoteUrl(cwd);
  return {
    repo,
    forge: parseForge(repo),
    ref: headSha(cwd),
    branch: currentBranch(cwd),
    path: pathInRepo(absolute) ?? relative(process.cwd(), absolute).replace(/\\/g, '/'),
    state: fileState(cwd, absolute),
    pushed: root ? headIsPushed(cwd) : undefined,
  };
}

/** Why a site could not read the file from the repository yet. Empty when it could. */
export function fetchProblems(provenance: Provenance): string[] {
  if (provenance.state === 'no-repo') return ['this is not a git repository. Sites read the file from a repository, so there is nothing to point at.'];
  const problems: string[] = [];
  if (!provenance.repo) problems.push('there is no `origin` remote. Sites read the file from the repository, so it needs a public home first.');
  if (provenance.state === 'untracked') problems.push(`${provenance.path} is not committed. Sites read it from the repository.`);
  if (provenance.state === 'modified') problems.push(`${provenance.path} has uncommitted changes. Sites read it from the repository.`);
  if (provenance.pushed === false) problems.push('the current commit is not on a remote branch yet. Push so sites can fetch the file.');
  return problems;
}

export default defineCommand({
  meta: {
    name: 'publish',
    description: `Make the project findable: add the \`${DISCOVERY_TOPIC}\` topic for every crawler, or ask one site to list it.`,
  },
  args: {
    site: {
      type: 'positional',
      required: false,
      description: `A site to ask directly (see \`ifw plugins\`). Without one, the \`${DISCOVERY_TOPIC}\` topic is added to the repository.`,
    },
    file: {
      type: 'string',
      valueHint: 'path',
      description: `For a site: the entry's ${ENTRY_FILENAMES.join(' or ')}. Default: the one here, or the repo's only entry.`,
    },
    'dry-run': { type: 'boolean', description: 'Show what would be sent or changed and do nothing.' },
    yes: { type: 'boolean', alias: 'y', description: 'Do not ask for confirmation.' },
  },
  async run({ args }) {
    let plugin: Plugin | undefined;
    let publisher: Publisher = topicPublisher;
    if (args.site) {
      plugin = findPlugin(String(args.site));
      if (!plugin) {
        const names = plugins().filter((candidate) => candidate.publish).map((candidate) => candidate.name).join(', ');
        return fail(`unknown site \`${String(args.site)}\`. Sites ifw can ask: ${names}. \`ifw plugins available\` lists the plugins you can install.`);
      }
      if (!plugin.publish) return fail(`${plugin.name} does not say how to ask it for a listing.`);
      const found = PUBLISHERS[plugin.publish.type];
      if (!found) return fail(`${plugin.name} is asked through \`${plugin.publish.type}\`, which this version of ifw does not support.`);
      publisher = found;
    }

    const repo = await loadRepo(process.cwd());
    let file = args.file ? String(args.file) : findInfoFile(process.cwd());
    if (!file && repo.entries.length === 1) file = repo.entries[0]!.path;
    if (args.file && !existsSync(String(args.file))) return fail(`file not found: ${String(args.file)}`);
    if (!file && (plugin || repo.entries.length === 0)) {
      if (repo.entries.length === 0) return fail('no entries in this repo. Run `ifw init` first.');
      return fail(`this repo has ${repo.entries.length} entries; pass --file with the one to ask ${plugin!.name} about, or run this in its folder.`);
    }

    // A site gets one entry; the topic marks the whole repo, so every entry has to pass.
    const results = await checkPaths(plugin ? [file!] : [repo.root]);
    console.log(report(results, 'pretty'));
    if (results.some((result) => !result.valid)) {
      console.error('\nNot published: fix the errors above first.');
      process.exitCode = 1;
      return;
    }
    const entries = results.filter((result) => result.kind === 'entry' && result.resolved);
    // `listing: none` asks every consumer not to list the entry (spec §4.6); `draft: true` says it isn't ready yet.
    const optedOut = (result: (typeof entries)[number]) => result.resolved!.listing === 'none';
    const listed = entries.filter((result) => result.resolved!.draft !== true && !optedOut(result));
    if (listed.length === 0) {
      const why = entries.every(optedOut)
        ? ['the entry says `listing: none`, which asks every site not to list it', 'every entry says `listing: none`, which asks every site not to list them']
        : entries.some(optedOut)
          ? ['', 'every entry says `draft: true` or `listing: none`, so none can be listed']
          : ['the entry says `draft: true`, which means it is not ready to be listed anywhere', 'every entry says `draft: true`, which means none is ready to be listed anywhere'];
      console.error(`\nNot published: ${entries.length === 1 ? why[0] : why[1]}.`);
      process.exitCode = 1;
      return;
    }

    const target = plugin ? entries[0]! : listed[0]!;
    const display = relativeTo(target.file);
    const doc = await loadInfo(display, 'entry');
    const data = target.resolved!;

    const dryRun = Boolean(args['dry-run']);
    const provenance = collectProvenance(display);
    const problems = plugin
      ? fetchProblems(provenance)
      : [...new Set(listed.flatMap((result) => fetchProblems(collectProvenance(relativeTo(result.file)))))];
    if (problems.length) {
      console.log('');
      for (const problem of problems) console.log(`${dryRun ? paint('yellow', 'warning') : paint('red', 'error  ')}  ${problem}`);
      if (!dryRun) {
        console.error('\nNot published: what gets published is a pointer to the file in the repository.');
        process.exitCode = 1;
        return;
      }
    }
    console.log('');

    const outcome = await publisher.publish({ plugin, doc, data, provenance, dryRun, yes: Boolean(args.yes) });
    const ok = ['published', 'unchanged', 'dry-run', 'not-sent'].includes(outcome.status);
    console.log(`\n${ok ? paint('green', '✔') : paint('yellow', '!')} ${outcome.message}`);
    if (outcome.url) console.log(`  ${outcome.url}`);
    if (!ok) process.exitCode = 1;
  },
});
