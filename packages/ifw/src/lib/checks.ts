/**
 * Rules a JSON Schema cannot express (docs/validation.md): rules across
 * fields, against the vocabulary, about versions, and about the repo around a
 * file (paths, tags, the remote) and, with `--online`, the forge's releases.
 *
 * Hardware references (`hosts`, `works_with` devices, `artifacts[].host`,
 * `requires_stock` keys, `install.requires_hardware`) are resolved against the
 * shared hardware lists in `registry/` (hardware.ts).
 *
 * Not checked, because the data does not exist yet or it needs a forge API:
 * whether an `installed_by` or `works_with` entry exists, a mechanism the host
 * device doesn't offer, forks carrying a copied `id`.
 */
import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import parseSpdx from 'spdx-expression-parse';
import { at, isMap, type Diagnostic, type FieldMap } from './diagnostics.js';
import { findDefaultsFile, loadInfo, numericKeys, type InfoDocument } from './document.js';
import { listTags } from './git.js';
import { checkHardwareRef, hardwareSites, hostScopeProblem, redundantHosts, registrySeeded } from './hardware.js';
import { locateRepo, recogniseForge } from './identity.js';
import { defaultsChain, defaultsOf, loadEntry, type LoadedEntry, type Repo } from './repo.js';
import { matchVersionKey, resolveInstall } from './resolve.js';
import { findEvaluative, matchFeature, orList, suggestFeature, unmetRequirements, vocabularySeeded } from './vocabulary.js';
import {
  compareVersions,
  globMatch,
  isRangeKey,
  parseRange,
  parseVersion,
  rangesOverlap,
  sameVersion,
  satisfies,
  versionFromTag,
} from './versions.js';

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const maps = (value: unknown): FieldMap[] => list(value).filter(isMap);
const escapeKey = (key: string): string => key.replace(/~/g, '~0').replace(/\//g, '~1');


/** `proprietary`, `unspecified`, or an SPDX expression the parser accepts. */
export function spdxProblem(value: string): string | undefined {
  if (value === 'proprietary' || value === 'unspecified') return undefined;
  try {
    parseSpdx(value);
    return undefined;
  } catch {
    return 'is not a valid SPDX expression (for example `MIT`, `GPL-3.0-only` or `MIT OR Apache-2.0`), `proprietary` or `unspecified`';
  }
}

/** Mechanisms that can install a file of each format. A format missing here (zip, other) fits any mechanism. */
const MECHANISMS_FOR_FORMAT: Record<string, string[]> = {
  uf2: ['uf2', 'web-installer', 'vendor-updater', 'other'],
  syx: ['midi-sysex', 'web-installer', 'vendor-updater', 'other'],
  dfu: ['usb-dfu', 'web-installer', 'vendor-updater', 'other'],
  bin: ['usb-dfu', 'swd-jtag', 'sd-card', 'web-installer', 'vendor-updater', 'other'],
  hex: ['usb-dfu', 'swd-jtag', 'sd-card', 'web-installer', 'vendor-updater', 'other'],
  elf: ['usb-dfu', 'swd-jtag', 'sd-card', 'web-installer', 'vendor-updater', 'other'],
};

/** The places an entry file lists artifacts: the top level and each `versions` override. */
function artifactLists(data: FieldMap): { pointer: string; artifacts: FieldMap[]; versionKey?: string }[] {
  const out: { pointer: string; artifacts: FieldMap[]; versionKey?: string }[] = [{ pointer: '/artifacts', artifacts: maps(data.artifacts) }];
  if (isMap(data.versions)) {
    for (const [key, layer] of Object.entries(data.versions)) {
      if (isMap(layer) && Array.isArray(layer.artifacts)) {
        out.push({ pointer: `/versions/${escapeKey(key)}/artifacts`, artifacts: maps(layer.artifacts), versionKey: key });
      }
    }
  }
  return out;
}

/** Every repo path an entry file names, with where it is named. */
function repoPaths(data: FieldMap): { pointer: string; path: string; what: string }[] {
  const out: { pointer: string; path: string; what: string }[] = [];
  for (const { pointer, artifacts } of artifactLists(data)) {
    artifacts.forEach((artifact, i) => {
      if (typeof artifact.file === 'string') out.push({ pointer: `${pointer}/${i}/file`, path: artifact.file, what: 'artifact' });
      maps(artifact.parts).forEach((part, j) => {
        if (typeof part.file === 'string') out.push({ pointer: `${pointer}/${i}/parts/${j}/file`, path: part.file, what: 'part' });
      });
    });
  }
  const mediaLists = [{ pointer: '/media', media: maps(data.media) }];
  if (isMap(data.versions)) {
    for (const [key, layer] of Object.entries(data.versions)) {
      if (isMap(layer) && Array.isArray(layer.media)) mediaLists.push({ pointer: `/versions/${escapeKey(key)}/media`, media: maps(layer.media) });
    }
  }
  for (const { pointer, media } of mediaLists) {
    media.forEach((item, i) => {
      if (typeof item.file === 'string') out.push({ pointer: `${pointer}/${i}/file`, path: item.file, what: 'media' });
    });
  }
  const builtWith = isMap(data.built_with) ? data.built_with : {};
  list(builtWith.environment).forEach((path, i) => {
    if (typeof path === 'string') out.push({ pointer: `/built_with/environment/${i}`, path, what: 'build environment' });
  });
  return out;
}

/** `release_asset` patterns an entry file uses, per `versions` key (undefined for the top level). */
function releaseAssetPatterns(data: FieldMap): { pointer: string; pattern: string; versionKey?: string }[] {
  const out: { pointer: string; pattern: string; versionKey?: string }[] = [];
  for (const { pointer, artifacts, versionKey } of artifactLists(data)) {
    artifacts.forEach((artifact, i) => {
      if (typeof artifact.release_asset === 'string') out.push({ pointer: `${pointer}/${i}/release_asset`, pattern: artifact.release_asset, versionKey });
      maps(artifact.parts).forEach((part, j) => {
        if (typeof part.release_asset === 'string') {
          out.push({ pointer: `${pointer}/${i}/parts/${j}/release_asset`, pattern: part.release_asset, versionKey });
        }
      });
    });
  }
  return out;
}

/** Numeric values where the spec wants version strings, as written in the file (`ifw fix` quotes them). */
function unquotedVersionKeys(doc: InfoDocument, data: FieldMap): Diagnostic[] {
  if (!isMap(data.versions)) return [];
  return numericKeys(doc, '/versions').map((key) =>
    at(doc, 'warning', '/versions', `the key \`${key}\` is a number: quote it, as in "${key}", because YAML reads an unquoted ${key} as a number and may change it`, 'core', { key, fixable: true }),
  );
}

/**
 * `releases` lists newest first: a date or a version (when both parse) newer
 * than one above it is a warning.
 */
function authoredReleaseChecks(doc: InfoDocument, data: FieldMap): Diagnostic[] {
  const out: Diagnostic[] = [];
  let lastDate: string | undefined;
  let lastVersion: string | undefined;
  list(data.releases).forEach((item, i) => {
    if (!isMap(item)) return;
    const version = typeof item.version === 'string' || typeof item.version === 'number' ? String(item.version) : undefined;
    const date = typeof item.date === 'string' ? item.date : undefined;
    if (date !== undefined) {
      if (lastDate !== undefined && date > lastDate) {
        out.push(at(doc, 'warning', `/releases/${i}/date`, `\`${date}\` is newer than \`${lastDate}\` above it; \`releases\` lists the newest first`, 'core'));
      }
      lastDate = date;
    }
    if (version !== undefined && parseVersion(version)) {
      if (lastVersion !== undefined && (compareVersions(version, lastVersion) ?? 0) > 0) {
        out.push(at(doc, 'warning', `/releases/${i}/version`, `\`${version}\` is newer than \`${lastVersion}\` above it; \`releases\` lists the newest first`, 'core'));
      }
      lastVersion = version;
    }
  });
  return out;
}

/** Hardware references in one layer, resolved against the shared hardware lists. */
function hardwareChecks(doc: InfoDocument, layer: FieldMap, base: string, firmwareType?: unknown): Diagnostic[] {
  if (!registrySeeded()) return [];
  const out: Diagnostic[] = [];
  for (const site of hardwareSites(layer, base)) {
    const scope = site.field === 'hosts' ? hostScopeProblem(site.ref, layer.firmware_type ?? firmwareType) : undefined;
    if (scope) out.push(at(doc, 'warning', site.pointer, scope, 'core'));
    const finding = checkHardwareRef(site.ref, site.types);
    if (!finding) continue;
    const message = site.key !== undefined ? `key \`${site.key}\`: ${finding.message}` : finding.message;
    out.push(at(doc, finding.severity, site.pointer, message, 'core', { key: site.key, fixable: finding.replacement !== undefined }));
  }
  if (Array.isArray(layer.hosts)) {
    for (const [i, by] of redundantHosts(layer.hosts, layer.firmware_type ?? firmwareType)) {
      out.push(at(doc, 'info', `${base}/hosts/${i}`, `\`${String(layer.hosts[i])}\` is already covered by \`${by}\`; list it on its own only to add \`tested\` rows`, 'core'));
    }
  }
  return out;
}

export interface CheckContext {
  local: boolean;
  online: boolean;
}

export async function entryChecks(loaded: LoadedEntry, repo: Repo | undefined, context: CheckContext): Promise<Diagnostic[]> {
  const { doc } = loaded;
  const data = doc.data as FieldMap;
  const entry = loaded.resolution.entry;
  const out: Diagnostic[] = [];
  const dir = context.local ? doc.dir : undefined;
  const location = dir ? locateRepo(dir) : undefined;

  // ---- identity ----
  if (entry.id === undefined) {
    if (location?.forge) {
      const forge = location.forge.kind ? location.forge : context.online ? await recogniseForge(location.forge) : undefined;
      if (forge?.kind) {
        out.push(at(doc, 'info', '', 'no `id`: consumers will compute one from this repo. `ifw fix` pins it, so it survives a move', 'core', { fixable: true }));
      } else if (context.online) {
        out.push(at(doc, 'error', '', `\`id\` is required: ${location.forge.host} is not a recognised forge, so consumers can't compute one. \`ifw fix\` mints one`, 'core', { fixable: true }));
      } else {
        out.push(
          at(doc, 'warning', '', `no \`id\`, and ${location.forge.host} is not a forge \`ifw\` knows without asking. If it is a self-hosted GitLab or Forgejo, consumers compute an id; if not, \`id\` is required. \`ifw check --online\` asks it, and \`ifw fix\` pins one`, 'core', {
            fixable: true,
          }),
        );
      }
    } else if (location?.remote) {
      out.push(at(doc, 'error', '', `\`id\` is required: ${location.remote} is not on a recognised forge, so consumers can't compute one. \`ifw fix\` mints one`, 'core', { fixable: true }));
    } else if (location) {
      out.push(at(doc, 'warning', '', 'no `id`, and no forge remote to compute one from. `ifw fix` mints one', 'core', { fixable: true }));
    } else {
      out.push(at(doc, 'info', '', 'no `id`: `ifw fix` pins one', 'core', { fixable: true }));
    }
  }

  // ---- terms ----
  if (typeof data.license === 'string') {
    const problem = spdxProblem(data.license);
    if (problem) out.push(at(doc, 'error', '/license', problem, 'core'));
  }
  const builtWith = isMap(data.built_with) ? data.built_with : {};
  list(builtWith.dependencies).forEach((dependency, i) => {
    if (isMap(dependency) && typeof dependency.license === 'string') {
      const problem = spdxProblem(dependency.license);
      if (problem) out.push(at(doc, 'error', `/built_with/dependencies/${i}/license`, problem, 'core'));
    }
  });

  // ---- prose, features and tags: descriptive only ----
  if (typeof data.summary === 'string') {
    const words = findEvaluative(data.summary);
    if (words.length) {
      out.push(at(doc, 'warning', '/summary', `reads as a judgment (${words.map((word) => `\`${word}\``).join(', ')}). Say what it does instead; sites form their own view of quality`, 'core'));
    }
  }
  if (vocabularySeeded()) {
    list(data.features).forEach((feature, i) => {
      if (typeof feature !== 'string') return;
      const match = matchFeature(feature);
      if (match?.term === feature) return;
      const suggestion = match ? undefined : suggestFeature(feature);
      const message = match
        ? match.via === 'former'
          ? `\`${feature}\` is a former name of the \`features\` term \`${match.term}\`; use \`${match.term}\``
          : `\`${feature}\` should be written \`${match.term}\``
        : suggestion
          ? `\`${feature}\` is not in the \`features\` vocabulary; did you mean \`${suggestion}\`? Otherwise put it in \`tags\``
          : `\`${feature}\` is not in the \`features\` vocabulary (see \`ifw vocabulary\`); put it in \`tags\``;
      out.push(at(doc, 'error', `/features/${i}`, message, 'core', { fixable: true }));
    });
    const listed = list(data.features).filter((f): f is string => typeof f === 'string');
    for (const { term, oneOf } of unmetRequirements(listed)) {
      out.push(at(doc, 'warning', '/features', `\`${term}\` needs ${orList(oneOf)} as well; list whichever applies`, 'core'));
    }
  }
  list(data.tags).forEach((tag, i) => {
    if (typeof tag !== 'string') return;
    const match = vocabularySeeded() ? matchFeature(tag) : undefined;
    if (match) {
      const which =
        match.term === tag
          ? 'is a `features` term'
          : match.via === 'former'
            ? `is a former name of the \`features\` term \`${match.term}\``
            : `is the \`features\` term \`${match.term}\``;
      out.push(at(doc, 'warning', `/tags/${i}`, `\`${tag}\` ${which}; list it under \`features\``, 'core', { fixable: true }));
    } else if (findEvaluative(tag).length) {
      out.push(at(doc, 'warning', `/tags/${i}`, `\`${tag}\` is a judgment, not a description; tags say what it has or does`, 'core'));
    }
  });

  // ---- paths in this repo ----
  if (dir) {
    for (const { pointer, path, what } of repoPaths(data)) {
      if (!existsSync(resolve(dir, path))) {
        out.push(at(doc, 'error', pointer, `no ${what === 'build environment' ? 'file or directory' : 'file'} at \`${path}\` (paths are relative to this entry's directory)`, 'core'));
      }
    }
    for (const defaults of loaded.defaults) {
      for (const { path, what } of repoPaths(defaultsOf(defaults))) {
        if (!existsSync(resolve(dir, path))) {
          out.push(at(doc, 'error', '', `the ${what} \`${path}\` inherited from ${defaults.file} is missing here (paths in defaults are relative to each entry's directory)`, 'core'));
        }
      }
    }
  }

  // ---- release assets need a forge whose releases can be read ----
  const patterns = releaseAssetPatterns(data);
  // The `.ifw.yaml` whose `artifacts` this entry uses: the nearest that sets them, when the
  // file sets none. In every layer, `artifacts` replaces the list below it and `null` removes it.
  let inheritedFrom: InfoDocument | undefined;
  for (const defaults of loaded.defaults) {
    const layer = defaultsOf(defaults);
    if ('artifacts' in layer) inheritedFrom = layer.artifacts === null ? undefined : defaults;
  }
  if ('artifacts' in data) inheritedFrom = undefined;
  const inheritedPatterns = inheritedFrom ? releaseAssetPatterns({ artifacts: defaultsOf(inheritedFrom).artifacts }).map(({ pattern }) => pattern) : [];
  const inherited = (pattern: string) => `the \`release_asset\` \`${pattern}\` inherited from ${inheritedFrom!.file}`;
  if (location?.remote && !location.forge) {
    const offForge = 'is off a recognised forge, where no tool can read releases; use `url` with `sha256`, or a `file`';
    for (const { pointer } of patterns) out.push(at(doc, 'warning', pointer, offForge, 'core'));
    for (const pattern of inheritedPatterns) out.push(at(doc, 'warning', '', `${inherited(pattern)} ${offForge}`, 'core'));
  }

  // ---- hardware, against the shared lists ----
  out.push(...hardwareChecks(doc, data, '', entry.firmware_type));
  if (isMap(data.versions)) {
    for (const [key, layer] of Object.entries(data.versions)) {
      if (isMap(layer)) out.push(...hardwareChecks(doc, layer, `/versions/${escapeKey(key)}`, entry.firmware_type));
    }
  }

  // ---- install facts, resolved per artifact and part ----
  maps(entry.artifacts).forEach((artifact, i) => {
    // Point at the artifact when this file's own top-level list is the one in force.
    const layer = loaded.resolution.versionKey && isMap(data.versions) ? data.versions[loaded.resolution.versionKey] : undefined;
    const fromFile = Array.isArray(data.artifacts) && !(isMap(layer) && 'artifacts' in layer);
    const pointer = fromFile ? `/artifacts/${i}` : '';
    const subjects = maps(artifact.parts).length
      ? maps(artifact.parts).map((part, j) => ({ part, pointer: fromFile ? `${pointer}/parts/${j}` : '' }))
      : [{ part: undefined as FieldMap | undefined, pointer }];
    for (const { part, pointer: where } of subjects) {
      const install = resolveInstall(entry, artifact, part);
      const format = String((part ?? artifact).format ?? '');
      const allowed = MECHANISMS_FOR_FORMAT[format];
      const mechanisms = list(install.mechanism).filter((m): m is string => typeof m === 'string');
      if (allowed && mechanisms.length && !mechanisms.some((m) => allowed.includes(m))) {
        out.push(at(doc, 'warning', where, `a \`${format}\` file can't be installed over ${mechanisms.map((m) => `\`${m}\``).join(' or ')}; check \`format\` and \`install.mechanism\``, 'core'));
      }
      // Report an overlap where it starts: inherited from the entry's `install`, it is reported once there.
      const entryInstall = isMap(entry.install) ? entry.install : {};
      const both = list(install.writes).filter(
        (region) => list(install.preserves).includes(region) && !(list(entryInstall.writes).includes(region) && list(entryInstall.preserves).includes(region)),
      );
      if (both.length) {
        out.push(at(doc, 'warning', where, `${both.map((r) => `\`${r}\``).join(', ')} is both written and preserved; it can only be one`, 'core'));
      }
    }
  });
  if (isMap(entry.install)) {
    const both = list(entry.install.writes).filter((region) => list((entry.install as FieldMap).preserves).includes(region));
    if (both.length) out.push(at(doc, 'warning', '/install', `${both.map((r) => `\`${r}\``).join(', ')} is both written and preserved; it can only be one`, 'core'));
  }

  // ---- versions ----
  out.push(...unquotedVersionKeys(doc, data));
  const versions = isMap(data.versions) ? data.versions : undefined;
  const known = loaded.known?.releases ?? [];
  const pending = loaded.known?.pending ?? [];
  const derivedFrom = loaded.known?.from === 'forge' ? "the forge's releases" : "the repo's tags";
  const knownFrom =
    loaded.known?.from === 'authored'
      ? 'in `releases`'
      : `among ${derivedFrom}${known.some((release) => release.authored) ? ' and the older versions in `releases`' : ''}`;
  // `versions` keys match the combined list: a pending version is reported once, in `releases`.
  const matchable = [...known, ...pending];
  if (versions) {
    const ranges: { key: string; range: ReturnType<typeof parseRange> }[] = [];
    for (const key of Object.keys(versions)) {
      const pointer = `/versions`;
      if (isRangeKey(key)) {
        const range = parseRange(key);
        if (!range) {
          out.push(at(doc, 'error', pointer, `\`${key}\` is not a range: comparators (<, <=, >, >=, =) and versions that parse, separated by spaces`, 'core', { key }));
          continue;
        }
        ranges.push({ key, range });
      }
      if (matchable.length) {
        const matches = matchable.some(({ version }) => {
          if (!isRangeKey(key)) return sameVersion(key, version);
          const range = parseRange(key);
          return range ? satisfies(version, range) : false;
        });
        if (!matches) out.push(at(doc, 'warning', pointer, `\`${key}\` matches no known version (the releases ${knownFrom})`, 'core', { key }));
      }
      const layer = versions[key];
      if (isMap(layer) && isMap(layer.install)) {
        // A version's `install` only reaches keys its artifacts don't set (spec §2.5 step 4).
        const artifacts = maps(Array.isArray(layer.artifacts) ? layer.artifacts : entry.artifacts);
        for (const installKey of Object.keys(layer.install)) {
          const units: { artifact: FieldMap; part?: FieldMap }[] = artifacts.flatMap((artifact) =>
            maps(artifact.parts).length ? maps(artifact.parts).map((part) => ({ artifact, part })) : [{ artifact }],
          );
          const shadowed =
            units.length > 0 &&
            units.every(({ artifact, part }) => (isMap(part?.install) && installKey in part.install) || (isMap(artifact.install) && installKey in artifact.install));
          if (shadowed) {
            out.push(
              at(doc, 'warning', `/versions/${escapeKey(key)}/install`, `\`${installKey}\` has no effect: every artifact of this version sets it itself. Replace \`artifacts\` for this version instead`, 'core', { key: installKey }),
            );
          }
        }
      }
    }
    for (let i = 0; i < ranges.length; i++) {
      for (let j = i + 1; j < ranges.length; j++) {
        if (rangesOverlap(ranges[i]!.range!, ranges[j]!.range!)) {
          out.push(at(doc, 'error', '/versions', `the ranges \`${ranges[i]!.key}\` and \`${ranges[j]!.key}\` overlap, so a version could match both`, 'core', { key: ranges[j]!.key }));
        }
      }
    }
    if (ranges.length) {
      const unparsed = known.filter(({ version }) => !parseVersion(version)).map(({ version }) => version);
      if (unparsed.length) {
        out.push(at(doc, 'warning', '/versions', `${unparsed.map((v) => `\`${v}\``).join(', ')} ${unparsed.length === 1 ? "doesn't parse as a version, so no range matches it" : "don't parse as versions, so no range matches them"}; use an exact key`, 'core'));
      }
    }
  }
  if (typeof entry.recommended_version === 'string' && loaded.known && matchable.length && !known.some(({ version }) => sameVersion(version, entry.recommended_version as string))) {
    const recommended = entry.recommended_version;
    const message = pending.some(({ version }) => sameVersion(version, recommended))
      ? `\`${recommended}\` is not released yet: it is in \`releases\`, but not among ${derivedFrom}`
      : `\`${recommended}\` is not a known release (the releases ${knownFrom})`;
    out.push(at(doc, 'warning', '/recommended_version', message, 'core'));
  }

  // ---- hand-written releases (spec §4.3) ----
  out.push(...authoredReleaseChecks(doc, data));
  const authoredIndex = (version: string): number =>
    list(data.releases).findIndex((item) => isMap(item) && (typeof item.version === 'string' || typeof item.version === 'number') && sameVersion(String(item.version), version));
  for (const release of pending) {
    const i = authoredIndex(release.version);
    out.push(
      at(doc, 'warning', i >= 0 ? `/releases/${i}` : '/releases', `\`${release.version}\` is not released yet: ${derivedFrom} don't have it, and it is newer than the oldest of them, so consumers leave it out until they do`, 'core'),
    );
  }

  // ---- a release_asset pattern that matches several assets in a release drops that artifact there ----
  // Only the artifacts in force for a release count (spec §2.5): those of the `versions` key
  // resolution picks for it, when that key sets `artifacts`; otherwise the top-level ones,
  // which are the file's or, when it sets none, the nearest `.ifw.yaml` defaults that do.
  const artifactsKeyFor = (version: string): string | undefined => {
    const key = matchVersionKey(versions, version)?.key;
    return key !== undefined && isMap(versions?.[key]) && 'artifacts' in (versions[key] as FieldMap) ? key : undefined;
  };
  const multiMatches = (pattern: string, versionKey: string | undefined, report: (message: string) => void) => {
    for (const release of known) {
      if (!release.assets || artifactsKeyFor(release.version) !== versionKey) continue;
      const hits = release.assets.filter((name) => globMatch(pattern, name));
      if (hits.length > 1) report(`matches ${hits.length} assets in ${release.tag} (${hits.join(', ')}), so consumers drop this artifact for that release`);
    }
  };
  for (const { pointer, pattern, versionKey } of patterns) {
    multiMatches(pattern, versionKey, (message) => out.push(at(doc, 'error', pointer, message, 'core')));
  }
  for (const pattern of inheritedPatterns) {
    multiMatches(pattern, undefined, (message) => out.push(at(doc, 'error', '', `${inherited(pattern)} ${message}`, 'core')));
  }

  // ---- a release_asset can't resolve for a hand-written version: it has no forge release ----
  const authoredOnly = known.filter((release) => release.authored);
  const withoutRelease = (versionKey: string | undefined, report: (message: string) => void) => {
    const hit = authoredOnly.filter((release) => artifactsKeyFor(release.version) === versionKey).map(({ version }) => `\`${version}\``);
    if (!hit.length) return;
    const which = hit.length === 1 ? `${hit[0]} is` : `${hit.join(', ')} are`;
    report(`has no release to match: ${which} hand-written in \`releases\`, not on the forge, so consumers drop this artifact for ${hit.length === 1 ? 'it' : 'them'}. Use \`file\`, or \`url\` with \`sha256\`${loaded.known?.from === 'authored' ? '' : ', in a `versions` key for the hand-written versions'}`);
  };
  for (const { pointer, versionKey } of patterns) {
    withoutRelease(versionKey, (message) => out.push(at(doc, 'error', pointer, `\`release_asset\` ${message}`, 'core')));
  }
  for (const pattern of inheritedPatterns) {
    withoutRelease(undefined, (message) => out.push(at(doc, 'error', '', `${inherited(pattern)} ${message}`, 'core')));
  }
  if (loaded.known?.problem) {
    out.push(at(doc, 'warning', '', `could not read the forge's releases (${loaded.known.problem}), so the repo's tags stand in for them`, 'core'));
  }

  // ---- source is only for code that lives elsewhere ----
  if (typeof data.source === 'string' && location?.remote && data.source.replace(/(\.git)?\/?$/, '') === location.remote) {
    out.push(at(doc, 'info', '/source', 'is this repo, which is already implied; `source` is only for code that lives somewhere else', 'core'));
  }

  // ---- what sites can't do without ----
  // An entry that opts out of listings (spec §4.6) needs nothing else, so don't ask for more.
  if (entry.listing === 'none') return out;
  if (maps(entry.artifacts).length === 0) {
    out.push(at(doc, 'info', '', 'no `artifacts`: installers cannot offer a download, and sites fall back to the release page', 'core'));
  }
  if (entry.install === undefined && !maps(entry.artifacts).some((artifact) => isMap(artifact.install))) {
    out.push(at(doc, 'info', '', 'no `install` facts: sites cannot say what an install writes', 'core'));
  }
  return out;
}

