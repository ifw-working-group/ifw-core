/**
 * The consumer's path from files to an entry (spec §2.5, §4.2, §4.3; README,
 * Consumer behaviour): parse, resolve against the `.ifw.yaml` chain and the
 * release list, then prune. The caller fetches the files and the releases and
 * passes them in; nothing here reads the disk or the network.
 */
import { defaultsBlock, type InfoDocument } from './parse.js';
import { prune, type Dropped, type Problem, type PruneOptions } from './prune.js';
import { claimReleases, defaultRelease, type Release, type ReleaseInput } from './releases.js';
import { isMap, resolveEntry, type FieldMap } from './resolve.js';
import { sameVersion } from './versions.js';

/** Keys a `.ifw.yaml` may not set as defaults (spec §4.2). */
export const FORBIDDEN_DEFAULTS = ['schema', 'id', 'name', 'versions', 'release_tags'];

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
  /** Defaults a `.ifw.yaml` may not set, left out of resolution. */
  dropped: Dropped[];
  /** The entry's releases, newest first. */
  releases: Release[];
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
  const releases = claimReleases(files.releases ?? [], { releaseTags, entries: files.entries });
  const resolution = resolveEntry(data, layers, { version: files.version, newestRelease: defaultRelease(releases) });
  const release = resolution.version !== undefined ? releases.find(({ version }) => sameVersion(version, resolution.version!)) : undefined;
  return {
    entry: resolution.entry,
    rejected: [],
    dropped,
    releases,
    ...(resolution.version !== undefined ? { version: resolution.version } : {}),
    ...(resolution.versionKey !== undefined ? { versionKey: resolution.versionKey } : {}),
    ...(release ? { release } : {}),
  };
}

export interface Ingested extends Omit<ResolvedFiles, 'entry'> {
  /** What consumers keep. Undefined when the file is rejected. */
  entry?: FieldMap;
  /** Kept, but reported: unknown keys, and values the spec only warns about. */
  warnings: Problem[];
}

/**
 * Resolve, then prune: what a consumer lists for an entry, what it drops and
 * why, or why it rejects the file. `options.release` defaults to the release
 * resolved for, so a `release_asset` that matches several of its assets drops
 * that artifact.
 */
export function ingest(files: EntryFiles, options: PruneOptions = {}): Ingested {
  const resolved = resolveFiles(files);
  if (!resolved.entry) return { ...resolved, warnings: [] };
  const release = options.release ?? resolved.release;
  const pruned = prune(resolved.entry, { ...options, ...(release ? { release } : {}) });
  const { entry: _resolved, ...rest } = resolved;
  return {
    ...rest,
    ...(pruned.entry ? { entry: pruned.entry } : {}),
    rejected: pruned.rejected,
    dropped: [...resolved.dropped, ...pruned.dropped],
    warnings: pruned.warnings,
  };
}
