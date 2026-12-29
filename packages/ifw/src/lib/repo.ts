/**
 * The repo around an entry: where entries are (spec §4.1), the `.ifw.yaml`
 * files above each one (§4.2) and its releases (§2.6): the repo's tags, or
 * with `online`, the forge's releases, combined with the versions the author
 * wrote in `releases` (§4.3).
 */
import { existsSync, readdirSync, realpathSync, statSync, type Dirent } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import {
  DEFAULTS_FILENAMES,
  ENTRY_FILENAMES,
  findDefaultsFile,
  findInfoFile,
  loadInfo,
  type InfoDocument,
} from './document.js';
import { createForgeClient, type ForgeClient, type ForgeRelease } from './forge.js';
import { listTags, remoteUrl, repoRoot, submodulePaths } from './git.js';
import { parseForge, recogniseForge, type Forge, type ForgeKind } from './identity.js';
import { isMap, resolveEntry, type FieldMap, type Resolution } from './resolve.js';
import { isSpecUrl } from './schema.js';
import { compareVersions, globToRegExp, parseVersion, sameVersion, sortReleasesNewestFirst, versionFromTag } from './versions.js';

export interface Release {
  version: string;
  /** The tag: releases from the forge or from tags only. */
  tag?: string;
  date?: string;
  /** Names of the assets uploaded to it: forge releases only. */
  assets?: string[];
  /** Flagged as a pre-release on the forge. */
  prerelease?: boolean;
  /** Hand-written in `releases`, and not on the forge. */
  authored?: boolean;
}

export interface Entry {
  /** Absolute path of the entry's `info.yaml`. */
  path: string;
  /** Absolute directory. */
  dir: string;
  /** Directory relative to the repo root, `.` at the root. */
  relDir: string;
  /** Both `info.yaml` and `info.yml` are here. */
  duplicate: boolean;
}

/**
 * An `info.yaml` found in a walk. Only files whose `schema` is this spec's are
 * entries (spec §4.1). One with no `schema` may be an entry whose author forgot
 * the line; one with another `schema` is someone else's file. A file that does
 * not parse counts as an entry, so its errors are reported.
 */
export type CandidateStatus = 'entry' | 'no-schema' | 'foreign';

export interface Candidate extends Entry {
  status: CandidateStatus;
}

export interface Repo {
  /** The git top level, or the directory that was scanned when there is no repo. */
  root: string;
  isGit: boolean;
  /** Every entry in the repo, whatever was asked for: files whose `schema` is this spec's. */
  entries: Entry[];
  /** Every `info.yaml` or `info.yml` found, entries or not. */
  candidates: Candidate[];
  /** The root `.ifw.yaml`'s `entries`, when it has them. */
  entryPatterns?: string[];
  /** Patterns from `entries` that matched no `info.yaml`. */
  emptyPatterns: string[];
  /** Directories holding both `.ifw.yaml` and `.ifw.yml`. */
  duplicateDefaults: string[];
}

const toPosix = (path: string): string => path.split(sep).join('/');

const real = (path: string): string => (existsSync(path) ? realpathSync(path) : resolve(path));

/**
 * Every directory under `root`, skipping dot-directories, `node_modules` and
 * submodules. Symlinked directories are not followed: one can point outside
 * the repo, or back up at a parent and loop.
 */
function walkDirs(root: string, skip: Set<string>): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    out.push(dir);
    let items: Dirent[];
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (!item.isDirectory() || item.name.startsWith('.') || item.name === 'node_modules') continue;
      const path = join(dir, item.name);
      if (!skip.has(path)) visit(path);
    }
  };
  visit(root);
  return out;
}

/** Whether an `info.yaml` is an entry, by its `schema` (see `CandidateStatus`). */
async function candidateStatus(path: string): Promise<CandidateStatus> {
  let doc: InfoDocument;
  try {
    doc = await loadInfo(path, 'entry');
  } catch {
    return 'entry';
  }
  if (doc.problems.length || !isMap(doc.data)) return 'entry';
  const schema = doc.data.schema;
  if (schema === undefined) return 'no-schema';
  return typeof schema === 'string' && !isSpecUrl(schema, 'info') ? 'foreign' : 'entry';
}