export function defaultsChecks(doc: InfoDocument, repo: Repo | undefined): Diagnostic[] {
  const out: Diagnostic[] = [];
  const data = isMap(doc.data) ? doc.data : {};
  if (repo && doc.dir && doc.dir !== repo.root && 'entries' in data) {
    out.push(at(doc, 'error', '', '`entries` only belongs in the `.ifw.yaml` at the repo root', 'core', { key: 'entries' }));
  }
  if (repo && doc.dir && repo.duplicateDefaults.includes(doc.dir)) {
    out.push(at(doc, 'error', '', 'this directory has both `.ifw.yaml` and `.ifw.yml`; neither is used. Keep one', 'core'));
  }
  const defaults = defaultsOf(doc);
  if (typeof defaults.license === 'string') {
    const problem = spdxProblem(defaults.license);
    if (problem) out.push(at(doc, 'error', '/defaults/license', problem, 'core'));
  }
  if (repo && doc.dir && defaults.listing === 'none') {
    const below = doc.dir === repo.root ? repo.entries : repo.entries.filter((entry) => entry.dir === doc.dir || entry.dir.startsWith(doc.dir + sep));
    if (below.length === 0) {
      out.push(at(doc, 'warning', '/defaults/listing', '`listing: none` covers nothing here: there is no entry below. Add an `info.yaml` with `schema` to the project, or sites will not see the request', 'core'));
    }
  }
  out.push(...hardwareChecks(doc, defaults, '/defaults'));
  return out;
}

