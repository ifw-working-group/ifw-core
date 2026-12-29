/**
 * Resolution (spec §2.5): how an entry's values combine.
 *
 *   1. `.ifw.yaml` defaults, the repo root's first, then each deeper one;
 *   2. the entry's own `info.yaml`;
 *   3. the `versions` key matching the version being resolved;
 *   4. per artifact, its `install`, then each part's.
 *
 * Steps 1 to 3 use one overlay rule: a top-level key replaces the inherited
 * value whole, lists and maps included, and `key: null` removes it. `install`
 * and `built_with` overlay one level deeper, per key.
 */
import { isRangeKey, parseRange, sameVersion, satisfies } from './versions.js';

export type FieldMap = Record<string, unknown>;

export const isMap = (value: unknown): value is FieldMap =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Keys that overlay per key instead of whole. */
export const DEEP_KEYS = ['install', 'built_with'];

/**
 * Keys set once for the entry, whatever the version (spec §2.2): a `versions`
 * key that sets one is an error, and resolution ignores it there. So a
 * `versions` key can't undo `listing: none` (spec §4.6).
 */
export const FORBIDDEN_OVERRIDES = ['schema', 'id', 'name', 'kind', 'recommended_version', 'release_tags', 'releases', 'versions', 'listing'];

function overlayMap(base: FieldMap, layer: FieldMap): FieldMap {
  const out: FieldMap = { ...base };
  for (const [key, value] of Object.entries(layer)) {
    if (value === null) delete out[key];
    else out[key] = value;
  }
  return out;
}

/** One overlay step: `layer` over `base`. */
export function overlay(base: FieldMap, layer: FieldMap): FieldMap {
  const out: FieldMap = { ...base };
  for (const [key, value] of Object.entries(layer)) {
    if (value === null) {
      delete out[key];
    } else if (DEEP_KEYS.includes(key) && isMap(value) && isMap(out[key])) {
      out[key] = overlayMap(out[key] as FieldMap, value);
    } else if (DEEP_KEYS.includes(key) && isMap(value)) {
      out[key] = overlayMap({}, value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface VersionKeyMatch {
  key: string;
  exact: boolean;
}

/**
 * The `versions` key that applies to `version`: an exact key wins (`1.2`
 * matches `1.2.0`), otherwise the first range that matches. Overlapping ranges
 * are reported by the checks.
 */
export function matchVersionKey(versions: FieldMap | undefined, version: string): VersionKeyMatch | undefined {
  if (!versions) return undefined;
  const keys = Object.keys(versions);
  const exact = keys.find((key) => !isRangeKey(key) && sameVersion(key, version));
  if (exact !== undefined) return { key: exact, exact: true };
  for (const key of keys) {
    if (!isRangeKey(key)) continue;
    const range = parseRange(key);
    if (range && satisfies(version, range)) return { key, exact: false };
  }
  return undefined;
}

export interface Resolution {
  /** The entry as consumers see it. */
  entry: FieldMap;
  /** The version resolved for, when there was one (step 3). */
  version?: string;
  /** The `versions` key applied, if any. */
  versionKey?: string;
}

/**
 * Resolve an entry. `defaults` are the `defaults` blocks of each `.ifw.yaml`,
 * root first. `version` is the version to resolve for: a consumer's choice,
 * else `recommended_version`, else `defaultRelease` (the newest release that
 * isn't a pre-release, spec §4.3); with none, step 3 is skipped.
 */
export function resolveEntry(
  file: FieldMap,
  defaults: FieldMap[],
  options: { version?: string; defaultRelease?: string; skipVersions?: boolean } = {},
): Resolution {
  let entry: FieldMap = {};
  for (const layer of defaults) entry = overlay(entry, layer);
  const { versions, ...own } = file;
  entry = overlay(entry, own);

  const version =
    options.version ??
    (typeof entry.recommended_version === 'string' ? entry.recommended_version : undefined) ??
    options.defaultRelease;
  const result: Resolution = { entry, version };
  if (version !== undefined && isMap(versions) && !options.skipVersions) {
    const match = matchVersionKey(versions, version);
    const layer = match ? versions[match.key] : undefined;
    if (match && isMap(layer)) {
      const filtered = Object.fromEntries(Object.entries(layer).filter(([key]) => !FORBIDDEN_OVERRIDES.includes(key)));
      result.entry = overlay(entry, filtered);
      result.versionKey = match.key;
    }
  }
  return result;
}

/** Step 4: the install facts of one artifact, or one of its parts. */
export function resolveInstall(entry: FieldMap, artifact: FieldMap, part?: FieldMap): FieldMap {
  let install: FieldMap = isMap(entry.install) ? overlayMap({}, entry.install) : {};
  if (isMap(artifact.install)) install = overlayMap(install, artifact.install);
  if (part && isMap(part.install)) install = overlayMap(install, part.install);
  return install;
}
