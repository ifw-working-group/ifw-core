/**
 * `ifw sync` (spec §4.3): write `info-lock.yaml` beside each `info.yaml`, from
 * the forge's releases, the repo's files and the pins its manifests state.
 *
 * The forge is reached through a `ForgeClient`, so tests inject a fake. The
 * parts that decide what goes in the lock (`selectReleases`, `buildLock`,
 * `serializeLock`) are pure.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { isDeepStrictEqual, promisify } from 'node:util';
import { Document, Pair, Scalar, YAMLMap, isMap as isYamlMap, isScalar, parseDocument, visit } from 'yaml';
import { LOCK_FILENAME, parseInfo } from './document.js';
import { git, listTags, normalizeRemote, remoteUrl, defaultBranch as gitDefaultBranch } from './git.js';
import {
  ID_PATTERN,
  computeId,
  parseForge,
  recogniseForge,
  type Forge,
  type ForgeKind,
} from './identity.js';
import { VERSION } from './paths.js';
import { defaultsOf, isEntryFile, loadEntry, loadRepo, lockPath, type Entry, type Repo } from './repo.js';
import { isMap, resolveEntry, type FieldMap } from './resolve.js';
import { schemaUrl, specValidator } from './schema.js';
import { relativeTo } from './validate.js';
import { globMatch, sortReleasesNewestFirst, versionFromTag } from './versions.js';

const execFileP = promisify(execFile);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One file uploaded to a release. Forge-generated source archives are never listed. */
export interface ForgeAsset {
  name: string;
  /** Where the bytes can be fetched. */
  url: string;
  /** An authenticated API URL for the bytes, when the forge has one (private repos). */
  apiUrl?: string;
  /** Lowercase hex, when the forge states it (GitHub's `digest`) or after it was computed. */
  sha256?: string;
}

export interface ForgeRelease {
  tag: string;
  /** Publish date, `YYYY-MM-DD`, UTC. For a tag: the tagged commit's date. */
  date: string;
  draft?: boolean;
  assets: ForgeAsset[];
}

export interface ForkParent {
  host: string;
  /** `owner/repo` */
  path: string;
  /** The parent's permanent numeric repo id. */
  id: string | number;
  defaultBranch?: string;
}

/** What `sync` needs from a forge. */
export interface ForgeClient {
  /** Every release, drafts included (they are filtered out), newest first where the forge says so. */
  releases(): Promise<ForgeRelease[]>;
  /** The bytes of an asset, to be hashed. */
  download(asset: ForgeAsset): Promise<AsyncIterable<Uint8Array>>;
  defaultBranch?(): Promise<string | undefined>;
  /** The repo's parent when it is a fork. */
  forkParent?(): Promise<ForkParent | undefined>;
  /** The `id` in the parent's `info.yaml` at `dir` on its default branch, when it has one. */
  parentEntryId?(parent: ForkParent, dir: string): Promise<string | undefined>;
}

export interface LockPin {
  version?: string;
  commit?: string;
  from: string;
}
export type LockPins = Record<string, LockPin>;
export interface LockRelease {
  version: string;
  tag: string;
  date: string;
  assets?: Record<string, { sha256: string }>;
  dependencies?: LockPins;
}
export interface LockData {
  schema: string;
  synced: string;
  repo: string;
  releases?: LockRelease[];
  files?: Record<string, { sha256: string }>;
  dependencies?: LockPins;
}

/** An entry's `built_with.dependencies` item without an authored `version`. */
export interface Dependency {
  name: string;
  source?: string;
}

/** The pins a manifest or submodule states for `deps`, at a git ref (the working tree when undefined). */
export type PinReader = (deps: Dependency[], ref?: string) => LockPins;

// ---------------------------------------------------------------------------
// Pure: what the entry says
// ---------------------------------------------------------------------------

const maps = (value: unknown): FieldMap[] => (Array.isArray(value) ? value.filter(isMap) : []);

/** The entry with defaults applied and no `versions` override. */
export function baseEntry(data: FieldMap, defaults: FieldMap[] = []): FieldMap {
  return resolveEntry({ ...data, versions: undefined }, defaults).entry;
}

