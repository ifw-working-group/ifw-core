/**
 * An entry's releases (spec §2.6, §4.3), from a release list the caller
 * already has: which releases are the entry's (`release_tags`), which asset a
 * `release_asset` pattern picks, and the default `recommended_version`.
 *
 * Pure: the caller fetches the forge's releases (or lists the repo's tags) and
 * passes them in. `ifw check` does that in `repo.ts`; a site does it with its
 * own client, tokens and caching.
 */
import { globMatch, sortReleasesNewestFirst, versionFromTag } from './versions.js';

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
  tag: string;
  date?: string;
  /** Names of the assets uploaded to it: forge releases only. */
  assets?: string[];
  /** Flagged as a pre-release on the forge. */
  prerelease?: boolean;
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

/**
 * The default `recommended_version` (spec §4.3): the newest release. Undefined
 * with no releases, and then resolution skips the `versions` step.
 */
export function defaultRelease(releases: Release[]): string | undefined {
  return releases[0]?.version;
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
