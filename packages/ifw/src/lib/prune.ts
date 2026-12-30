/**
 * Tolerant ingestion (docs/validation.md, Consumer behaviour on errors): what a consumer
 * keeps of a resolved entry, so a file shows the same on every site.
 *
 * - **Opted out:** with `listing: none` (spec §4.6) nothing else is looked at.
 *   The result is `optedOut`, never an entry or a rejection, so a consumer
 *   can't take the request for a broken file and list the project anyway.
 * - **Reject the file** when a required field is missing or invalid after
 *   defaults (spec §2.5), including the rules that need a field: `hosts` for
 *   firmware, `hosts` or `works_with` for a tool, `homepage` or a purchase
 *   artifact when the source isn't open. A firmware file whose hosts are all
 *   invalid counts as missing `hosts`.
 * - **Drop and report** any other invalid value at the smallest unit holding
 *   it: one artifact (a bad part drops its whole artifact), one host, one
 *   `works_with` item, one media item, one `releases` item, or one field. A field is a top-level
 *   key, or one key of `install` or `built_with`, which overlay per key.
 * - **Always drop** an artifact with a missing or malformed `sha256` where one
 *   is required (the schema's rule for a `url` download).
 * - **Keep and ignore** unknown keys, with a warning.
 *
 * What counts as invalid is the spec's JSON Schema (`$defs/resolved`), the
 * SPDX licence rule, the `features` vocabulary and the shared hardware lists,
 * in the words `ifw check` uses. Rules that need the repo or the forge are
 * hooks the caller fills in: `files` (does a repo path exist) and `release`
 * (the release resolved for, whose assets `release_asset` must match once).
 *
 * Pure apart from reading the package's own schemas, vocabulary and hardware
 * lists. It never fetches.
 */
import { ID_PATTERN } from './id.js';
import { checkHardwareRef, hardwareSites, registry, registrySeeded, type Registry } from './hardware.js';
import { pointerOf, pointerSegments } from './parse.js';
import { matchReleaseAssets, type Release } from './releases.js';
import { isMap, type FieldMap } from './resolve.js';
import { schemaFindings } from './schema-errors.js';
import { movedSchemaUrl, specValidator } from './schema.js';
import { spdxProblem } from './spdx.js';
import { matchFeature, vocabulary, type Vocabulary } from './vocabulary.js';

/** Something reported about a value: where, and why. */
export interface Problem {
  /** JSON pointer into the resolved entry given to `prune` (or into `file`, when set). */
  pointer: string;
  /** Why, in the words `ifw check` uses. */
  reason: string;
  /** Set when the pointer is into another file (a `.ifw.yaml`), not the resolved entry. */
  file?: string;
}

/** A unit that was dropped. */
export interface Dropped extends Problem {
  /** The invalid value inside the unit, when it is deeper than the unit itself (`/artifacts/2/sha256`). */
  at?: string;
}

export interface PruneOptions {
  /** The hardware lists to resolve references against. Default: the bundled lists. `false`: don't check references. */
  hardware?: Registry | false;
  /** The governed vocabulary to check `features` against. Default, and `true`: the bundled one. `false`: don't check them. */
  vocabulary?: Vocabulary | boolean;
  /** Whether a repo path exists, relative to the entry's directory. Omitted: paths are not checked. */
  files?: (path: string) => boolean;
  /** The release the entry was resolved for, with its asset names, or `authored` for a hand-written one. Omitted: `release_asset` matches are not checked. */
  release?: Partial<Release>;
}

/** The author asks every consumer not to list the project (spec §4.6). */
export interface OptedOut {
  /** The entry's `id`, when it has a valid one: with the repo URL, all a consumer may keep, so it doesn't list the project again. */
  id?: string;
}

export interface PruneResult {
  /** What consumers keep. Undefined when the file is rejected, and when the author opted out. */
  entry?: FieldMap;
  /**
   * Set when the entry says `listing: none`: don't list the project, from the
   * file or from anything else known about it, and take down a listing it has.
   */
  optedOut?: OptedOut;
  /** Why the file is rejected. Empty when it is kept. */
  rejected: Problem[];
  /** Units dropped, each at its pointer in the entry given. */
  dropped: Dropped[];
  /** Kept, but reported: unknown keys, and values the spec only warns about. */
  warnings: Problem[];
}

/** Fields whose items are dropped one at a time. */
export const ITEM_LISTS = ['artifacts', 'hosts', 'works_with', 'media', 'releases'] as const;