/** `release_asset` patterns of an entry's artifacts and their parts. */
export function releaseAssetPatterns(entry: FieldMap): string[] {
  const out: string[] = [];
  for (const artifact of maps(entry.artifacts)) {
    if (typeof artifact.release_asset === 'string') out.push(artifact.release_asset);
    for (const part of maps(artifact.parts)) if (typeof part.release_asset === 'string') out.push(part.release_asset);
  }
  return [...new Set(out)];
}

/** Repo `file` paths of artifacts and parts: the top level and every `versions` override, as written. */
export function artifactFilePaths(data: FieldMap, defaults: FieldMap[] = []): string[] {
  const lists: unknown[] = [baseEntry(data, defaults).artifacts];
  if (isMap(data.versions)) for (const layer of Object.values(data.versions)) if (isMap(layer)) lists.push(layer.artifacts);
  const out: string[] = [];
  for (const list of lists) {
    for (const artifact of maps(list)) {
      if (typeof artifact.file === 'string') out.push(artifact.file);
      for (const part of maps(artifact.parts)) if (typeof part.file === 'string') out.push(part.file);
    }
  }
  return [...new Set(out)];
}

/** `built_with.dependencies` that have no authored `version`: the ones a pin is looked up for. */
export function unpinnedDependencies(entry: FieldMap): Dependency[] {
  const builtWith = isMap(entry.built_with) ? entry.built_with : {};
  const out: Dependency[] = [];
  for (const item of Array.isArray(builtWith.dependencies) ? builtWith.dependencies : []) {
    if (typeof item === 'string') out.push({ name: item });
    else if (isMap(item) && typeof item.name === 'string') {
      const authored = item.version !== undefined && item.version !== null && String(item.version) !== '';
      if (!authored) out.push({ name: item.name, source: typeof item.source === 'string' ? item.source : undefined });
    }
  }
  return out;
}

export interface MatchedAssets {
  matched: ForgeAsset[];
  /** Patterns that matched more than one asset. */
  ambiguous: { pattern: string; names: string[] }[];
}

/** The assets some pattern matches (all of them, when a pattern matches several). */
export function matchAssets(patterns: string[], assets: ForgeAsset[]): MatchedAssets {
  const hit = new Set<ForgeAsset>();
  const ambiguous: MatchedAssets['ambiguous'] = [];
  for (const pattern of patterns) {
    const names = assets.filter((asset) => globMatch(pattern, asset.name));
    for (const asset of names) hit.add(asset);
    if (names.length > 1) ambiguous.push({ pattern, names: names.map((asset) => asset.name) });
  }
  return { matched: assets.filter((asset) => hit.has(asset)), ambiguous };
}

export interface SelectedRelease {
  release: ForgeRelease;
  version: string;
  /** The entry as resolved for this version (a `versions` key replaces the top-level `artifacts`). */
  entry: FieldMap;
  assets: ForgeAsset[];
  warnings: string[];
}

export interface SelectInput {
  /** The entry as authored. */
  entry: FieldMap;
  /** `defaults` blocks of the `.ifw.yaml` files above it, root first. */
  defaults?: FieldMap[];
  /** The repo has one entry, so every release is its own. */
  soleEntry: boolean;
  releases: ForgeRelease[];
}

/** This entry's releases, newest first, with the assets its patterns match. */
export function selectReleases(input: SelectInput): SelectedRelease[] {
  const defaults = input.defaults ?? [];
  const base = baseEntry(input.entry, defaults);
  const releaseTags = typeof base.release_tags === 'string' ? base.release_tags : undefined;
  if (!releaseTags && !input.soleEntry) return [];

  const byVersion = new Map<string, ForgeRelease>();
  for (const release of input.releases) {
    if (release.draft) continue;
    const version = versionFromTag(release.tag, releaseTags);
    if (version === undefined || !release.date) continue;
    if (!byVersion.has(version)) byVersion.set(version, release);
  }
  // Newest first by publish date: version order breaks down for tags such as `HSv1.99Repeating`.
  const ordered = sortReleasesNewestFirst([...byVersion].map(([version, release]) => ({ version, date: release.date, release })));
  return ordered.map(({ version, release }) => {
    const entry = resolveEntry(input.entry, defaults, { version }).entry;
    const { matched, ambiguous } = matchAssets(releaseAssetPatterns(entry), release.assets);
    const warnings = ambiguous.map(
      ({ pattern, names }) =>
        `\`${pattern}\` matches ${names.length} assets in ${release.tag} (${names.join(', ')}); all are recorded, and \`ifw check\` reports it as an error`,
    );
    return { release, version, entry, assets: matched, warnings };
  });
}

