/**
 * The shared hardware lists as versioned GitHub releases of ifw-core, so new
 * and corrected records reach authors without a release of `ifw`. They are
 * released the way site plugins are (plugin-install.ts): `registry/` is a
 * private workspace package, `ifw-registry`, which bumpy versions, and each
 * version is one GitHub release tagged `ifw-registry@<version>`. Its assets
 * (`pnpm registry:pack`) are `registry.json`, the version and every record, and
 * `manifest.json`, the version and `ifw` range alone.
 *
 * `ifw hardware update` installs the newest release; registry-store.ts says
 * where, and when it is used.
 */
import { TYPE_DIRS } from './hardware.js';
import { REGISTRY_ASSET, REGISTRY_MANIFEST, VERSION } from './paths.js';
import { downloadAsset, writeInstall, type PluginRelease, type ReleaseClient } from './plugin-install.js';
import { SEMVER } from './plugins.js';
import { registryStore } from './registry-store.js';
import { isMap, type FieldMap } from './resolve.js';
import { HARDWARE_TYPES } from './schema.js';
import { compareVersions, parseRange, worksWith } from './versions.js';

/** The lists' package; a release's tag is this, `@` and the version. */
export const REGISTRY_PACKAGE = 'ifw-registry';

/** A release's `manifest.json`. */
export interface RegistryManifest extends FieldMap {
  name: typeof REGISTRY_PACKAGE;
  version: string;
  /** The range of `ifw` versions that can read these records, when a change to them needs a newer one. */
  ifw?: string;
}

/** A release's `registry.json`: the manifest's fields, and one array of records per `TYPE_DIRS` name. */
export type RegistryFile = RegistryManifest;

export function checkRegistryManifest(value: unknown, origin: string, lists: string[] = []): RegistryManifest {
  if (!isMap(value)) throw new Error(`${origin} is not a JSON object.`);
  const problems: string[] = [];
  if (value.name !== REGISTRY_PACKAGE) problems.push(`\`name\` must be \`${REGISTRY_PACKAGE}\``);
  if (typeof value.version !== 'string' || !SEMVER.test(value.version)) problems.push('`version` must be a semver version');
  if (value.ifw !== undefined && (typeof value.ifw !== 'string' || !parseRange(value.ifw))) problems.push('`ifw` must be a version range, such as `>=0.3.0`');
  for (const list of lists) {
    const records = value[list];
    if (!Array.isArray(records) || !records.length || !records.every(isMap)) problems.push(`\`${list}\` must be a list of records`);
  }
  if (problems.length) throw new Error(`${origin} is not a release of the hardware lists: ${problems.join('; ')}.`);
  return value as RegistryManifest;
}

export const checkRegistryFile = (value: unknown, origin: string): RegistryFile =>
  checkRegistryManifest(value, origin, HARDWARE_TYPES.map((type) => TYPE_DIRS[type]));

export interface RegistryCandidate {
  version: string;
  release: PluginRelease;
}

/** The releases of the lists among a repo's releases, newest first: no drafts, no pre-releases. */
export function registryReleases(releases: PluginRelease[]): RegistryCandidate[] {
  const prefix = `${REGISTRY_PACKAGE}@`;
  return releases
    .filter(({ tag, draft, prerelease, assets }) => {
      const has = (name: string) => assets.some((asset) => asset.name === name);
      return tag.startsWith(prefix) && !draft && !prerelease && has(REGISTRY_ASSET) && has(REGISTRY_MANIFEST);
    })
    .map((release) => ({ version: release.tag.slice(prefix.length), release }))
    .filter(({ version }) => SEMVER.test(version) && !version.includes('-'))
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0);
}

/** Download one of a release's JSON files, and check that it is for that release. */
async function fetchJson(
  client: ReleaseClient,
  repo: string,
  { version, release }: RegistryCandidate,
  name: string,
  check: (value: unknown, origin: string) => RegistryManifest,
): Promise<{ bytes: Uint8Array; value: RegistryManifest }> {
  const origin = `${repo} ${release.tag}`;
  const bytes = await downloadAsset(client, release.assets.find((asset) => asset.name === name)!, origin);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`${origin}: ${name} is not JSON.`);
  }
  const value = check(raw, `${origin} ${name}`);
  if (value.version !== version) throw new Error(`${origin}: ${name} says version ${value.version}, not ${version}.`);
  return { bytes, value };
}

export interface Compatible {
  /** The newest release this `ifw` can read, when there is one. */
  candidate?: RegistryCandidate;
  /** The newest release, when this `ifw` can't read it. */
  tooNew?: RegistryManifest;
}

/** The newest of `candidates` (newest first) whose `ifw` range takes this version. Reads only their manifests. */
export async function newestCompatible(client: ReleaseClient, repo: string, candidates: RegistryCandidate[], ifwVersion = VERSION): Promise<Compatible> {
  let tooNew: RegistryManifest | undefined;
  for (const candidate of candidates) {
    const { value } = await fetchJson(client, repo, candidate, REGISTRY_MANIFEST, checkRegistryManifest);
    if (worksWith(value.ifw, ifwVersion)) return { candidate, tooNew };
    tooNew ??= value;
  }
  return { tooNew };
}

/** Download a release of the lists, check it is one this `ifw` can read, and install it. */
export async function installRegistry(client: ReleaseClient, repo: string, candidate: RegistryCandidate, ifwVersion = VERSION): Promise<RegistryFile> {
  const { version, release } = candidate;
  const { bytes, value: file } = await fetchJson(client, repo, candidate, REGISTRY_ASSET, checkRegistryFile);
  if (!worksWith(file.ifw, ifwVersion)) throw new Error(`Hardware lists ${version} need ifw ${file.ifw}, and this is ifw ${ifwVersion}.`);
  await writeInstall(registryStore(), new Map([[REGISTRY_ASSET, bytes]]), { repo, tag: release.tag, version, ...(file.ifw ? { ifw: file.ifw } : {}) });
  return file;
}