async function readRootPatterns(root: string): Promise<string[] | undefined> {
  const file = findDefaultsFile(root);
  if (!file) return undefined;
  const doc = await loadInfo(file, 'defaults');
  const entries = isMap(doc.data) ? doc.data.entries : undefined;
  return Array.isArray(entries) ? entries.filter((item): item is string => typeof item === 'string') : undefined;
}

const cache = new Map<string, Promise<Repo>>();

/** The repo holding `path` (a file or a directory). */
export function loadRepo(path: string): Promise<Repo> {
  const start = real(path);
  const dir = existsSync(start) && statSync(start).isDirectory() ? start : dirname(start);
  const top = repoRoot(dir);
  const root = top ? real(top) : dir;
  let pending = cache.get(root);
  if (!pending) {
    pending = scanRepo(root, Boolean(top));
    cache.set(root, pending);
  }
  return pending;
}

async function scanRepo(root: string, isGit: boolean): Promise<Repo> {
  const skip = new Set(submodulePaths(root).map((path) => join(root, path)));
  const dirs = walkDirs(root, skip);
  const patterns = await readRootPatterns(root);
  const repo: Repo = { root, isGit, entries: [], candidates: [], emptyPatterns: [], duplicateDefaults: [] };

  for (const dir of dirs) {
    if (DEFAULTS_FILENAMES.every((name) => existsSync(join(dir, name)))) repo.duplicateDefaults.push(dir);
  }

  let candidates = dirs;
  if (patterns) {
    repo.entryPatterns = patterns;
    const matchers = patterns.map((pattern) => ({ pattern, re: globToRegExp(pattern.replace(/\/+$/, ''), { segments: true }) }));
    const hits = new Set<string>();
    candidates = dirs.filter((dir) => {
      const rel = toPosix(relative(root, dir)) || '.';
      const matched = matchers.filter(({ re }) => re.test(rel));
      if (matched.length && findInfoFile(dir)) for (const { pattern } of matched) hits.add(pattern);
      return matched.length > 0;
    });
    repo.emptyPatterns = patterns.filter((pattern) => !hits.has(pattern));
  }

  for (const dir of candidates) {
    const path = findInfoFile(dir);
    if (!path) continue;
    const entry: Entry = {
      path,
      dir,
      relDir: toPosix(relative(root, dir)) || '.',
      duplicate: ENTRY_FILENAMES.every((name) => existsSync(join(dir, name))),
    };
    const status = await candidateStatus(path);
    repo.candidates.push({ ...entry, status });
    if (status === 'entry') repo.entries.push(entry);
  }
  return repo;
}

/** Forget scanned repos, after a command changed which files are entries (`ifw fix` adding `schema`). */
export function clearRepoCache(): void {
  cache.clear();
}

/** `.ifw.yaml` files from the repo root down to `dir`, root first. */
export function defaultsChain(repo: Repo, dir: string): string[] {
  const chain: string[] = [];
  const rel = relative(repo.root, dir);
  if (rel.startsWith('..')) {
    const own = findDefaultsFile(dir);
    return own ? [own] : [];
  }
  const parts = rel ? rel.split(sep) : [];
  for (let i = 0; i <= parts.length; i++) {
    const file = findDefaultsFile(join(repo.root, ...parts.slice(0, i)));
    if (file) chain.push(file);
  }
  return chain;
}

/** The `defaults` block of a `.ifw.yaml`, when it parses. */
export function defaultsOf(doc: InfoDocument): FieldMap {
  return isMap(doc.data) && isMap(doc.data.defaults) ? doc.data.defaults : {};
}

export interface KnownReleases {
  /** The release list, newest first. */
  releases: Release[];
  /**
   * Where it came from: the forge's releases, or the repo's own tags (followed by
   * any older hand-written versions), or, when neither has any, `releases` alone.
   */
  from: 'forge' | 'tags' | 'authored';
  /**
   * Hand-written versions the forge (or the tags) doesn't have yet and that are
   * newer than its oldest release: not released yet, so not in `releases`.
   */
  pending?: Release[];
  /** Why the forge's releases could not be read, when `online` asked for them. */
  problem?: string;
}