export interface BuildInput extends SelectInput {
  synced: string;
  repo: string;
  /** Repo file path (as written in the entry) -> sha256. */
  files?: Record<string, string>;
  pins?: PinReader;
}

export interface BuildResult {
  lock: LockData;
  warnings: string[];
}

/** The tag as a git ref, so a branch of the same name can't be read instead. */
export const tagRef = (tag: string): string => `refs/tags/${tag}`;

/**
 * The lock for an entry. Every asset a pattern matches must already carry its
 * `sha256` (see `ensureHashes`); empty optional keys are left out.
 */
export function buildLock(input: BuildInput): BuildResult {
  const warnings: string[] = [];
  const lock: LockData = { schema: schemaUrl('info-lock'), synced: input.synced, repo: input.repo };

  const releases: LockRelease[] = [];
  for (const selected of selectReleases(input)) {
    warnings.push(...selected.warnings);
    const release: LockRelease = { version: selected.version, tag: selected.release.tag, date: selected.release.date };
    const assets: Record<string, { sha256: string }> = {};
    for (const asset of selected.assets) {
      if (!asset.sha256) throw new Error(`no sha256 for asset ${asset.name} of ${selected.release.tag}`);
      assets[asset.name] = { sha256: asset.sha256 };
    }
    if (Object.keys(assets).length) release.assets = assets;
    const deps = input.pins ? input.pins(unpinnedDependencies(selected.entry), tagRef(selected.release.tag)) : {};
    if (Object.keys(deps).length) release.dependencies = deps;
    releases.push(release);
  }
  if (releases.length) lock.releases = releases;

  const files = Object.fromEntries(Object.entries(input.files ?? {}).map(([path, sha256]) => [path, { sha256 }]));
  if (Object.keys(files).length) lock.files = files;

  const pins = input.pins ? input.pins(unpinnedDependencies(baseEntry(input.entry, input.defaults ?? []))) : {};
  if (Object.keys(pins).length) lock.dependencies = pins;
  return { lock, warnings };
}

export const LOCK_HEADER = [
  '# info-lock.yaml. Written by `ifw sync`; do not edit.',
  '# Dependency pins are read from .gitmodules and package.json only; other manifests (platformio.ini, Cargo.lock...) are not read.',
].join('\n');

/** The lock as YAML text: versions quoted, hashes and pins on one line, dates plain. */
export function serializeLock(lock: LockData): string {
  const doc = new Document(lock);
  visit(doc, {
    Map(_key, node) {
      const keys = node.items.map((pair) => (isScalar(pair.key) ? String(pair.key.value) : ''));
      if (keys.length === 1 && keys[0] === 'sha256') node.flow = true;
      else if (keys.includes('from') && keys.every((key) => ['version', 'commit', 'from'].includes(key))) node.flow = true;
    },
    Pair(_key, pair) {
      if (isScalar(pair.key) && pair.key.value === 'version' && isScalar(pair.value) && typeof pair.value.value === 'string') {
        pair.value.type = Scalar.QUOTE_DOUBLE;
      }
    },
  });
  return `${LOCK_HEADER}\n${doc.toString({ lineWidth: 0 })}`;
}

/** Problems of a lock's text against the schema (and as YAML); empty when it is valid. */
export function lockProblems(text: string): string[] {
  const doc = parseInfo(LOCK_FILENAME, text, 'lock');
  if (doc.problems.length) return doc.problems.map((problem) => problem.message);
  const validate = specValidator('info-lock');
  if (validate(doc.data)) return [];
  return (validate.errors ?? []).map((error) => `${error.instancePath || '/'} ${error.message ?? 'is invalid'}`);
}

/** True when two locks differ only in `synced`. */
export const sameLock = (a: unknown, b: unknown): boolean =>
  isMap(a) && isMap(b) && isDeepStrictEqual({ ...a, synced: '' }, { ...b, synced: '' });

/**
 * The entry's folder URL, for an entry that is not at the repo root: the
 * folder on the default branch (`/-/tree/` on GitLab, `/src/branch/` on Forgejo/Gitea, `/tree/` on GitHub).
 */
