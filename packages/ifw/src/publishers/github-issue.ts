/**
 * Asks a site for a listing by opening an issue on its GitHub repository
 * through the `gh` CLI, under the author's own GitHub account.
 *
 * The issue is a pointer: the repository, the path of the metadata file and
 * the entry id. The site reads the file from the repository, which is what
 * shows the listing comes from the project. The name, kind and devices are
 * repeated only so a person triaging can see what it is.
 *
 * This creates public content, so it shows the issue first and asks before
 * sending; without a terminal it refuses unless `--yes` was passed. `--dry-run`
 * prints the issue and makes no network request.
 *
 * One request per entry, not per repository: a repository can hold several.
 */
import { confirm, isCancel } from '@clack/prompts';
import { posix } from 'node:path';
import { computeId, fetchRepoId, recogniseForge } from '../lib/identity.js';
import { paint } from '../lib/report.js';
import { canAsk, gh, ghError, ghProblem, ghReady } from './gh.js';
import { buildPointer, type Pointer, type PublishContext, type PublishOutcome, type Publisher } from './index.js';

export interface GithubIssueConfig {
  repo: string;
  labels?: string[];
  title_prefix?: string;
}

export interface Issue {
  repo: string;
  title: string;
  body: string;
  labels: string[];
}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** Device names from `hosts` and `works_with`, for the person triaging. */
function deviceNames(data: Record<string, unknown>): string[] {
  const names = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .map((item) => (typeof item === 'string' ? item : asString((item as { device?: unknown } | null)?.device)))
          .filter((name): name is string => Boolean(name))
      : [];
  return [...new Set([...names(data.hosts), ...names(data.works_with)])];
}

const REPO_HEADING = 'Source repository or release page';
const FILE_HEADING = 'Metadata file';

/** The fallback id of a file that pins none. Asks the forge; undefined when it can't say. */
async function fallbackId({ data, provenance }: PublishContext): Promise<string | undefined> {
  if (typeof data.id === 'string') return undefined;
  try {
    const forge = await recogniseForge(provenance.forge);
    return forge && computeId(forge.host, await fetchRepoId(forge), posix.dirname(provenance.path));
  } catch {
    return undefined;
  }
}

/**
 * Whether an issue is a request for this entry: it names the entry's id, or, as in
 * issues sent before unpinned ids were included, its repository and file.
 */
export function asksFor(body: string, pointer: Pick<Pointer, 'id' | 'repo' | 'path'>): boolean {
  const text = body.replace(/\r\n/g, '\n');
  if (pointer.id && text.includes(`\`${pointer.id}\``)) return true;
  const section = (heading: string) => text.split(`### ${heading}\n\n`)[1]?.split('\n')[0]?.trim() ?? '';
  return (
    pointer.repo !== '' &&
    section(REPO_HEADING).toLowerCase() === pointer.repo.toLowerCase() &&
    section(FILE_HEADING).startsWith(`\`${pointer.path}\``)
  );
}

export function buildIssue(context: PublishContext, config: GithubIssueConfig): Issue {
  const { data, provenance } = context;
  const pointer = buildPointer(context);
  const name = asString(data.name) ?? 'Untitled';

  const blob =
    provenance.forge?.kind === 'github' && pointer.ref
      ? `${pointer.repo}/blob/${pointer.ref}/${pointer.path}`
      : undefined;
  const file = [`\`${pointer.path}\``, pointer.ref && `at commit \`${pointer.ref}\``, blob].filter(Boolean).join(' ');
  const targets = deviceNames(data);
  const triage = `${name} (${asString(data.kind) ?? 'kind not set'})${targets.length ? `, for ${targets.join(', ')}` : ''}`;

  const entryId = !pointer.id
    ? 'Not pinned in the file. It is the fallback computed from the repository.'
    : typeof data.id === 'string'
      ? `\`${pointer.id}\``
      : `\`${pointer.id}\` (not pinned in the file; computed from the repository and folder)`;

  const sections: [heading: string, value: string][] = [
    [REPO_HEADING, pointer.repo],
    [FILE_HEADING, `${file}\n\nSchema: ${pointer.schema}`],
    ['Entry id', entryId],
    ['For triage', triage],
  ];

  const body = [
    '_Requested with `ifw publish`. This is a pointer, not the listing: please read the metadata file from the repository, which is what the project itself states._',
    ...sections.map(([heading, value]) => `### ${heading}\n\n${value}`),
  ].join('\n\n');

  return { repo: config.repo, title: `${config.title_prefix ?? ''}${name}`, body, labels: config.labels ?? [] };
}

