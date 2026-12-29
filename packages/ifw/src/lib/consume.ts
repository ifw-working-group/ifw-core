/**
 * The consumer's path from files to an entry (spec §2.5, §4.2, §4.3; docs/validation.md,
 * Consumer behaviour): parse, resolve against the `.ifw.yaml` chain and the
 * release list, then prune. The caller fetches the files and the releases and
 * passes them in; nothing here reads the disk or the network.
 */
import { defaultsBlock, type InfoDocument } from './parse.js';
import { pointerOf } from './parse.js';
import { prune, type Dropped, type OptedOut, type Problem, type PruneOptions } from './prune.js';
import { authoredReleases, claimReleases, combineReleases, defaultRelease, type Release, type ReleaseInput } from './releases.js';
import { FORBIDDEN_OVERRIDES, isMap, resolveEntry, type FieldMap } from './resolve.js';
import { sameVersion } from './versions.js';

/** Keys a `.ifw.yaml` may not set as defaults (spec §4.2). */
export const FORBIDDEN_DEFAULTS = ['schema', 'id', 'name', 'versions', 'release_tags', 'releases'];

export interface EntryFiles {
  /** The entry's `info.yaml`, parsed with `parseInfo`. */
  entry: InfoDocument;
  /** The `.ifw.yaml` files from the repo root down to the entry's directory, root first, parsed with `parseInfo`. */
  defaults?: InfoDocument[];
  /**
   * The repo's forge releases (drafts may be included; they are left out), or
   * its tags when it has no forge releases. Omitted: no derived facts.
   */
  releases?: ReleaseInput[];
  /** How many entries the repo has. With more than one, an entry needs `release_tags` to get releases. Default 1. */
  entries?: number;
  /** Resolve for this version instead of `recommended_version` or the default release. */
  version?: string;
}

export interface ResolvedFiles {
  /** The entry after defaults and the `versions` overlay. Undefined when the files are rejected. */
  entry?: FieldMap;
  /** Why the files can't be resolved: a syntax error in the entry or in a `.ifw.yaml` above it. */
  rejected: Problem[];
  /** Defaults a `.ifw.yaml` may not set, and fields the applied `versions` key may not, left out of resolution. */
  dropped: Dropped[];
  /** The entry's release list, newest first: the caller's releases, combined with the author's `releases` (spec §4.3). */
  releases: Release[];
  /** Hand-written versions that are not released yet (spec §4.3), when there are any. */
  pending?: Release[];
  /** The version resolved for (spec §2.5 step 3), if any. */
  version?: string;
  /** The `versions` key applied, if any. */
  versionKey?: string;
  /** The release of `version`, when it is one of `releases`. */
  release?: Release;
}

const syntax = (doc: InfoDocument): Problem[] =>
  doc.problems.map((problem) => ({ file: doc.file, pointer: '', reason: problem.line ? `line ${problem.line}: ${problem.message}` : problem.message }));

/** Resolve an entry from its files and its repo's releases, as every consumer does. */
export function resolveFiles(files: EntryFiles): ResolvedFiles {
  const defaults = files.defaults ?? [];
  const rejected = [...defaults.flatMap(syntax), ...syntax(files.entry)];
  if (!rejected.length && !isMap(files.entry.data)) rejected.push({ file: files.entry.file, pointer: '', reason: 'the file must contain a mapping of fields at the top level' });
  if (rejected.length) return { rejected, dropped: [], releases: [] };

  const dropped: Dropped[] = [];
  const layers = defaults.map((doc) => {
    const block = defaultsBlock(doc);
    const kept: FieldMap = {};
    for (const [key, value] of Object.entries(block)) {
      if (FORBIDDEN_DEFAULTS.includes(key)) dropped.push({ file: doc.file, pointer: `/defaults/${key}`, reason: `\`${key}\` can't be a default; each entry sets its own` });
      else kept[key] = value;
    }
    return kept;
  });
  const data = files.entry.data as FieldMap;
  const merged = resolveEntry(data, layers, { skipVersions: true }).entry;
  const releaseTags = typeof merged.release_tags === 'string' ? merged.release_tags : undefined;
  const derived = claimReleases(files.releases ?? [], { releaseTags, entries: files.entries });
  const { releases, pending } = combineReleases(derived, authoredReleases(merged));
  const resolution = resolveEntry(data, layers, { version: files.version, defaultRelease: defaultRelease(releases) });
  const versionKey = resolution.versionKey;
  const layer = versionKey !== undefined && isMap(data.versions) ? data.versions[versionKey] : undefined;
  for (const key of isMap(layer) ? Object.keys(layer) : []) {
    if (FORBIDDEN_OVERRIDES.includes(key)) dropped.push({ file: files.entry.file, pointer: pointerOf(['versions', versionKey!, key]), reason: `\`${key}\` can't vary by version; it is set once for the entry` });
  }
  const release = resolution.version !== undefined ? releases.find(({ version }) => sameVersion(version, resolution.version!)) : undefined;
  return {
    entry: resolution.entry,
    rejected: [],
    dropped,
    releases,
    ...(pending.length ? { pending } : {}),
    ...(resolution.version !== undefined ? { version: resolution.version } : {}),
    ...(resolution.versionKey !== undefined ? { versionKey: resolution.versionKey } : {}),
    ...(release ? { release } : {}),
  };
}

export interface Ingested extends Omit<ResolvedFiles, 'entry'> {
  /** What consumers keep. Undefined when the file is rejected, and when the author opted out. */
  entry?: FieldMap;
  /** The author asks not to be listed (`listing: none`): see `PruneResult`. */
  optedOut?: OptedOut;
  /** Kept, but reported: unknown keys, and values the spec only warns about. */
  warnings: Problem[];
}

/**
 * Resolve, then prune: what a consumer lists for an entry, what it drops and
 * why, why it rejects the file, or that the author opted out of listings. An
 * opted-out result carries nothing else about the project. `options.release` defaults to the release
 * resolved for, so a `release_asset` that matches several of its assets drops
 * that artifact.
 */
export function ingest(files: EntryFiles, options: PruneOptions = {}): Ingested {
  const resolved = resolveFiles(files);
  if (!resolved.entry) return { ...resolved, warnings: [] };
  const release = options.release ?? resolved.release;
  const pruned = prune(resolved.entry, { ...options, ...(release ? { release } : {}) });
  if (pruned.optedOut) return { optedOut: pruned.optedOut, rejected: [], dropped: resolved.dropped, releases: [], warnings: [] };
  const { entry: _resolved, ...rest } = resolved;
  return {
    ...rest,
    ...(pruned.entry ? { entry: pruned.entry } : {}),
    rejected: pruned.rejected,
    dropped: [...resolved.dropped, ...pruned.dropped],
    warnings: pruned.warnings,
  };
}
