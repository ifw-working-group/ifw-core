import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { parseInfo, type FileKind } from '../src/lib/document.js';
import { validateDocument, type ValidateOptions, type ValidationResult } from '../src/lib/validate.js';

export const PKG = fileURLToPath(new URL('../', import.meta.url));
export const REPO = fileURLToPath(new URL('../../../', import.meta.url));
export const EXAMPLES = `${PKG}examples/`;
export const FIXTURES = `${REPO}test/fixtures/`;
export const FIRMWARE_EXAMPLE = `${EXAMPLES}firmware/info.yaml`;
export const TOOL_EXAMPLE = `${EXAMPLES}tool/info.yaml`;
export const MONOREPO_EXAMPLE = `${EXAMPLES}monorepo/`;
export const INVALID_EXAMPLE = `${EXAMPLES}invalid/info.yaml`;

export const CORE_URL = 'https://schema.ifw-wg.org/info/v1.json';
export const IFW_URL = 'https://schema.ifw-wg.org/ifw/v1.json';
export const EXAMPLESITE_URL = 'https://example.org/schema/x-examplesite/v1.json';

/** The smallest entry that has no errors and no warnings (only infos) when checked without a repo. */
export function minimal(): Record<string, any> {
  return {
    schema: CORE_URL,
    name: 'Test Project',
    kind: 'firmware',
    summary: 'Adds a test oscillator to the device.',
    authors: [{ name: 'Jane Doe' }],
    license: 'MIT',
    hosts: ['korg-nts-1'],
    firmware_type: 'app',
  };
}

/** `minimal()` as YAML text, for writing to disk. */
export const minimalText = (extra: Record<string, unknown> = {}): string => stringify({ ...minimal(), ...extra });

const FILE_FOR: Record<FileKind, string> = { entry: 'info.yaml', defaults: '.ifw.yaml' };

/** Validate data as if it were a file that did not come from disk (no repository checks). */
export function check(data: unknown, options: ValidateOptions = {}, kind: FileKind = 'entry'): Promise<ValidationResult> {
  return validateDocument(parseInfo(FILE_FOR[kind], stringify(data), kind), options);
}

export function checkText(text: string, kind: FileKind = 'entry', options: ValidateOptions = {}): Promise<ValidationResult> {
  return validateDocument(parseInfo(FILE_FOR[kind], text, kind), options);
}

export const errors = (r: ValidationResult) => r.diagnostics.filter((d) => d.severity === 'error');
export const warnings = (r: ValidationResult) => r.diagnostics.filter((d) => d.severity === 'warning');
export const infos = (r: ValidationResult) => r.diagnostics.filter((d) => d.severity === 'info');
export const messages = (r: ValidationResult) => r.diagnostics.map((d) => `${d.severity}: ${d.path}: ${d.message}`).join('\n');

export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  // The real path: git reports real paths, and macOS tmpdir() is a symlink.
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'ifw-test-')));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export interface CliResult {
  status: number;
  stdout: string;
  stderr: string;
}

/**
 * Runs the CLI in a child process. `IFW_OFFLINE` keeps `init` and `fix` from
 * asking a forge for a repository id, and stdin is closed so nothing can
 * prompt or confirm. `env` sets variables a test needs (`IFW_PLUGIN_PATH`,
 * `IFW_HOME`, `IFW_VOCABULARY`, `IFW_REGISTRY`, `IFW_SCHEMAS`, `IFW_GITHUB_REPO`);
 * they are cleared otherwise. `IFW_HOME` points at a folder that doesn't
 * exist, so plugins installed on the machine running the tests are never
 * loaded. `IFW_VOCABULARY` is cleared to an empty path, so the CLI runs
 * unseeded rather than reading the repo's vocabulary/features.json, unless a
 * test names a vocabulary file.
 */
export function cli(args: string[], cwd = PKG, env: Record<string, string> = {}): CliResult {
  const base: NodeJS.ProcessEnv = { ...process.env };
  delete base.FORCE_COLOR;
  delete base.IFW_GITHUB_REPO;
  delete base.IFW_PLUGIN_PATH;
  delete base.IFW_PLUGIN_REPO;
  base.IFW_HOME = join(PKG, 'test', '.no-ifw-home');
  base.IFW_VOCABULARY = '';
  delete base.IFW_REGISTRY;
  delete base.IFW_SCHEMAS;
  const r = spawnSync(process.execPath, [`${PKG}node_modules/tsx/dist/cli.mjs`, `${PKG}src/cli.ts`, ...args], {
    cwd,
    // Ignore the machine's git config, so `init` sees no user.name unless a
    // test repo sets one. CI runners have none; a laptop usually does.
    env: { ...base, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...env, NO_COLOR: '1', IFW_OFFLINE: '1' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { status: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

export function git(cwd: string, args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** Write files (relative path -> content) under `dir`, creating directories. */
export async function writeTree(dir: string, files: Record<string, string>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
}

export interface TempRepoOptions {
  /** Remote URL for `origin`. Nothing is ever fetched from it. */
  remote?: string;
  /** Pretend HEAD is on the remote's main branch, with no network. */
  pushed?: boolean;
  /** Files to write before the commit, by relative path. */
  files?: Record<string, string>;
  /** Tag the commit (one tag, or several). */
  tag?: string | string[];
  /** Commit the files (default true). */
  commit?: boolean;
}

/** A throwaway git repository in `dir`. Remote state is faked locally. Signing is off in the repo only. */
export async function makeRepo(dir: string, options: TempRepoOptions = {}): Promise<void> {
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  git(dir, ['config', 'tag.gpgsign', 'false']);
  git(dir, ['config', 'user.name', 'Test User']);
  git(dir, ['config', 'user.email', 'test@example.invalid']);
  await writeTree(dir, options.files ?? {});
  if (options.commit !== false) {
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '--allow-empty', '-m', 'initial']);
    for (const tag of [options.tag ?? []].flat()) git(dir, ['tag', tag]);
  }
  if (options.remote) git(dir, ['remote', 'add', 'origin', options.remote]);
  if (options.pushed && options.commit !== false) git(dir, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
}

/** The remote the "pushed" repos use. */
export const GITHUB_REMOTE = 'git@github.com:example-owner/example-repo.git';

/** Run `fn` in a fresh temp repo holding `files`. */
export function inRepo<T>(files: Record<string, string>, options: TempRepoOptions, fn: (dir: string) => Promise<T>): Promise<T> {
  return withTempDir(async (dir) => {
    await makeRepo(dir, { ...options, files });
    return fn(dir);
  });
}