/** How an entry's releases are found. */
export interface ReleaseOptions {
  /** Read the forge's releases. Without it, the repo's tags stand in. */
  online?: boolean;
  /** Replace the real forge clients (tests). */
  forgeClient?: (forge: Forge & { kind: ForgeKind }) => ForgeClient;
}

/** The forge's releases, drafts left out, once per repo. Undefined when there is no recognised forge. */
const forgeReleaseCache = new WeakMap<Repo, Promise<{ releases?: ForgeRelease[]; problem?: string }>>();

export function forgeReleases(repo: Repo, options: ReleaseOptions): Promise<{ releases?: ForgeRelease[]; problem?: string }> {
  let pending = forgeReleaseCache.get(repo);
  if (!pending) {
    pending = (async () => {
      const remote = repo.isGit ? remoteUrl(repo.root) : undefined;
      const forge = await recogniseForge(parseForge(remote));
      if (!forge) return {};
      try {
        const all = await (options.forgeClient ?? createForgeClient)(forge).releases();
        return { releases: all.filter((release) => !release.draft) };
      } catch (error) {
        return { problem: (error as Error).message };
      }
    })();
    forgeReleaseCache.set(repo, pending);
  }
  return pending;
}

/**
 * The versions an author wrote in `releases`, in the order written (newest
 * first). An unquoted number still counts (a warning asks to quote it).
 */
export function authoredReleases(data: FieldMap): Release[] {
  if (!Array.isArray(data.releases)) return [];
  const out: Release[] = [];
  for (const item of data.releases) {
    if (!isMap(item)) continue;
    const version = typeof item.version === 'string' || typeof item.version === 'number' ? String(item.version) : '';
    if (!version || out.some((release) => sameVersion(release.version, version))) continue;
    out.push({ version, ...(typeof item.date === 'string' ? { date: item.date } : {}), authored: true });
  }
  return out;
}

/** A hand-written version is older than a release: by version when both parse, else by date when both have one. */
function olderThan(authored: Release, release: Release): boolean {
  const order = compareVersions(authored.version, release.version);
  if (order !== undefined) return order < 0;
  return Boolean(authored.date && release.date && authored.date < release.date);
}

/**
 * Combine the derived release list with the hand-written one (spec §4.3). With
 * no derived releases, the hand-written list is the release list. Otherwise the
 * forge wins for every version it has; a hand-written version it doesn't have
 * is kept as history when it is older than the oldest derived release, and is
 * pending (not released yet) when it isn't.
 */
export function combineReleases(derived: Release[], authored: Release[]): { releases: Release[]; pending: Release[] } {
  if (!authored.length) return { releases: derived, pending: [] };
  if (!derived.length) return { releases: authored, pending: [] };
  const oldest = derived[derived.length - 1]!;
  const history: Release[] = [];
  const pending: Release[] = [];
  for (const release of authored) {
    if (derived.some(({ version }) => sameVersion(version, release.version))) continue;
    (olderThan(release, oldest) ? history : pending).push(release);
  }
  return { releases: [...derived, ...history], pending };
}

/** A pre-release (spec §2.6): flagged as one on the forge, or a version with a SemVer `-prerelease` part. */
export function isPrerelease(release: Release): boolean {
  return release.prerelease === true || (parseVersion(release.version)?.prerelease.length ?? 0) > 0;
}

/** The default `recommended_version` (spec §4.3): the newest release that isn't a pre-release, else the newest. */
export function defaultRelease(releases: Release[]): string | undefined {
  return (releases.find((release) => !isPrerelease(release)) ?? releases[0])?.version;
}

