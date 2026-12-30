/**
 * Site plugins as versioned GitHub releases of ifw-core. A plugin is added to
 * ifw-core by pull request, which is what makes a site's extension public
 * knowledge, and lives in `plugins/<name>/` there. Each plugin is its own
 * workspace package, `ifw-plugin-<name>`, which bumpy versions and releases
 * apart from the CLI:
 *
 * - Each version is one GitHub release of ifw-core, tagged
 *   `ifw-plugin-<name>@<version>` (`ifw-plugin-altstrument@1.2.0`), so it can't
 *   be mistaken for a release of the CLI (`instrument-firmware@0.2.0`).
 * - The release's assets are the plugin's files, flat: `plugin.json`, and each
 *   file it names (`schemas`, `checks`, a mock `seed.file`) as `./<asset>`.
 *   `ifw plugins pack` lays a plugin folder out this way, and writes the
 *   package's version into the manifest; bumpy's publish step uploads them.
 *
 * `ifw plugins add <name>[@version]` installs one into the plugin store
 * (plugins.ts, `pluginStore`), one folder per plugin, with an `installed.json`
 * that records the repo, the tag and each file's SHA-256. Drafts are never
 * installed, and pre-releases only when named. `IFW_PLUGIN_REPO` reads
 * releases from another repo (a fork, to try the release flow). GitHub is
 * reached through a `ReleaseClient`, so tests inject a fake.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { VERSION } from './paths.js';
import {
  INSTALLED_FILE,
  PLUGIN_NAME,
  SEMVER,
  checkManifest,
  manifestFiles,
  pluginStore,
  readInstalledFrom,
  type InstalledFrom,
  type PluginManifest,
} from './plugins.js';
import { isMap } from './resolve.js';
import { compareVersions, parseRange, satisfies } from './versions.js';

const execFileP = promisify(execFile);

/** The repo whose releases are plugins. */
export const CORE_REPO = 'ifw-working-group/ifw-core';

/** Where `ifw plugins add` looks: ifw-core, or the `owner/repo` in IFW_PLUGIN_REPO. */
export function pluginRepo(): string {
  return process.env.IFW_PLUGIN_REPO || CORE_REPO;
}

/** A plugin's package and release tags start with this, before its name. */
export const TAG_PREFIX = 'ifw-plugin-';

export const pluginTag = (name: string, version: string): string => `${TAG_PREFIX}${name}@${version}`;

export interface ReleaseAsset {
  name: string;
  /** Where to download it from. */
  url: string;
  /** `sha256:<hex>`, when the forge reports one. */
  digest?: string;
}