/** Fields that overlay per key, so each of their keys is a field of its own. */
const DEEP = ['install', 'built_with'];

/** Fields a file can't do without (spec §2.1): an invalid one rejects the file. */
export const REQUIRED_FIELDS = ['schema', 'name', 'kind', 'summary', 'authors', 'license'];

interface Finding {
  pointer: string;
  reason: string;
  severity: 'error' | 'warning';
}

/** The unit holding the value at `pointer`: `''` for the entry itself. */
export function unitOf(pointer: string): string {
  const [field, next] = pointerSegments(pointer);
  if (field === undefined) return '';
  if ((ITEM_LISTS as readonly string[]).includes(field) && next !== undefined && /^\d+$/.test(next)) return pointerOf([field, next]);
  if (DEEP.includes(field) && next !== undefined) return pointerOf([field, next]);
  return pointerOf([field]);
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Rules beyond the JSON Schema that need no repo: SPDX, the vocabulary, the hardware lists, and the caller's hooks. */
function ruleFindings(entry: FieldMap, options: PruneOptions): Finding[] {
  const out: Finding[] = [];
  const error = (pointer: string, reason: string) => out.push({ pointer, reason, severity: 'error' });

  if (typeof entry.license === 'string') {
    const problem = spdxProblem(entry.license);
    if (problem) error('/license', `\`${entry.license}\` ${problem}`);
  }
  const builtWith = isMap(entry.built_with) ? entry.built_with : {};
  list(builtWith.dependencies).forEach((dependency, i) => {
    if (isMap(dependency) && typeof dependency.license === 'string') {
      const problem = spdxProblem(dependency.license);
      if (problem) error(`/built_with/dependencies/${i}/license`, `\`${dependency.license}\` ${problem}`);
    }
  });

  const given = options.vocabulary ?? true;
  const terms = given === false ? [] : (given === true ? vocabulary() : given).terms;
  if (terms.length) {
    list(entry.features).forEach((feature, i) => {
      if (typeof feature === 'string' && !matchFeature(feature, terms)) error(`/features/${i}`, `\`${feature}\` is not in the \`features\` vocabulary`);
    });
  }

  const reg = options.hardware === false ? undefined : (options.hardware ?? registry());
  if (reg && registrySeeded(reg)) {
    for (const site of hardwareSites(entry)) {
      const finding = checkHardwareRef(site.ref, site.types, reg);
      if (!finding || finding.severity === 'info') continue;
      const reason = site.key !== undefined ? `key \`${site.key}\`: ${finding.message}` : finding.message;
      out.push({ pointer: site.key !== undefined ? `${site.pointer}/${site.key.replace(/~/g, '~0').replace(/\//g, '~1')}` : site.pointer, reason, severity: finding.severity });
    }
  }

  if (options.files) {
    const exists = options.files;
    list(entry.artifacts).forEach((artifact, i) => {
      if (!isMap(artifact)) return;
      if (typeof artifact.file === 'string' && !exists(artifact.file)) error(`/artifacts/${i}/file`, `no file at \`${artifact.file}\``);
      list(artifact.parts).forEach((part, j) => {
        if (isMap(part) && typeof part.file === 'string' && !exists(part.file)) error(`/artifacts/${i}/parts/${j}/file`, `no file at \`${part.file}\``);
      });
    });
    list(entry.media).forEach((item, i) => {
      if (isMap(item) && typeof item.file === 'string' && !exists(item.file)) error(`/media/${i}/file`, `no file at \`${item.file}\``);
    });
    list(builtWith.environment).forEach((path, i) => {
      if (typeof path === 'string' && !exists(path)) error(`/built_with/environment/${i}`, `no file or directory at \`${path}\``);
    });
  }

  const release = options.release;
  const eachAsset = (report: (pointer: string, pattern: string) => void) =>
    list(entry.artifacts).forEach((artifact, i) => {
      if (!isMap(artifact)) return;
      if (typeof artifact.release_asset === 'string') report(`/artifacts/${i}/release_asset`, artifact.release_asset);
      list(artifact.parts).forEach((part, j) => {
        if (isMap(part) && typeof part.release_asset === 'string') report(`/artifacts/${i}/parts/${j}/release_asset`, part.release_asset);
      });
    });
  if (release?.authored) {
    eachAsset((pointer) => error(pointer, `has no release to match: \`${release.version}\` is hand-written in \`releases\`, not on the forge`));
  } else if (release?.assets) {
    const assets = release.assets;
    eachAsset((pointer, pattern) => {
      const hits = matchReleaseAssets(pattern, assets);
      if (hits.length > 1) error(pointer, `matches ${hits.length} assets in ${release.tag ?? release.version} (${hits.join(', ')})`);
    });
  }
  return out;
}

const UNKNOWN_KEY = ['unevaluatedProperties', 'additionalProperties'];
const SHAPE = ['type', 'anyOf', 'oneOf'];
const escapeKey = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');
const isUnder = (pointer: string, parent: string): boolean => pointer.startsWith(`${parent}/`);

/**
 * The JSON Schema's findings. Unknown keys are kept and ignored, so they must
 * not fail the value around them either: the schema is strict about them
 * (`additionalProperties: false`), which would make a host with an unknown key
 * fail its `anyOf` as a whole. They are reported, taken out of a copy, and the
 * copy is checked again until no unknown key is left.
 */
function schemaRuleFindings(entry: FieldMap): Finding[] {
  const validate = specValidator('info', '#/$defs/resolved');
  const copy = structuredClone(entry);
  const unknown: Finding[] = [];
  for (let round = 0; round < 16; round++) {
    if (validate(copy)) return unknown;
    const findings = schemaFindings(validate.errors ?? [])
      // A repeated artifact, host, `works_with` item or media item drops the repeat (`duplicateItems`), not the list.
      .filter(({ keyword, pointer }) => !(keyword === 'uniqueItems' && (ITEM_LISTS as readonly string[]).includes(pointerSegments(pointer)[0] ?? '') && pointerSegments(pointer).length === 1));
    const keys = findings.filter(({ keyword, key }) => UNKNOWN_KEY.includes(keyword) && key !== undefined);
    if (keys.length) {
      for (const { pointer, key, message } of keys) {
        unknown.push({ pointer: `${pointer}/${escapeKey(key!)}`, reason: message, severity: 'warning' });
        remove(copy, `${pointer}/${escapeKey(key!)}`);
      }
      continue;
    }
    const errors = findings.filter(({ severity }) => severity === 'error');
    return [
      ...unknown,
      ...findings
        // A value of the wrong shape is noise when something inside it is what failed: drop that instead.
        .filter(({ keyword, pointer }) => !(SHAPE.includes(keyword) && errors.some((other) => isUnder(other.pointer, pointer))))
        .map(({ pointer, message, severity }): Finding => ({ pointer, reason: message, severity: severity === 'error' ? 'error' : 'warning' })),
    ];
  }
  return unknown;
}

/** An item equal to an earlier one in the same list: the later one is dropped. */
function duplicateItems(entry: FieldMap): Finding[] {
  const out: Finding[] = [];
  for (const field of ITEM_LISTS) {
    const items = entry[field];
    if (!Array.isArray(items)) continue;
    const seen: string[] = [];
    items.forEach((item, i) => {
      const key = JSON.stringify(item);
      if (seen.includes(key)) out.push({ pointer: `/${field}/${i}`, reason: 'repeats an earlier item', severity: 'error' });
      seen.push(key);
    });
  }
  return out;
}

/** Pointer order, with list indices compared as numbers (`/hosts/2` before `/hosts/10`). */
export function comparePointers(a: string, b: string): number {
  const x = pointerSegments(a);
  const y = pointerSegments(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i]!;
    const q = y[i]!;
    if (p === q) continue;
    if (/^\d+$/.test(p) && /^\d+$/.test(q)) return Number(p) - Number(q);
    return p < q ? -1 : 1;
  }
  return x.length - y.length;
}