/** The forge's releases, or the repo's tags when it has none, claimed by this entry (spec §2.6, §4.3). */
function derivedReleases(repo: Repo, data: FieldMap, fromForge?: ForgeRelease[]): Omit<KnownReleases, 'pending'> | undefined {
  const releaseTags = typeof data.release_tags === 'string' ? data.release_tags : undefined;
  const claims = Boolean(releaseTags) || repo.entries.length <= 1;
  if (fromForge?.length) {
    const byVersion = new Map<string, Release>();
    for (const { tag, date, assets, prerelease } of claims ? fromForge : []) {
      const version = versionFromTag(tag, releaseTags);
      if (version !== undefined && !byVersion.has(version)) {
        byVersion.set(version, { version, tag, date, assets: assets.map((asset) => asset.name), ...(prerelease ? { prerelease } : {}) });
      }
    }
    return { releases: sortReleasesNewestFirst([...byVersion.values()]), from: 'forge' };
  }
  if (!repo.isGit) return undefined;
  if (!claims) return { releases: [], from: 'tags' };
  const byVersion = new Map<string, Release>();
  for (const { tag, date } of listTags(repo.root)) {
    const version = versionFromTag(tag, releaseTags);
    if (version !== undefined && !byVersion.has(version)) byVersion.set(version, { version, tag, date });
  }
  return { releases: sortReleasesNewestFirst([...byVersion.values()]), from: 'tags' };
}

/**
 * The releases an entry knows about, newest first: the forge's releases when
 * they are given and there are any, otherwise the repo's tags (spec §2.6),
 * combined with the hand-written `releases` (`combineReleases`). In a repo with
 * more than one entry, only tags matching the entry's `release_tags` count, and
 * with no `release_tags` it gets none.
 */
export function knownReleases(repo: Repo, data: FieldMap, fromForge?: ForgeRelease[]): KnownReleases | undefined {
  const derived = derivedReleases(repo, data, fromForge);
  const authored = authoredReleases(data);
  if (!authored.length) return derived;
  if (!derived?.releases.length) return { releases: authored, from: 'authored' };
  const { releases, pending } = combineReleases(derived.releases, authored);
  return { releases, from: derived.from, ...(pending.length ? { pending } : {}) };
}

export interface LoadedEntry {
  entry: Entry;
  doc: InfoDocument;
  /** `.ifw.yaml` files above it, root first. */
  defaults: InfoDocument[];
  known?: KnownReleases;
  resolution: Resolution;
}

/** Everything about one entry, resolved for `version` (or its default version). */
export async function loadEntry(repo: Repo, entry: Entry, display: string, version?: string, options: ReleaseOptions = {}): Promise<LoadedEntry> {
  return entryContext(repo, entry, await loadInfo(display, 'entry'), version, options);
}

/** The entry for a document already in memory (`init` checks what it is about to write). */
export function entryFor(repo: Repo, doc: InfoDocument): Entry {
  const dir = real(doc.dir ?? process.cwd());
  const path = join(dir, basename(doc.file));
  return (
    repo.candidates.find((entry) => entry.dir === dir) ?? {
      path,
      dir,
      relDir: toPosix(relative(repo.root, dir)) || '.',
      duplicate: false,
    }
  );
}

export async function entryContext(repo: Repo, entry: Entry, doc: InfoDocument, version?: string, options: ReleaseOptions = {}): Promise<LoadedEntry> {
  const defaults = await Promise.all(defaultsChain(repo, entry.dir).map((file) => loadInfo(file, 'defaults')));
  const data = isMap(doc.data) ? doc.data : {};
  const layers = defaults.map(defaultsOf);
  const merged = resolveEntry(data, layers, { version: undefined }).entry;
  const forge = options.online ? await forgeReleases(repo, options) : {};
  const known = knownReleases(repo, merged, forge.releases);
  if (known && forge.problem) known.problem = forge.problem;
  const resolution = resolveEntry(data, layers, { version, defaultRelease: defaultRelease(known?.releases ?? []) });
  return { entry, doc, defaults, known, resolution };
}

/** True when a parsed file is one of ours: its `schema` is a URL of this spec (spec §4.1). */
export function isEntryFile(doc: InfoDocument): boolean {
  return isMap(doc.data) && isSpecUrl(doc.data.schema, 'info');
}
