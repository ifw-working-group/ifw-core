/** Small read-only git helpers. Every function returns undefined outside a repo. */
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

export function git(cwd: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

export function repoRoot(cwd: string): string | undefined {
  return git(cwd, ['rev-parse', '--show-toplevel']);
}

/**
 * `path` relative to the repository root, with forward slashes; `.` for the
 * root itself. Git reports the root with symlinks resolved, so the path is
 * resolved the same way before the two are compared. Undefined outside a repo.
 */
export function pathInRepo(path: string): string | undefined {
  const real = existsSync(path) ? realpathSync(path) : resolve(path);
  const cwd = existsSync(real) && statSync(real).isDirectory() ? real : dirname(real);
  const root = repoRoot(cwd);
  if (!root) return undefined;
  return relative(realpathSync(root), real).replace(/\\/g, '/') || '.';
}

/**
 * `git@github.com:owner/repo.git` and friends -> `https://github.com/owner/repo`.
 *
 * SSH and git-protocol URLs (`ssh://`, `git+ssh://`, `git://`) and the scp
 * form (`user@host:path`) become https URLs on the same host, whatever the
 * user. Their port is dropped: it is the SSH port, not the web one. A user
 * name or token in an https URL (`https://user:token@host/…`, as GitLab CI
 * sets up `origin`) is removed: the result is written into locks and sent to
 * sites, so it must never carry credentials.
 */
export function normalizeRemote(url: string): string {
  const trim = (path: string) => path.replace(/\.git\/?$/, '').replace(/\/+$/, '');
  if (/^(?:git\+ssh|ssh\+git|ssh|git):\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      return `https://${parsed.hostname}${trim(parsed.pathname)}`;
    } catch {
      return url;
    }
  }
  // scp form: a user, then `host:path` (a path, not `//`, so `https://…` never matches).
  const scp = /^[^@/\s]+@([^:/\s]+):(?!\/)(.+)$/.exec(url);
  if (scp) return `https://${scp[1]}/${trim(scp[2]!)}`;
  return trim(withoutCredentials(url));
}

function withoutCredentials(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!parsed.username && !parsed.password) return url;
  parsed.username = '';
  parsed.password = '';
  return parsed.toString();
}

/** The `origin` remote as an https URL. */
export function remoteUrl(cwd: string): string | undefined {
  const url = git(cwd, ['remote', 'get-url', 'origin']);
  return url ? normalizeRemote(url) : undefined;
}

export function headSha(cwd: string): string | undefined {
  return git(cwd, ['rev-parse', 'HEAD']);
}

export function currentBranch(cwd: string): string | undefined {
  const branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return branch && branch !== 'HEAD' ? branch : undefined;
}

export function userName(cwd: string): string | undefined {
  return git(cwd, ['config', 'user.name']) || undefined;
}

/** The most recent tag reachable from HEAD, with the date of the commit it points at. */
export function latestTag(cwd: string): { tag: string; date?: string } | undefined {
  const tag = git(cwd, ['describe', '--tags', '--abbrev=0']);
  if (!tag) return undefined;
  const date = git(cwd, ['log', '-1', '--format=%cs', tag]);
  return { tag, date: date || undefined };
}

export type FileState = 'no-repo' | 'untracked' | 'modified' | 'committed';

/** Whether `file` is committed as it is on disk. */
export function fileState(cwd: string, file: string): FileState {
  if (!repoRoot(cwd)) return 'no-repo';
  const status = git(cwd, ['status', '--porcelain', '--', file]);
  if (status === undefined) return 'no-repo';
  if (status === '') return git(cwd, ['ls-files', '--', file]) ? 'committed' : 'untracked';
  return status.startsWith('??') ? 'untracked' : 'modified';
}

/** True when HEAD is on a remote branch; undefined when that cannot be told. */
export function headIsPushed(cwd: string): boolean | undefined {
  const branches = git(cwd, ['branch', '-r', '--contains', 'HEAD']);
  return branches === undefined ? undefined : branches.length > 0;
}

export interface TagInfo {
  tag: string;
  /** The tagged commit's date, YYYY-MM-DD. */
  date?: string;
}

/**
 * Every tag, newest commit first. A repo with no forge releases uses its tags
 * as releases, each dated by the tagged commit (spec §2.6).
 */
export function listTags(cwd: string): TagInfo[] {
  const out = git(cwd, [
    'for-each-ref',
    '--sort=-creatordate',
    '--format=%(refname:short)\t%(if)%(*committerdate)%(then)%(*committerdate:short)%(else)%(committerdate:short)%(end)',
    'refs/tags',
  ]);
  if (!out) return [];
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [tag, date] = line.split('\t');
      return { tag: tag!, date: date || undefined };
    });
}

/** The default branch of `origin`, when git knows it. */
export function defaultBranch(cwd: string): string | undefined {
  const ref = git(cwd, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  return ref?.replace(/^refs\/remotes\/origin\//, '') || undefined;
}

/** Paths of git submodules, relative to the repo root (from `.gitmodules`). */
export function submodulePaths(root: string): string[] {
  const out = git(root, ['config', '--file', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']);
  if (!out) return [];
  return out
    .split('\n')
    .map((line) => line.split(/\s+/).slice(1).join(' '))
    .filter(Boolean);
}