function preview(issue: Issue): void {
  console.log(paint('dim', `─── issue for ${issue.repo} ───`));
  console.log(`${paint('bold', 'Title:')}  ${issue.title}`);
  if (issue.labels.length) console.log(`${paint('bold', 'Labels:')} ${issue.labels.join(', ')}`);
  console.log(`\n${issue.body}`);
  console.log(paint('dim', '─── end ───'));
}

function newIssueUrl(issue: Issue): string {
  const url = new URL(`https://github.com/${issue.repo}/issues/new`);
  url.searchParams.set('title', issue.title);
  if (issue.labels.length) url.searchParams.set('labels', issue.labels.join(','));
  return url.toString();
}

export const githubIssuePublisher: Publisher = {
  type: 'github-issue',
  async publish(context: PublishContext): Promise<PublishOutcome> {
    const plugin = context.plugin!;
    const config = { ...(plugin.publish as unknown as GithubIssueConfig) };
    // For trying the real path against a repository of your own.
    if (process.env.IFW_GITHUB_REPO) config.repo = process.env.IFW_GITHUB_REPO;
    if (!config.repo) return { status: 'failed', message: `${plugin.name}'s plugin has no \`publish.repo\`.` };

    // A dry run, and a run that can't be confirmed, stay off the network.
    const sending = !context.dryRun && (context.yes || canAsk());
    const request = sending ? { ...context, computedId: await fallbackId(context) } : context;
    const issue = buildIssue(request, config);
    preview(issue);

    if (context.dryRun) {
      return { status: 'dry-run', message: `Dry run: nothing was sent. Without --dry-run this opens a public issue on ${issue.repo}.` };
    }

    if (!sending) {
      return {
        status: 'cancelled',
        message: `Not sent: this opens a public issue on ${issue.repo} and there is no terminal to confirm on. Pass --yes to send it.`,
      };
    }

    const ready = ghReady();
    if (ready !== 'ok') {
      return {
        status: 'manual',
        url: newIssueUrl(issue),
        message: `Not sent: ${ghProblem(ready)}. Open the link and paste the body above, or fix \`gh\` and run this again.`,
      };
    }

    // Search narrows it down; `asksFor` decides, since other entries can share the repository.
    const pointer = buildPointer(request);
    try {
      for (const term of [pointer.id, pointer.repo].filter(Boolean)) {
        const open = JSON.parse(
          gh(['issue', 'list', '--repo', issue.repo, '--state', 'open', '--search', `"${term}" in:body`, '--json', 'url,title,body', '--limit', '1000']),
        ) as { url: string; title: string; body: string }[];
        const found = open.find(({ body }) => asksFor(body, pointer));
        if (found) {
          return {
            status: 'duplicate',
            url: found.url,
            message: `Not sent: an open issue on ${issue.repo} already asks for ${pointer.path} in ${pointer.repo} ("${found.title}"). Comment there instead.`,
          };
        }
      }
    } catch (error) {
      return { status: 'failed', message: `Could not search ${issue.repo} for an existing issue: ${ghError(error)}` };
    }

    if (!context.yes) {
      const answer = await confirm({
        message: `Open this as a public issue on ${issue.repo}, from your GitHub account?`,
        initialValue: false,
      });
      if (isCancel(answer) || !answer) return { status: 'cancelled', message: 'Not sent.' };
    }

    try {
      const args = ['issue', 'create', '--repo', issue.repo, '--title', issue.title, '--body-file', '-'];
      for (const label of issue.labels) args.push('--label', label);
      const url = gh(args, issue.body).split('\n').pop()!;
      return { status: 'published', url, message: `Opened an issue on ${issue.repo}.` };
    } catch (error) {
      return { status: 'failed', message: `\`gh issue create\` failed: ${ghError(error)}` };
    }
  },
};