export function entryRepoUrl(remote: string, kind: ForgeKind | undefined, relDir: string, branch: string): string {
  if (relDir === '.' || relDir === '') return remote;
  const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');
  const path = kind === 'gitlab' ? '/-/tree/' : kind === 'forgejo' ? '/src/branch/' : '/tree/';
  return `${remote}${path}${encode(branch)}/${encode(relDir)}`;
}

/**
 * Add `based_on` to the text of an `info.yaml`, keeping comments and order:
 * after `same_as`, else after the last relation-like field, else before
 * `versions` and the `x-` blocks, else at the end.
 */
export function addBasedOn(text: string, id: string): string {
  const doc = parseDocument(text, { version: '1.2', merge: false, uniqueKeys: true });
  if (!isYamlMap(doc.contents)) throw new Error('info.yaml is not a mapping');
  const map = doc.contents as YAMLMap;
  const keyOf = (pair: Pair) => (isScalar(pair.key) ? String(pair.key.value) : '');
  const keys = map.items.map(keyOf);
  if (keys.includes('based_on')) return text;
  let at = keys.indexOf('same_as') + 1;
  if (at === 0) {
    const tail = keys.findIndex((key) => key === 'versions' || key.startsWith('x-'));
    at = tail === -1 ? keys.length : tail;
  }
  map.items.splice(at, 0, doc.createPair('based_on', id));
  return doc.toString({ lineWidth: 0 });
}

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------

export async function hashStream(chunks: AsyncIterable<Uint8Array>): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of chunks) hash.update(chunk);
  return hash.digest('hex');
}

export const hashFile = (path: string): Promise<string> => hashStream(createReadStream(path));

/** Lowercase hex from a forge's `sha256:<hex>` digest, when it is one. */
export function digestSha256(digest: unknown): string | undefined {
  const match = typeof digest === 'string' ? /^sha256:([0-9a-fA-F]{64})$/.exec(digest) : null;
  return match ? match[1]!.toLowerCase() : undefined;
}