/** Remove the value at a pointer (an item of a list, or a key of a map). */
function remove(entry: FieldMap, pointer: string): void {
  const segments = pointerSegments(pointer);
  const last = segments.pop();
  let node: unknown = entry;
  for (const segment of segments) node = Array.isArray(node) ? node[Number(segment)] : isMap(node) ? node[segment] : undefined;
  if (last === undefined) return;
  if (Array.isArray(node)) node.splice(Number(last), 1);
  else if (isMap(node)) delete node[last];
}

/**
 * What consumers keep of a resolved entry (`resolveEntry`, or `resolveFiles`).
 * Never changes its input. Pointers in the result are into the entry given.
 */
export function prune(resolved: FieldMap, options: PruneOptions = {}): PruneResult {
  if (resolved.listing === 'none') {
    const id = typeof resolved.id === 'string' && ID_PATTERN.test(resolved.id) ? { id: resolved.id } : {};
    return { optedOut: id, rejected: [], dropped: [], warnings: [] };
  }
  const entry = structuredClone(resolved);
  // A URL on a former schema host names the same schema (schemas/README.md), so it is kept as the current one.
  entry.schema = movedSchemaUrl(entry.schema) ?? entry.schema;
  if (entry.schema === undefined) delete entry.schema;
  const dropped: Dropped[] = [];
  const warnings: Problem[] = [];
  const warned = new Set<string>();
  // Current index -> index in the entry given, per item list, so pointers stay in its terms.
  const origin: Record<string, number[]> = Object.fromEntries(ITEM_LISTS.map((field) => [field, list(entry[field]).map((_, i) => i)]));
  const byPointer = <T extends Problem>(items: T[]): T[] => items.sort((x, y) => comparePointers(x.pointer, y.pointer) || (x.reason < y.reason ? -1 : x.reason > y.reason ? 1 : 0));
  const done = (result: { entry?: FieldMap; rejected: Problem[] }): PruneResult => ({
    ...(result.entry ? { entry: result.entry } : {}),
    rejected: byPointer(result.rejected),
    dropped: byPointer(dropped),
    warnings: byPointer(warnings),
  });
  const toGiven = (pointer: string): string => {
    const [field, index, ...rest] = pointerSegments(pointer);
    if (field === undefined || index === undefined || !origin[field] || !/^\d+$/.test(index)) return pointer;
    return pointerOf([field, origin[field]![Number(index)] ?? Number(index), ...rest]);
  };

  // Each pass drops what it finds; dropping can make a rule fail that didn't before (the last
  // host gone, the purchase artifact gone), so check again until nothing changes.
  for (let pass = 0; pass < 8; pass++) {
    const findings = [...schemaRuleFindings(entry), ...duplicateItems(entry), ...ruleFindings(entry, options)];
    for (const finding of findings.filter((f) => f.severity === 'warning')) {
      const pointer = toGiven(finding.pointer);
      const id = `${pointer}|${finding.reason}`;
      if (!warned.has(id)) warnings.push({ pointer, reason: finding.reason });
      warned.add(id);
    }

    const errors = findings.filter((f) => f.severity === 'error');
    const isFatal = (f: Finding) => {
      const unit = unitOf(f.pointer);
      return unit === '' || REQUIRED_FIELDS.includes(pointerSegments(unit)[0]!);
    };
    const fatal = errors.filter(isFatal);
    if (!errors.length) return done({ entry, rejected: [] });

    // One drop per unit, the first reason found for it. Done even when the file is rejected, so an author sees everything at once.
    const units = new Map<string, Finding>();
    for (const finding of errors.filter((f) => !isFatal(f))) {
      const unit = unitOf(finding.pointer);
      if (!units.has(unit)) units.set(unit, finding);
    }
    // Last first, so removing an item doesn't move the next one to remove.
    for (const unit of [...units.keys()].sort((a, b) => comparePointers(b, a))) {
      const finding = units.get(unit)!;
      dropped.push({ pointer: toGiven(unit), reason: finding.reason, ...(finding.pointer !== unit ? { at: toGiven(finding.pointer) } : {}) });
      remove(entry, unit);
      const [field, index] = pointerSegments(unit);
      if (field !== undefined && index !== undefined && origin[field] && /^\d+$/.test(index)) origin[field]!.splice(Number(index), 1);
    }
    // A list whose every item was dropped is as good as missing: firmware with no valid host has no `hosts`.
    for (const field of ITEM_LISTS) {
      if (Array.isArray(entry[field]) && (entry[field] as unknown[]).length === 0 && list(resolved[field]).length > 0) delete entry[field];
    }

    if (fatal.length) {
      // Without a valid `kind`, the firmware and tool rules both apply vacuously; only what is missing is worth saying.
      const kindKnown = typeof entry.kind === 'string' && !errors.some((f) => f.pointer === '/kind');
      const said = fatal.filter((f) => kindKnown || unitOf(f.pointer) !== '' || /^missing required field/.test(f.reason));
      const rejected = [...new Map(said.map((f) => [`${f.pointer}|${f.reason}`, { pointer: toGiven(f.pointer), reason: f.reason }])).values()];
      return done({ rejected });
    }
  }
  return done({ entry, rejected: [] });
}
