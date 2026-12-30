/**
 * Which copy of the hardware lists the CLI reads. The package carries the
 * lists as they were when it was released, so `ifw` works offline and without
 * an install. `ifw hardware update` (registry-install.ts) installs a newer
 * release into `registry/` in ifw's own folder. The CLI uses whichever of the
 * two is newer, so updating `ifw` never leaves it on older lists. A checkout
 * always uses its own `registry/`.
 *
 * `cli.ts` loads this for every command, so it stays free of the YAML parser
 * and Ajv.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKED, REGISTRY_ASSET, REGISTRY_DIR, VERSION } from './paths.js';
import { ifwHome, readInstalledFrom, type InstalledFrom } from './plugins.js';
import { compareVersions, parseRange, satisfies } from './versions.js';

/** Where `ifw hardware update` installs the lists. */
export const registryStore = (): string => join(ifwHome(), 'registry');

/** Whether an `ifw` range, if there is one, takes this version. */
export function worksWith(range: string | undefined, ifwVersion = VERSION): boolean {
  if (!range) return true;
  const parsed = parseRange(range);
  return !!parsed && satisfies(ifwVersion, parsed);
}

/** The installed lists, when there are any. */
export function installedRegistry(): InstalledFrom | undefined {
  return existsSync(join(registryStore(), REGISTRY_ASSET)) ? readInstalledFrom(registryStore()) : undefined;
}

/** The version of a copy of `registry/`, from its package.json. */
export function registryVersion(dir: string): string | undefined {
  try {
    const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: unknown };
    return typeof version === 'string' ? version : undefined;
  } catch {
    return undefined;
  }
}

/** The installed lists when they are newer than the ones in `bundledDir` and this `ifw` can read them, else `bundledDir`. */
export function chooseRegistryDir(bundledDir: string, ifwVersion = VERSION): string {
  const installed = installedRegistry();
  if (!installed || !worksWith(installed.ifw, ifwVersion)) return bundledDir;
  const newer = (compareVersions(installed.version, registryVersion(bundledDir) ?? '0.0.0') ?? 0) > 0;
  return newer ? registryStore() : bundledDir;
}

/** Whether installed lists can stand in for REGISTRY_DIR: not for a checkout's, or the ones `IFW_REGISTRY` names. */
export const usesInstalled = (): boolean => PACKED && process.env.IFW_REGISTRY === undefined;

/** The directory the CLI reads the lists from. */
export const activeRegistryDir = (): string => (usesInstalled() ? chooseRegistryDir(REGISTRY_DIR) : REGISTRY_DIR);