/** Fill in `sha256` of every matched asset: the forge's digest when it gave one, else download and hash. */
export async function ensureHashes(
  selected: SelectedRelease[],
  client: ForgeClient | undefined,
  cache = new Map<string, Promise<string>>(),
): Promise<void> {
  for (const { release, assets } of selected) {
    for (const asset of assets) {
      if (asset.sha256) continue;
      if (!client) throw new Error(`no forge to download ${asset.name} of ${release.tag} from`);
      let pending = cache.get(asset.url);
      if (!pending) {
        pending = client.download(asset).then(hashStream);
        cache.set(asset.url, pending);
      }
      try {
        asset.sha256 = await pending;
      } catch (error) {
        throw new Error(`could not hash ${asset.name} of ${release.tag}: ${(error as Error).message}`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Pins: .gitmodules and package.json
// ---------------------------------------------------------------------------

export interface Submodule {
  name: string;
  path: string;
  url?: string;
}

export function parseGitmodules(text: string): Submodule[] {
  const out: Submodule[] = [];
  let current: Submodule | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[submodule\s+"(.*)"\]$/.exec(line);
    if (section) {
      current = { name: section[1]!, path: '' };
      out.push(current);
      continue;
    }
    const pair = /^(\w+)\s*=\s*(.*)$/.exec(line);
    if (pair && current) {
      if (pair[1] === 'path') current.path = pair[2]!.trim();
      else if (pair[1] === 'url') current.url = pair[2]!.trim();
    }
  }
  return out.filter((submodule) => submodule.path);
}

const squash = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sameUrl = (a: string, b: string): boolean => normalizeRemote(a).toLowerCase() === normalizeRemote(b).toLowerCase();

/**
 * Read pins from `.gitmodules` (a submodule matches by the dependency's
 * `source` URL, or by its path basename or name, compared in kebab-case) and
 * from the entry's `package.json`. Other manifests are not read. `notes`
 * collects what could not be recorded.
 */
export function gitPinReader(root: string, relDir: string, notes: string[] = []): PinReader {
  const missingTags = new Set<string>();
  const read = (ref: string | undefined, path: string): string | undefined => {
    if (ref === undefined) {
      const file = join(root, path);
      return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    }
    return git(root, ['show', `${ref}:${path}`]);
  };
  const commitAt = (ref: string | undefined, path: string): string | undefined => {
    const tree = git(root, ['ls-tree', ref ?? 'HEAD', '--', path]);
    const fromTree = tree ? /^160000 commit ([0-9a-f]{7,64})\t/.exec(tree)?.[1] : undefined;
    if (fromTree) return fromTree;
    const staged = ref === undefined ? git(root, ['ls-files', '-s', '--', path]) : undefined;
    return staged ? /^160000 ([0-9a-f]{7,64}) \d\t/.exec(staged)?.[1] : undefined;
  };
  const packagePath = relDir === '.' ? 'package.json' : `${relDir}/package.json`;

  return (deps, ref) => {
    const pins: LockPins = {};
    if (deps.length === 0) return pins;
    if (ref !== undefined && git(root, ['rev-parse', '--verify', '--quiet', ref]) === undefined) {
      const tag = ref.replace(/^refs\/tags\//, '');
      if (!missingTags.has(tag)) {
        missingTags.add(tag);
        notes.push(`the tag ${tag} is not in this clone, so its dependency pins are not recorded (fetch the tags and sync again)`);
      }
      return pins;
    }
    const modulesText = read(ref, '.gitmodules');
    const submodules = modulesText ? parseGitmodules(modulesText) : [];
    let pkg: FieldMap = {};
    try {
      const text = read(ref, packagePath);
      pkg = text ? (JSON.parse(text) as FieldMap) : {};
    } catch {
      notes.push(`${packagePath} is not valid JSON, so its dependency pins are not recorded`);
    }
    const packages: Record<string, unknown> = {
      ...(isMap(pkg.devDependencies) ? pkg.devDependencies : {}),
      ...(isMap(pkg.dependencies) ? pkg.dependencies : {}),
    };

    for (const dep of deps) {
      if (!KEBAB.test(dep.name)) {
        notes.push(`dependency \`${dep.name}\` is not kebab-case, so its pin is not recorded`);
        continue;
      }
      const sub =
        submodules.find((candidate) => dep.source && candidate.url && sameUrl(dep.source, candidate.url)) ??
        submodules.find((candidate) => [basename(candidate.path), candidate.name, basename(candidate.name)].some((n) => squash(n) === squash(dep.name)));
      if (sub) {
        if (relDir !== '.') {
          notes.push(`the pin of \`${dep.name}\` is in .gitmodules, which is outside this entry's folder, and \`from\` cannot point outside it, so it is not recorded`);
        } else {
          const commit = commitAt(ref, sub.path);
          if (commit) {
            pins[dep.name] = { commit: commit.slice(0, 7), from: '.gitmodules' };
            continue;
          }
        }
      }
      const key = Object.keys(packages).find((name) => squash(name) === squash(dep.name) || squash(name.replace(/^@[^/]+\//, '')) === squash(dep.name));
      const version = key !== undefined ? packages[key] : undefined;
      if (typeof version === 'string' && version.trim()) pins[dep.name] = { version: version.trim(), from: 'package.json' };
    }
    return pins;
  };
}

// ---------------------------------------------------------------------------
// Forges
// ---------------------------------------------------------------------------

const toDate = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString().slice(0, 10);
};

const str = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

async function httpGet(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(url, {
    headers: { 'user-agent': `ifw/${VERSION}`, ...headers },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response;
}

async function httpStream(url: string, headers: Record<string, string> = {}): Promise<AsyncIterable<Uint8Array>> {
  const response = await fetch(url, { headers: { 'user-agent': `ifw/${VERSION}`, ...headers }, redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`${url} returned HTTP ${response.status}`);
  return Readable.fromWeb(response.body as never);
}

/** Every page of a list endpoint, until a page comes back empty. */
async function pagedJson(url: string, pageParam: string, sizeParam: string, size: number, headers: Record<string, string> = {}): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 1; page <= 100; page++) {
    const sep = url.includes('?') ? '&' : '?';
    const body = (await (await httpGet(`${url}${sep}${sizeParam}=${size}&${pageParam}=${page}`, { accept: 'application/json', ...headers })).json()) as unknown;
    if (!Array.isArray(body) || body.length === 0) break;
    out.push(...body);
  }
  return out;
}

async function gh(args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await execFileP('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
    return stdout;
  } catch {
    return undefined;
  }
}

async function* ghStream(endpoint: string): AsyncGenerator<Uint8Array> {
  const child = spawn('gh', ['api', endpoint, '-H', 'Accept: application/octet-stream'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const done = new Promise<number>((resolveCode) => {
    child.on('close', (code) => resolveCode(code ?? 1));
    child.on('error', () => resolveCode(1));
  });
  for await (const chunk of child.stdout) yield chunk as Uint8Array;
  if ((await done) !== 0) throw new Error(`gh could not download ${endpoint}`);
}

function githubRelease(raw: unknown): ForgeRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const date = toDate(raw.published_at) ?? toDate(raw.created_at);
  if (!date) return undefined;
  const assets: ForgeAsset[] = maps(raw.assets).flatMap((asset) => {
    const name = str(asset.name);
    const url = str(asset.browser_download_url);
    return name && url ? [{ name, url, apiUrl: str(asset.url), sha256: digestSha256(asset.digest) }] : [];
  });
  return { tag: raw.tag_name, date, draft: raw.draft === true, assets };
}

function gitlabRelease(raw: unknown): ForgeRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const date = toDate(raw.released_at) ?? toDate(raw.created_at);
  if (!date) return undefined;
  const links = isMap(raw.assets) ? maps(raw.assets.links) : [];
  const assets: ForgeAsset[] = links.flatMap((link) => {
    const name = str(link.name);
    const url = str(link.direct_asset_url) ?? str(link.url);
    return name && url ? [{ name, url }] : [];
  });
  return { tag: raw.tag_name, date, assets };
}

function forgejoRelease(raw: unknown): ForgeRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const date = toDate(raw.published_at) ?? toDate(raw.created_at);
  if (!date) return undefined;
  const assets: ForgeAsset[] = maps(raw.assets).flatMap((asset) => {
    const name = str(asset.name);
    const url = str(asset.browser_download_url);
    return name && url ? [{ name, url }] : [];
  });
  return { tag: raw.tag_name, date, draft: raw.draft === true, assets };
}

const compact = <T>(items: (T | undefined)[]): T[] => items.filter((item): item is T => item !== undefined);

/** The real client for a recognised forge. */
export function createForgeClient(forge: Forge & { kind: ForgeKind }): ForgeClient {
  if (forge.kind === 'github') return githubClient(forge);
  if (forge.kind === 'gitlab') {
    const api = `https://${forge.host}/api/v4/projects/${encodeURIComponent(forge.path)}`;
    return {
      async releases() {
        return compact((await pagedJson(`${api}/releases`, 'page', 'per_page', 100)).map(gitlabRelease));
      },
      download: (asset) => httpStream(asset.url),
      async defaultBranch() {
        return str(((await (await httpGet(api, { accept: 'application/json' })).json()) as FieldMap).default_branch);
      },
    };
  }
  const api = `https://${forge.host}/api/v1/repos/${forge.path}`;
  return {
    async releases() {
      return compact((await pagedJson(`${api}/releases`, 'page', 'limit', 50)).map(forgejoRelease));
    },
    download: (asset) => httpStream(asset.url),
    async defaultBranch() {
      return str(((await (await httpGet(api, { accept: 'application/json' })).json()) as FieldMap).default_branch);
    },
  };
}

function githubClient(forge: Forge): ForgeClient {
  const token = process.env.GITHUB_TOKEN;
  const headers: Record<string, string> = { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const api = `https://api.github.com/repos/${forge.path}`;

  /** `gh` first (it is signed in, so private repos work), else unauthenticated. */
  async function repoJson(): Promise<FieldMap> {
    const out = await gh(['api', `repos/${forge.path}`]);
    if (out) return JSON.parse(out) as FieldMap;
    return (await (await httpGet(api, headers)).json()) as FieldMap;
  }

  return {
    async releases() {
      const out = await gh(['api', '--paginate', '--slurp', `repos/${forge.path}/releases?per_page=100`]);
      let raw: unknown[];
      if (out) raw = (JSON.parse(out) as unknown[]).flat();
      else raw = await pagedJson(`${api}/releases`, 'page', 'per_page', 100, headers);
      return compact(raw.map(githubRelease));
    },
    async download(asset) {
      try {
        return await httpStream(asset.url);
      } catch (error) {
        if (!asset.apiUrl) throw error;
        return ghStream(asset.apiUrl.replace(/^https:\/\/api\.github\.com\//, ''));
      }
    },
    async defaultBranch() {
      return str((await repoJson()).default_branch);
    },
    async forkParent() {
      const repo = await repoJson();
      if (repo.fork !== true || !isMap(repo.parent)) return undefined;
      const path = str(repo.parent.full_name);
      if (!path || repo.parent.id === undefined) return undefined;
      return { host: 'github.com', path, id: String(repo.parent.id), defaultBranch: str(repo.parent.default_branch) };
    },
    async parentEntryId(parent, dir) {
      const branch = parent.defaultBranch ?? 'HEAD';
      for (const name of ['info.yaml', 'info.yml']) {
        const path = dir === '.' ? name : `${dir}/${name}`;
        let text = await gh(['api', '-H', 'Accept: application/vnd.github.raw', `repos/${parent.path}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`]);
        if (text === undefined) {
          try {
            text = await (await httpGet(`https://raw.githubusercontent.com/${parent.path}/${branch}/${path}`)).text();
          } catch {
            continue;
          }
        }
        const data = parseInfo(name, text, 'entry').data;
        if (isMap(data) && typeof data.id === 'string' && ID_PATTERN.test(data.id)) return data.id;
      }
      return undefined;
    },
  };
}

// ---------------------------------------------------------------------------
// The command's work
// ---------------------------------------------------------------------------

export interface SyncOptions {
  dryRun?: boolean;
  /** No network: tags, files and pins only. */
  offline?: boolean;
  /** `YYYY-MM-DD`, for `synced`. Default: today, UTC. */
  today?: string;
  /** Replace the real forge clients (tests). */
  forgeClient?: (forge: Forge & { kind: ForgeKind }) => ForgeClient;
}

export type SyncStatus = 'written' | 'unchanged' | 'failed' | 'skipped';

export interface SyncResult {
  /** The lock's path, relative to the current directory. */
  file: string;
  status: SyncStatus;
  /** Nothing was written because of `--dry-run`. */
  dryRun: boolean;
  releases: number;
  assets: number;
  files: number;
  /** Where the releases came from. */
  source: string;
  /** The failure or skip reason. */
  message?: string;
  warnings: string[];
  /** The lock (as it would be written, under `--dry-run`). */
  lock?: LockData;
  text?: string;
  /** `based_on` written (or that would be) into `info.yaml`. */
  basedOn?: string;
}

/** `--offline`, or `IFW_OFFLINE=1`. */
export const isOffline = (flag: unknown): boolean => Boolean(flag) || process.env.IFW_OFFLINE === '1';

const todayUtc = (): string => new Date().toISOString().slice(0, 10);

interface RepoState {
  client?: ForgeClient;
  recognised?: Forge & { kind: ForgeKind };
  releases?: Promise<ForgeRelease[]>;
  hashes: Map<string, Promise<string>>;
}

/** Sync every entry under `paths`. A directory means every entry under it; a file, its own entry. */
export async function syncPaths(paths: string[], options: SyncOptions = {}): Promise<SyncResult[]> {
  const results: SyncResult[] = [];
  const done = new Set<string>();
  const states = new Map<string, RepoState>();
  for (const target of paths) {
    const abs = resolve(target);
    const repo = await loadRepo(abs);
    const isDir = statSync(abs).isDirectory();
    // A walk syncs entries only. A file named outright is looked at, so a non-entry says why it was skipped.
    const entries: Entry[] = isDir
      ? repo.entries.filter((entry) => abs === repo.root || entry.dir === abs || entry.dir.startsWith(`${abs}/`))
      : repo.candidates.filter((entry) => entry.path === abs || entry.dir === dirname(abs));
    for (const entry of entries) {
      if (done.has(entry.path)) continue;
      done.add(entry.path);
      let state = states.get(repo.root);
      if (!state) states.set(repo.root, (state = { hashes: new Map() }));
      results.push(await syncEntry(repo, entry, options, state));
    }
  }
  return results;
}

async function syncEntry(repo: Repo, entry: Entry, options: SyncOptions, state: RepoState): Promise<SyncResult> {
  const lockFile = lockPath(entry.dir);
  const result: SyncResult = {
    file: relativeTo(lockFile),
    status: 'failed',
    dryRun: Boolean(options.dryRun),
    releases: 0,
    assets: 0,
    files: 0,
    source: 'tags',
    warnings: [],
  };
  try {
    const loaded = await loadEntry(repo, entry, relativeTo(entry.path));
    if (loaded.doc.problems.length) throw new Error(`${relativeTo(entry.path)} does not parse; run \`ifw check\``);
    if (!isEntryFile(loaded.doc)) {
      result.status = 'skipped';
      result.message = 'not an entry: its `schema` is not this spec\'s';
      return result;
    }
    const data = loaded.doc.data as FieldMap;
    const defaults = loaded.defaults.map(defaultsOf);
    const base = baseEntry(data, defaults);

    // Where the repo is.
    const remote = repo.isGit ? remoteUrl(entry.dir) : undefined;
    if (!remote) throw new Error(repo.isGit ? 'the repo has no `origin` remote, so `repo` cannot be written' : 'not in a git repository');
    const forge = parseForge(remote);
    const offline = Boolean(options.offline);

    if (!offline && !state.recognised && forge) {
      state.recognised = await recogniseForge(forge);
      if (state.recognised) state.client = (options.forgeClient ?? createForgeClient)(state.recognised);
    }
    const client = offline ? undefined : state.client;

    let branch: string | undefined;
    if (entry.relDir !== '.') {
      branch = gitDefaultBranch(repo.root);
      if (!branch && client?.defaultBranch) branch = await client.defaultBranch().catch(() => undefined);
      branch ??= 'main';
    }
    const repoUrl = entryRepoUrl(remote, state.recognised?.kind ?? forge?.kind, entry.relDir, branch ?? 'main');

    // Releases: the forge's, or the repo's tags when it has none (or there is no forge to ask).
    let releases: ForgeRelease[] = [];
    if (client) {
      state.releases ??= client.releases();
      releases = (await state.releases).filter((release) => !release.draft);
      result.source = releases.length ? 'forge releases' : 'tags (the repo has no forge releases)';
    } else {
      result.source = offline ? 'tags (offline)' : 'tags (no recognised forge)';
    }
    if (releases.length === 0) {
      releases = listTags(repo.root).flatMap(({ tag, date }) => (date ? [{ tag, date, assets: [] }] : []));
    }

    const selectInput: SelectInput = { entry: data, defaults, soleEntry: repo.entries.length <= 1, releases };
    await ensureHashes(selectReleases(selectInput), client, state.hashes);

    // Repo files.
    const files: Record<string, string> = {};
    for (const path of artifactFilePaths(data, defaults)) {
      const abs = resolve(entry.dir, path);
      const inside = relative(entry.dir, abs);
      if (inside.startsWith('..') || !existsSync(abs) || !statSync(abs).isFile()) continue;
      files[path] = await hashFile(abs);
    }

    const notes: string[] = [];
    const built = buildLock({ ...selectInput, synced: options.today ?? todayUtc(), repo: repoUrl, files, pins: gitPinReader(repo.root, entry.relDir, notes) });
    result.warnings.push(...built.warnings, ...notes);

    const text = serializeLock(built.lock);
    const problems = lockProblems(text);
    if (problems.length) throw new Error(`the lock would not validate: ${problems.join('; ')}`);
    result.lock = built.lock;
    result.text = text;
    result.releases = built.lock.releases?.length ?? 0;
    result.assets = (built.lock.releases ?? []).reduce((total, release) => total + Object.keys(release.assets ?? {}).length, 0);
    result.files = Object.keys(built.lock.files ?? {}).length;

    // A fork's parent, as `based_on` in `info.yaml`.
    if (!offline && client?.forkParent && state.recognised?.kind === 'github' && base.based_on === undefined) {
      try {
        const parent = await client.forkParent();
        if (parent) {
          const id = (await client.parentEntryId?.(parent, entry.relDir)) ?? computeId(parent.host, parent.id, entry.relDir);
          result.basedOn = id;
          if (!options.dryRun) await writeFile(entry.path, addBasedOn(await readFile(entry.path, 'utf8'), id));
        }
      } catch (error) {
        result.warnings.push(`could not read the fork parent, so \`based_on\` is not written (${(error as Error).message})`);
      }
    }

    let existing: unknown;
    if (existsSync(lockFile)) {
      const doc = parseInfo(lockFile, await readFile(lockFile, 'utf8'), 'lock');
      existing = doc.problems.length ? undefined : doc.data;
    }
    if (sameLock(existing, built.lock)) {
      result.status = 'unchanged';
    } else {
      result.status = 'written';
      if (!options.dryRun) await writeFile(lockFile, text);
    }
  } catch (error) {
    result.status = 'failed';
    result.message = (error as Error).message;
  }
  return result;
}
