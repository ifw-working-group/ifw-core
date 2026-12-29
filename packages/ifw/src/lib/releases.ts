/**
 * An entry's releases (spec §2.6, §4.3), from a release list the caller
 * already has: which releases are the entry's (`release_tags`), how the
 * author's hand-written `releases` combine with them, which asset a
 * `release_asset` pattern picks, and the default `recommended_version`.
 *
 * Pure: the caller fetches the forge's releases (or lists the repo's tags) and
 * passes them in. `ifw check` does that in `repo.ts`; a site does it with its
 * own client, tokens and caching.
 */
import { isMap, type FieldMap } from './resolve.js';
import { compareVersions, globMatch, parseVersion, sameVersion, sortReleasesNewestFirst, versionFromTag } from './versions.js';

/** A release as a forge reports it, or a tag when the repo has no forge releases. */
export interface ReleaseInput {
  tag: string;
  /** Publish date (`YYYY-MM-DD`), or the tagged commit's date for a tag. */
  date?: string;
  /** Draft releases never count (spec §2.6). */
  draft?: boolean;
  /** Flagged as a pre-release on the forge. */
  prerelease?: boolean;
  /** Uploaded assets, by name or as the forge's objects with a `name`. Absent for tags. */
  assets?: (string | { name: string })[];
}

/** One of an entry's releases. */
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

export interface ClaimOptions {
  /** The entry's resolved `release_tags`. */
  releaseTags?: string;
  /**
   * How many entries the repo has. With more than one, an entry with no
   * `release_tags` gets no releases (spec §4.3). Default 1.
   */
  entries?: number;
}

/**
 * The releases that are this entry's, newest first: drafts left out, each
 * tag's version taken from `release_tags`' `*` (or the tag minus a leading
 * `v`), and the first release of each version kept.
 */
export function claimReleases(releases: ReleaseInput[], options: ClaimOptions = {}): Release[] {
  const { releaseTags } = options;
  if (!releaseTags && (options.entries ?? 1) > 1) return [];
  const byVersion = new Map<string, Release>();
  for (const { tag, date, draft, prerelease, assets } of releases) {
    if (draft) continue;
    const version = versionFromTag(tag, releaseTags);
    if (version === undefined || byVersion.has(version)) continue;
    byVersion.set(version, {
      version,
      tag,
      ...(date !== undefined ? { date } : {}),
      ...(assets ? { assets: assets.map((asset) => (typeof asset === 'string' ? asset : asset.name)) } : {}),
      ...(prerelease ? { prerelease } : {}),
    });
  }
  return sortReleasesNewestFirst([...byVersion.values()]);
}

/** A real `YYYY-MM-DD` date, as the schema's `format: date` has it. */
function isDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/**
 * The versions an author wrote in `releases`, in the order written (newest
 * first). An unquoted number still counts (a warning asks to quote it). An item
 * with no version or an invalid date is left out, as `prune` drops it.
 */
export function authoredReleases(data: FieldMap): Release[] {
  if (!Array.isArray(data.releases)) return [];
  const out: Release[] = [];
  for (const item of data.releases) {
    if (!isMap(item)) continue;
    const version = typeof item.version === 'string' || typeof item.version === 'number' ? String(item.version) : '';
    if (!version || (item.date !== undefined && !isDate(item.date))) continue;
    if (out.some((release) => sameVersion(release.version, version))) continue;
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

/**
 * The default `recommended_version` (spec §4.3): the newest release that isn't
 * a pre-release, else the newest. Undefined with no releases, and then
 * resolution skips the `versions` step.
 */
export function defaultRelease(releases: Release[]): string | undefined {
  return (releases.find((release) => !isPrerelease(release)) ?? releases[0])?.version;
}

/** The names among `assets` that a `release_asset` pattern matches (spec §2.6). */
export function matchReleaseAssets(pattern: string, assets: string[]): string[] {
  return assets.filter((name) => globMatch(pattern, name));
}

export type AssetMatch =
  | { ok: true; asset: string }
  /** `none`: nothing to offer for that release. `several`: an error; the artifact is dropped for that release. */
  | { ok: false; reason: 'none' | 'several'; matches: string[] };

/** The one asset of a release that a `release_asset` pattern picks. */
export function matchReleaseAsset(pattern: string, release: Pick<Release, 'assets'>): AssetMatch {
  const matches = matchReleaseAssets(pattern, release.assets ?? []);
  if (matches.length === 1) return { ok: true, asset: matches[0]! };
  return { ok: false, reason: matches.length ? 'several' : 'none', matches };
}
