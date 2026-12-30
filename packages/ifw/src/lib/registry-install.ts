/**
 * The shared hardware lists as versioned GitHub releases of ifw-core, so new
 * and corrected records reach authors without a release of `ifw`. They are
 * released the way site plugins are (plugin-install.ts): `registry/` is a
 * private workspace package, `ifw-registry`, which bumpy versions, and each
 * version is one GitHub release tagged `ifw-registry@<version>`, whose asset is
 * `registry.json` (`pnpm registry:pack`): the version, and every record.
 *
 * `ifw hardware update` installs the newest release; registry-store.ts says
 * where, and when it is used.
 */
import { TYPE_DIRS } from './hardware.js';
import { REGISTRY_ASSET, VERSION } from './paths.js';
import { downloadAsset, writeInstall, type PluginRelease, type ReleaseClient } from './plugin-install.js';
import { SEMVER } from './plugins.js';
import { registryStore, worksWith } from './registry-store.js';
import { isMap, type FieldMap } from './resolve.js';
import { HARDWARE_TYPES } from './schema.js';
import { compareVersions, parseRange } from './versions.js';

/** The lists' package; a release's tag is this, `@` and the version. */
export const REGISTRY_PACKAGE = 'ifw-registry';

/** A release's `registry.json`: next to these, one array of records per `TYPE_DIRS` name. */
export interface RegistryFile extends FieldMap {
  name: typeof REGISTRY_PACKAGE;
  version: string;
  /** The range of `ifw` versions that can read these records, when a change to them needs a newer one. */
  ifw?: string;
}

export function checkRegistryFile(value: unknown, origin: string): RegistryFile {
  if (!isMap(value)) throw new Error(`${origin} is not a JSON object.`);
  const problems: string[] = [];
  if (value.name !== REGISTRY_PACKAGE) problems.push(`\`name\` must be \`${REGISTRY_PACKAGE}\``);
  if (typeof value.version !== 'string' || !SEMVER.test(value.version)) problems.push('`version` must be a semver version');
  if (value.ifw !== undefined && (typeof value.ifw !== 'string' || !parseRange(value.ifw))) problems.push('`ifw` must be a version range, such as `>=0.3.0`');
  for (const type of HARDWARE_TYPES) {
    const records = value[TYPE_DIRS[type]];
    if (!Array.isArray(records) || !records.length || !records.every(isMap)) problems.push(`\`${TYPE_DIRS[type]}\` must be a list of records`);
  }
  if (problems.length) throw new Error(`${origin} is not a release of the hardware lists: ${problems.join('; ')}.`);
  return value as RegistryFile;
}

export interface RegistryCandidate {
  version: string;
  release: PluginRelease;
}

/** The newest release of the lists among a repo's releases: not a draft, not a pre-release. */
export function newestRegistry(releases: PluginRelease[]): RegistryCandidate | undefined {
  const prefix = `${REGISTRY_PACKAGE}@`;
  return releases
    .filter((release) => release.tag.startsWith(prefix) && !release.draft && !release.prerelease && release.assets.some((asset) => asset.name === REGISTRY_ASSET))
    .map((release) => ({ version: release.tag.slice(prefix.length), release }))
    .filter(({ version }) => SEMVER.test(version) && !version.includes('-'))
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0)[0];
}

/** Download a release of the lists, check it is one this `ifw` can read, and install it. */
export async function installRegistry(client: ReleaseClient, repo: string, { version, release }: RegistryCandidate, ifwVersion = VERSION): Promise<RegistryFile> {
  const origin = `${repo} ${release.tag}`;
  const bytes = await downloadAsset(client, release.assets.find((asset) => asset.name === REGISTRY_ASSET)!, origin);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error(`${origin}: ${REGISTRY_ASSET} is not JSON.`);
  }
  const file = checkRegistryFile(raw, `${origin} ${REGISTRY_ASSET}`);
  if (file.version !== version) throw new Error(`${origin}: ${REGISTRY_ASSET} says version ${file.version}, not ${version}.`);
  if (!worksWith(file.ifw, ifwVersion)) throw new Error(`Hardware lists ${version} need ifw ${file.ifw}, and this is ifw ${ifwVersion}. Update ifw, which also brings newer lists.`);
  await writeInstall(registryStore(), new Map([[REGISTRY_ASSET, bytes]]), { repo, tag: release.tag, version, ...(file.ifw ? { ifw: file.ifw } : {}) });
  return file;
}
