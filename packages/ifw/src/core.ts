/**
 * `instrument-firmware/core`: the rules every consumer of `info.yaml` applies
 * the same way, as functions (docs/validation.md), so a
 * file never shows on one site and not another, and `ifw check --resolved`
 * shows authors what consumers see.
 *
 * Nothing here fetches, caches or stores: the caller reads the files and the
 * forge's releases however it likes and passes them in. The only files read
 * are this package's own: the spec's JSON Schemas, the `features` vocabulary
 * and the shared hardware lists.
 *
 *   const entry = parseInfo('info.yaml', text);
 *   const defaults = [parseInfo('.ifw.yaml', rootDefaultsText)];
 *   const result = ingest({ entry, defaults, releases }); // { entry?, optedOut?, rejected, dropped, warnings, version, ... }
 *
 * The conformance fixtures in the spec repo's `conformance/` folder pin what
 * these return, for consumers written in other languages.
 */

// Parsing (spec §2.5: YAML 1.2, no merge keys, capped aliases).
export {
  DEFAULTS_FILENAMES,
  ENTRY_FILENAMES,
  MAX_ALIAS_COUNT,
  defaultsBlock,
  kindFromName,
  parseInfo,
  pointerOf,
  pointerSegments,
  type FileKind,
  type InfoDocument,
  type Position,
  type SyntaxProblem,
} from './lib/parse.js';

// Resolution (spec §2.5): defaults, the file, the `versions` overlay, install per artifact and part.
export { DEEP_KEYS, FORBIDDEN_OVERRIDES, isMap, matchVersionKey, overlay, resolveEntry, resolveInstall, type FieldMap, type Resolution, type VersionKeyMatch } from './lib/resolve.js';

// Versions, ranges and patterns (spec §2.6).
export {
  compareVersions,
  globMatch,
  globToRegExp,
  isRangeKey,
  parseRange,
  parseVersion,
  rangesOverlap,
  sameVersion,
  satisfies,
  sortNewestFirst,
  sortReleasesNewestFirst,
  versionFromTag,
  type Comparator,
  type Parsed,
} from './lib/versions.js';

// Releases (spec §2.6, §4.3), from a release list the caller fetched.
export {
  authoredReleases,
  claimReleases,
  combineReleases,
  defaultRelease,
  isPrerelease,
  matchReleaseAsset,
  matchReleaseAssets,
  type AssetMatch,
  type ClaimOptions,
  type Release,
  type ReleaseInput,
} from './lib/releases.js';

// Identity (spec §4.4): the fallback id for a file with none.
export { computeId, ID_PATTERN, idKey, idPattern, KNOWN_FORGES, normalizeDir, parseForge, type Forge, type ForgeKind } from './lib/id.js';

// Tolerant ingestion (docs/validation.md, Consumer behaviour on errors).
export { comparePointers, ITEM_LISTS, prune, REQUIRED_FIELDS, unitOf, type Dropped, type OptedOut, type Problem, type PruneOptions, type PruneResult } from './lib/prune.js';
export { FORBIDDEN_DEFAULTS, ingest, resolveFiles, type EntryFiles, type Ingested, type ResolvedFiles } from './lib/consume.js';

// Licences, and the hardware lists `prune` resolves references against.
export { spdxProblem } from './lib/spdx.js';
export { loadRegistry, registry, resolveHardware, type HardwareRecord, type Registry } from './lib/hardware.js';

// The `features` vocabulary: a release of it newer than the bundled one, for `prune`.
export { loadVocabulary, type FeatureTerm, type Vocabulary } from './lib/vocabulary.js';