/** Rules across the entries of one repo. Each finding names the file it belongs to. */
export async function repoChecks(repo: Repo): Promise<{ path: string; diagnostic: Diagnostic }[]> {
  const out: { path: string; diagnostic: Diagnostic }[] = [];
  // Entries that don't parse have their syntax errors; the rules below would only guess about them.
  const loaded = (await Promise.all(repo.entries.map((entry) => loadEntry(repo, entry, entry.path)))).filter(
    (item) => item.doc.problems.length === 0 && isMap(item.doc.data),
  );

  // Both info.yaml and info.yml in one directory.
  for (const item of loaded) {
    if (item.entry.duplicate) {
      out.push({ path: item.entry.path, diagnostic: at(item.doc, 'error', '', 'this directory has both `info.yaml` and `info.yml`; neither is used. Keep one', 'core') });
    }
  }

  // Release tags: two entries claiming one tag, and entries that get none.
  if (repo.isGit && repo.entries.length > 1) {
    const tags = listTags(repo.root);
    const claimants = new Map<string, LoadedEntry[]>();
    for (const item of loaded) {
      const pattern = typeof item.resolution.entry.release_tags === 'string' ? item.resolution.entry.release_tags : undefined;
      if (!pattern) {
        // An entry that opts out of listings (spec §4.6) has no use for releases.
        if (tags.length && item.resolution.entry.listing !== 'none') {
          const own = Array.isArray(item.resolution.entry.releases) && item.resolution.entry.releases.length > 0;
          const gets = own ? 'so it gets none of them, only the versions in its `releases`' : 'so it gets no releases';
          out.push({
            path: item.entry.path,
            diagnostic: at(item.doc, 'warning', '', `this repo has releases and more than one entry, but this entry has no \`release_tags\`, ${gets}`, 'core'),
          });
        }
        continue;
      }
      for (const { tag } of tags) {
        if (versionFromTag(tag, pattern) !== undefined) claimants.set(tag, [...(claimants.get(tag) ?? []), item]);
      }
    }
    const reported = new Set<string>();
    for (const [tag, items] of claimants) {
      if (items.length < 2) continue;
      for (const item of items) {
        const others = items.filter((other) => other !== item).map((other) => other.entry.relDir).join(', ');
        const key = `${item.entry.path}|${others}`;
        if (reported.has(key)) continue;
        reported.add(key);
        out.push({
          path: item.entry.path,
          diagnostic: at(item.doc, 'error', '/release_tags', `claims the tag \`${tag}\`, which ${others} also claims; each release belongs to one entry`, 'core'),
        });
      }
    }
  }

  // `entries` patterns that match no info.yaml.
  if (repo.entryPatterns && repo.emptyPatterns.length) {
    const file = findDefaultsFile(repo.root);
    if (file) {
      const doc = await loadInfo(file, 'defaults');
      repo.entryPatterns.forEach((pattern, i) => {
        if (repo.emptyPatterns.includes(pattern)) {
          out.push({ path: file, diagnostic: at(doc, 'warning', `/entries/${i}`, `\`${pattern}\` matches no directory with an \`info.yaml\``, 'core') });
        }
      });
    }
  }

  // A default that every entry below overrides does nothing.
  const defaultsFiles = new Map<string, LoadedEntry[]>();
  for (const item of loaded) {
    for (const file of defaultsChain(repo, item.entry.dir)) defaultsFiles.set(file, [...(defaultsFiles.get(file) ?? []), item]);
  }
  for (const [file, items] of defaultsFiles) {
    const doc = await loadInfo(file, 'defaults');
    const defaults = defaultsOf(doc);
    for (const key of Object.keys(defaults)) {
      const everyone = items.every((item) => isMap(item.doc.data) && key in item.doc.data);
      if (everyone && items.length) {
        out.push({
          path: file,
          diagnostic: at(doc, 'warning', '/defaults', `every entry below sets \`${key}\` itself, so this default is never used`, 'core', { key }),
        });
      }
    }
  }
  return out;
}