export interface PluginRelease {
  tag: string;
  draft: boolean;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

/** What `ifw plugins add` needs from GitHub. */
export interface ReleaseClient {
  /** Every release of `owner/repo`, drafts included (callers filter them out). */
  releases(repo: string): Promise<PluginRelease[]>;
  download(asset: ReleaseAsset): Promise<Uint8Array>;
}

/** `<name>`, with an optional `@<version>`. */
export interface PluginSpec {
  name: string;
  version?: string;
}

/** Read `<name>[@version]`. */
export function parsePluginSpec(text: string): PluginSpec | undefined {
  const at = text.indexOf('@');
  const name = at > 0 ? text.slice(0, at) : text;
  const version = at > 0 ? text.slice(at + 1).replace(/^v/, '') : undefined;
  if (!PLUGIN_NAME.test(name)) return undefined;
  if (version !== undefined && !SEMVER.test(version)) return undefined;
  return { name, ...(version ? { version } : {}) };
}

/** The plugin name and version a release tag carries, when it is a plugin tag. */
export function parsePluginTag(tag: string): { name: string; version: string } | undefined {
  if (!tag.startsWith(TAG_PREFIX)) return undefined;
  const at = tag.lastIndexOf('@');
  if (at <= TAG_PREFIX.length) return undefined;
  const name = tag.slice(TAG_PREFIX.length, at);
  const version = tag.slice(at + 1);
  return PLUGIN_NAME.test(name) && SEMVER.test(version) ? { name, version } : undefined;
}

export interface Candidate {
  name: string;
  version: string;
  release: PluginRelease;
}

const isStable = (candidate: Candidate): boolean => !candidate.release.prerelease && !candidate.version.includes('-');
const newestFirst = (a: Candidate, b: Candidate): number => compareVersions(b.version, a.version) ?? 0;

/** The plugin releases among a repo's releases: tagged `ifw-plugin-<name>@<version>`, with a `plugin.json`, not drafts. */
export function pluginReleases(releases: PluginRelease[]): Candidate[] {
  return releases.flatMap((release) => {
    const tag = parsePluginTag(release.tag);
    if (!tag || release.draft || !release.assets.some((asset) => asset.name === 'plugin.json')) return [];
    return [{ ...tag, release }];
  });
}

/** The newest release of each plugin that isn't a pre-release, by name. */
export function availablePlugins(candidates: Candidate[]): Candidate[] {
  const newest = new Map<string, Candidate>();
  for (const candidate of candidates.filter(isStable).sort(newestFirst)) {
    if (!newest.has(candidate.name)) newest.set(candidate.name, candidate);
  }
  return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The release to install: `version` when given, else the newest that isn't a pre-release. */
export function chooseRelease(candidates: Candidate[], repo: string, spec: PluginSpec): Candidate {
  const own = candidates.filter((candidate) => candidate.name === spec.name);
  if (!own.length) {
    const names = availablePlugins(candidates).map((candidate) => candidate.name);
    throw new Error(`${repo} has released no plugin called ${spec.name}. Released: ${names.join(', ') || 'none yet'}.`);
  }
  if (spec.version) {
    const exact = own.find((candidate) => compareVersions(candidate.version, spec.version!) === 0);
    if (!exact) throw new Error(`${repo} has no release ${spec.name}@${spec.version}. Released: ${own.sort(newestFirst).map((c) => c.version).join(', ')}.`);
    return exact;
  }
  const stable = own.filter(isStable).sort(newestFirst);
  if (!stable.length) throw new Error(`${spec.name} has only pre-releases. Name one: \`ifw plugins add ${spec.name}@<version>\`.`);
  return stable[0]!;
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Download an asset and check it against the SHA-256 the forge reports. `origin` names its release in errors. */
export async function downloadAsset(client: ReleaseClient, asset: ReleaseAsset, origin: string): Promise<Uint8Array> {
  const bytes = await client.download(asset);
  const expected = asset.digest?.startsWith('sha256:') ? asset.digest.slice(7) : undefined;
  if (expected && expected.toLowerCase() !== sha256(bytes)) {
    throw new Error(`${origin}: ${asset.name} does not match the SHA-256 GitHub reports for it. Nothing was installed.`);
  }
  return bytes;
}

/**
 * Write a release's files to the folder `target`, with their provenance
 * (`installed.json`), replacing what was there. It is written next to the
 * folder and then moved into place, so a failed install leaves the old version
 * as it was.
 */
export async function writeInstall(target: string, files: Map<string, Uint8Array>, origin: Omit<InstalledFrom, 'installed' | 'files'>, now = new Date()): Promise<InstalledFrom> {
  const staging = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
  const old = join(dirname(target), `.${basename(target)}.${process.pid}.old`);
  const from: InstalledFrom = {
    ...origin,
    installed: now.toISOString(),
    files: Object.fromEntries([...files].map(([name, bytes]) => [name, sha256(bytes)])),
  };
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  try {
    for (const [name, bytes] of files) await writeFile(join(staging, name), bytes);
    await writeFile(join(staging, INSTALLED_FILE), `${JSON.stringify(from, null, 2)}\n`);
    if (existsSync(target)) await rename(target, old);
    await rename(staging, target);
    await rm(old, { recursive: true, force: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return from;
}

/** A file a released manifest names must be a sibling asset: `./<name>` or `<name>`. */
function assetName(file: string): string | undefined {
  const name = file.replace(/^\.\//, '');
  return name && !name.includes('/') && !name.includes('\\') && name !== '..' && name !== '.' ? name : undefined;
}

/** Why this version of ifw can't use a plugin, or undefined when it can. */
export function incompatibility(manifest: PluginManifest, ifwVersion = VERSION): string | undefined {
  if (!manifest.ifw) return undefined;
  const range = parseRange(manifest.ifw);
  if (range && satisfies(ifwVersion, range)) return undefined;
  return `${[manifest.name, manifest.version].filter(Boolean).join(' ')} needs ifw ${manifest.ifw}, and this is ifw ${ifwVersion}.`;
}

export interface FetchedPlugin {
  manifest: PluginManifest;
  candidate: Candidate;
  /** Each file, by asset name, `plugin.json` first. */
  files: Map<string, Uint8Array>;
}

/**
 * Download a plugin release and check it is one: the manifest matches its tag,
 * this version of ifw is one it works with, and every file it names is there
 * and intact.
 */
export async function fetchPluginRelease(client: ReleaseClient, repo: string, candidate: Candidate, ifwVersion = VERSION): Promise<FetchedPlugin> {
  const { release } = candidate;
  const origin = `${repo} ${release.tag}`;
  const download = (asset: ReleaseAsset): Promise<Uint8Array> => downloadAsset(client, asset, origin);
  const byName = new Map(release.assets.map((asset) => [asset.name, asset]));
  const files = new Map<string, Uint8Array>();
  const manifestBytes = await download(byName.get('plugin.json')!);
  files.set('plugin.json', manifestBytes);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(manifestBytes));
  } catch {
    throw new Error(`${origin}: plugin.json is not JSON.`);
  }
  const manifest = checkManifest(raw, `${origin} plugin.json`);
  if (manifest.name !== candidate.name) throw new Error(`${origin}: plugin.json names the plugin ${manifest.name}, not ${candidate.name}.`);
  if (!manifest.version || compareVersions(manifest.version, candidate.version) !== 0) {
    throw new Error(`${origin}: plugin.json says version ${manifest.version ?? '(none)'}, not ${candidate.version}.`);
  }
  const incompatible = incompatibility(manifest, ifwVersion);
  if (incompatible) throw new Error(`${incompatible} Update ifw, or install an older version of the plugin: \`ifw plugins add ${manifest.name}@<version>\`.`);
  for (const file of manifestFiles(manifest)) {
    const name = assetName(file);
    if (!name || name === 'plugin.json' || name === INSTALLED_FILE) {
      throw new Error(`${origin}: plugin.json names ${file}. A released plugin's files are flat assets next to it (\`ifw plugins pack\` lays them out).`);
    }
    if (files.has(name)) continue;
    const asset = byName.get(name);
    if (!asset) throw new Error(`${origin}: plugin.json names ${file}, which the release does not have as an asset.`);
    files.set(name, await download(asset));
  }
  return { manifest, candidate, files };
}

/** What installing a fetched release would replace. */
export function installedVersion(name: string): InstalledFrom | undefined {
  const dir = join(pluginStore(), name);
  return existsSync(dir) ? readInstalledFrom(dir) : undefined;
}

/** Every plugin in the store, by name, whether or not IFW_PLUGIN_PATH overrides it. */
export function installedPlugins(): { name: string; from: InstalledFrom }[] {
  const store = pluginStore();
  if (!existsSync(store)) return [];
  return readdirSync(store)
    .filter((name) => PLUGIN_NAME.test(name))
    .sort()
    .flatMap((name) => {
      const from = readInstalledFrom(join(store, name));
      return from ? [{ name, from }] : [];
    });
}

/** Write a fetched release into the store, replacing what was there. */
export function installFetched(repo: string, fetched: FetchedPlugin, now = new Date()): Promise<InstalledFrom> {
  const { release, version } = fetched.candidate;
  return writeInstall(join(pluginStore(), fetched.manifest.name), fetched.files, { repo, tag: release.tag, version }, now);
}

/** Remove an installed plugin. False when none of that name is installed. */
export async function uninstall(name: string): Promise<boolean> {
  if (!PLUGIN_NAME.test(name)) return false;
  const dir = join(pluginStore(), name);
  if (!existsSync(join(dir, INSTALLED_FILE))) return false;
  await rm(dir, { recursive: true, force: true });
  return true;
}

export interface PackResult {
  manifest: PluginManifest;
  tag: string;
  /** Asset names written to the output folder, `plugin.json` first. */
  assets: string[];
}

/**
 * The version to release: the plugin's package.json (`ifw-plugin-<name>`, which
 * bumpy versions) when there is one, else the manifest's own `version`.
 */
async function releaseVersion(source: string, manifest: PluginManifest, manifestPath: string): Promise<string> {
  const packagePath = join(source, 'package.json');
  if (!existsSync(packagePath)) {
    if (manifest.version) return manifest.version;
    throw new Error(`${manifestPath} has no \`version\`, and there is no package.json next to it to take one from.`);
  }
  const pkg = JSON.parse(await readFile(packagePath, 'utf8')) as { name?: unknown; version?: unknown };
  const expected = `${TAG_PREFIX}${manifest.name}`;
  if (pkg.name !== expected) throw new Error(`${packagePath} is named ${String(pkg.name)}; a plugin's package is named ${expected}.`);
  if (typeof pkg.version !== 'string' || !SEMVER.test(pkg.version)) throw new Error(`${packagePath} has no semver \`version\`.`);
  if (manifest.version) {
    throw new Error(`${manifestPath} has its own \`version\`. Leave it out: the version is package.json's, which bumpy bumps, and pack writes it into the release.`);
  }
  return pkg.version;
}

/**
 * Lay a plugin folder out as a release: `plugin.json` and every file it names,
 * flat in `out`, with the manifest's paths rewritten to `./<file>` and its
 * version filled in. The folder may keep its files in subfolders; two that
 * would land on the same name are refused.
 */
export async function packPlugin(dir: string, out: string): Promise<PackResult> {
  const source = resolve(dir);
  const manifestPath = join(source, 'plugin.json');
  const manifest = checkManifest(JSON.parse(await readFile(manifestPath, 'utf8')), manifestPath);
  const version = await releaseVersion(source, manifest, manifestPath);
  const renamed = new Map<string, string>();
  const used = new Map<string, string>();
  for (const file of manifestFiles(manifest)) {
    const path = resolve(source, file);
    const inside = relative(source, path);
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error(`${manifestPath} names ${file}, which is outside the plugin folder.`);
    if (!existsSync(path)) throw new Error(`${manifestPath} names ${file}, which does not exist.`);
    const name = basename(path);
    if (['plugin.json', 'package.json', INSTALLED_FILE].includes(name)) throw new Error(`${manifestPath} names ${file}; ${name} is reserved.`);
    const other = used.get(name);
    if (other && other !== path) throw new Error(`${manifestPath} names two files called ${name}. Release assets are flat, so rename one.`);
    used.set(name, path);
    renamed.set(file, `./${name}`);
  }
  const flat: PluginManifest = {
    ...manifest,
    version,
    ...(manifest.schemas ? { schemas: Object.fromEntries(Object.entries(manifest.schemas).map(([url, file]) => [url, renamed.get(file)!])) } : {}),
    ...(manifest.checks ? { checks: renamed.get(manifest.checks)! } : {}),
    ...(manifest.seed?.type === 'mock' && typeof manifest.seed.file === 'string' ? { seed: { ...manifest.seed, file: renamed.get(manifest.seed.file)! } } : {}),
  };
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(out, 'plugin.json'), `${JSON.stringify(flat, null, 2)}\n`);
  for (const [name, path] of used) await copyFile(path, join(out, name));
  return { manifest: flat, tag: pluginTag(manifest.name, version), assets: ['plugin.json', ...used.keys()] };
}

async function ghOutput(args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await execFileP('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
    return stdout;
  } catch {
    return undefined;
  }
}

/** A GitHub token: `GITHUB_TOKEN`, `GH_TOKEN`, else the one `gh` is signed in with. Unauthenticated works for public repos. */
async function githubToken(): Promise<string | undefined> {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || (await ghOutput(['auth', 'token']))?.trim() || undefined;
}

function githubAsset(raw: unknown, token: string | undefined): ReleaseAsset | undefined {
  if (!isMap(raw) || typeof raw.name !== 'string') return undefined;
  // With a token, the API URL (which works for private repos); without, the public download URL.
  const url = token && typeof raw.url === 'string' ? raw.url : typeof raw.browser_download_url === 'string' ? raw.browser_download_url : undefined;
  if (!url) return undefined;
  return { name: raw.name, url, ...(typeof raw.digest === 'string' ? { digest: raw.digest } : {}) };
}

/** Exported for tests: one release from the GitHub API. */
export function githubPluginRelease(raw: unknown, token?: string): PluginRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const assets = (Array.isArray(raw.assets) ? raw.assets : []).map((asset) => githubAsset(asset, token)).filter((asset): asset is ReleaseAsset => !!asset);
  return { tag: raw.tag_name, draft: raw.draft === true, prerelease: raw.prerelease === true, assets };
}

/** The real client, for github.com. */
export function createGithubReleaseClient(): ReleaseClient {
  let token: Promise<string | undefined> | undefined;
  const auth = async (): Promise<Record<string, string>> => {
    const value = await (token ??= githubToken());
    return value ? { authorization: `Bearer ${value}` } : {};
  };
  const get = async (url: string, accept: string): Promise<Response> => {
    const response = await fetch(url, {
      headers: { accept, 'user-agent': `ifw/${VERSION}`, 'x-github-api-version': '2022-11-28', ...(await auth()) },
      signal: AbortSignal.timeout(30_000),
      redirect: 'follow',
    });
    if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
    return response;
  };
  return {
    async releases(repo) {
      const value = await (token ??= githubToken());
      const out: PluginRelease[] = [];
      for (let page = 1; page <= 10; page++) {
        const body = (await (await get(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, 'application/vnd.github+json')).json()) as unknown;
        if (!Array.isArray(body) || !body.length) break;
        out.push(...body.map((raw) => githubPluginRelease(raw, value)).filter((release): release is PluginRelease => !!release));
        if (body.length < 100) break;
      }
      return out;
    },
    async download(asset) {
      // Node's fetch drops the authorization header when GitHub redirects to its storage host.
      return new Uint8Array(await (await get(asset.url, 'application/octet-stream')).arrayBuffer());
    },
  };
}
