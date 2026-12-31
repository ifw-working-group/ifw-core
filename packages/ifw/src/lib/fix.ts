/**
 * The changes `ifw fix` makes: the ones with a single right answer. It edits
 * the YAML document in place, so comments and key order are kept.
 *
 * In an entry (`info.yaml`):
 * - `schema` on a former schema host (`instrument-firmware.example`) moved to
 *   the current one, and the `yaml-language-server` comment with it
 * - `schema` added when missing, and an `id` pinned (computed from the forge
 *   when it can be, else minted)
 * - keys respelled to the field they stand for (`License` -> `license`)
 * - fields an earlier draft had, renamed: `runs_on` -> `hosts`, and `targets`
 *   -> `hosts` for firmware or `works_with` for a tool
 * - unquoted numeric versions quoted, keeping how they were written (`1.50`
 *   stays `1.50`): `recommended_version`, `superseded_by`, `versions` keys,
 *   `releases[].version`, `hosts[].tested.version`, `requires_stock`,
 *   `media[].version` and `built_with` versions
 * - `tags` and `features` normalised to kebab-case; once the vocabulary is
 *   seeded, terms moved between `features` and `tags`
 * - hardware references (`hosts`, `works_with` devices, `artifacts[].host`,
 *   `requires_stock` keys, `install.requires_hardware`) given by an alias, or
 *   naming a record merged into another, rewritten to the current slug (or id,
 *   when an id was written)
 * - a `works_with` item that is only a hardware reference, written as `device: …`
 * - `schema` added to a block whose public schema `ifw` knows
 *
 * In a `.ifw.yaml`, `schema` moved or added the same way, and the rest inside `defaults`.
 */
import { Scalar, isMap, isScalar, isSeq, parseDocument, type Document, type Pair, type YAMLMap, type YAMLSeq } from 'yaml';
import { kindFromName, type FileKind } from './document.js';
import { checkHardwareRef, HOST_TYPES, registrySeeded, resolveHardware, type HardwareType } from './hardware.js';
import { pinId } from './identity.js';
import { currentSchemaUrl, pluginForNamespace } from './plugins.js';
import { coreSchemaUrl, entryFields, movedSchemaUrl, schemaUrl } from './schema.js';
import { normalizeKey } from './validate.js';
import { canonicalFeature, kebab, vocabularySeeded } from './vocabulary.js';

export interface FixResult {
  /** The new file text; the same as the input when nothing changed. */
  text: string;
  changes: string[];
  /** Set when nothing was done because the file can't be fixed. */
  problem?: string;
}

export interface FixOptions {
  /** Directory of the file, for computing the id from its repo. */
  dir?: string;
  /** Never ask a forge for the repo id; mint an id instead. */
  offline?: boolean;
  /** What the file is. Default: from its name. */
  kind?: FileKind;
}

const keyOf = (pair: { key: unknown }): string | undefined =>
  isScalar(pair.key) && typeof pair.key.value === 'string' ? pair.key.value : undefined;

const findPair = (map: YAMLMap, key: string) => map.items.find((pair) => keyOf(pair) === key);

function insertAfter(doc: Document, map: YAMLMap, after: string | undefined, key: string, value: unknown): void {
  const index = after === undefined ? -1 : map.items.findIndex((pair) => keyOf(pair) === after);
  const pair = doc.createPair(key, value);
  // A comment above the first key is the file's header; keep it at the top.
  const first = map.items[0]?.key;
  if (index === -1 && isScalar(first) && isScalar(pair.key) && first.commentBefore) {
    pair.key.commentBefore = first.commentBefore;
    pair.key.spaceBefore = first.spaceBefore;
    first.commentBefore = undefined;
    first.spaceBefore = false;
  }
  map.items.splice(index + 1, 0, pair);
}

/** Quote a number in place, keeping how it was written. Returns the text, or undefined when it was not a number. */
function quoteNumber(node: unknown): string | undefined {
  if (!isScalar(node) || typeof node.value !== 'number') return undefined;
  const text = node.source ?? String(node.value);
  node.value = text;
  node.type = Scalar.QUOTE_DOUBLE;
  return text;
}

const strings = (seq: unknown): string[] =>
  isSeq(seq) ? seq.items.map((item) => (isScalar(item) ? String(item.value) : '')).filter(Boolean) : [];

/** Set a list of strings. A new key goes next to `beside`: before it, or after it. */
function setList(doc: Document, map: YAMLMap, key: string, values: string[], beside: string, where: 'before' | 'after'): void {
  const existing = findPair(map, key);
  if (values.length === 0) {
    if (existing) map.items.splice(map.items.indexOf(existing), 1);
    return;
  }
  const seq = doc.createNode(values) as YAMLSeq;
  seq.flow = isSeq(existing?.value) ? existing.value.flow : true;
  if (existing) {
    existing.value = seq;
    return;
  }
  const index = map.items.findIndex((pair) => keyOf(pair) === beside);
  if (index === -1) map.items.push(doc.createPair(key, seq));
  else map.items.splice(where === 'before' ? index : index + 1, 0, doc.createPair(key, seq));
}

function fixVocabulary(doc: Document, map: YAMLMap, changes: string[], where: string): void {
  const features = strings(findPair(map, 'features')?.value);
  const tags = strings(findPair(map, 'tags')?.value);
  if (features.length === 0 && tags.length === 0) return;
  const seeded = vocabularySeeded();

  const nextFeatures: string[] = [];
  const nextTags: string[] = [];
  const add = (target: string[], value: string) => {
    if (value && !target.includes(value)) target.push(value);
  };

  for (const feature of features) {
    const term = seeded ? canonicalFeature(feature) : kebab(feature);
    if (term) {
      if (term !== feature) changes.push(`${where}features: \`${feature}\` -> \`${term}\``);
      add(nextFeatures, term);
    } else {
      changes.push(`${where}moved \`${feature}\` from features to tags (it is not in the vocabulary)`);
      add(nextTags, kebab(feature));
    }
  }
  for (const tag of tags) {
    const term = seeded ? canonicalFeature(tag) : undefined;
    if (term) {
      changes.push(`${where}moved \`${tag}\` from tags to features${term === tag ? '' : ` as \`${term}\``}`);
      add(nextFeatures, term);
    } else {
      const normal = kebab(tag);
      if (normal !== tag) changes.push(`${where}tags: \`${tag}\` -> \`${normal}\``);
      add(nextTags, normal);
    }
  }

  if (nextFeatures.join('\n') !== features.join('\n')) setList(doc, map, 'features', nextFeatures, 'tags', 'before');
  if (nextTags.join('\n') !== tags.join('\n')) setList(doc, map, 'tags', nextTags, 'features', 'after');
}

/** Quote the version fields of one layer: an entry, a `versions` override or `defaults`. */
function quoteVersions(map: YAMLMap, changes: string[], where: string): void {
  const note = (field: string, text: string | undefined) => {
    if (text !== undefined) changes.push(`${where}quoted ${field} ("${text}")`);
  };
  note('`recommended_version`', quoteNumber(findPair(map, 'recommended_version')?.value));
  note('`superseded_by`', quoteNumber(findPair(map, 'superseded_by')?.value));

  const hosts = findPair(map, 'hosts')?.value;
  if (isSeq(hosts)) {
    for (const host of hosts.items) {
      const tested = isMap(host) ? findPair(host, 'tested')?.value : undefined;
      if (!isSeq(tested)) continue;
      for (const run of tested.items) if (isMap(run)) note('a tested `version`', quoteNumber(findPair(run, 'version')?.value));
    }
  }
  const artifacts = findPair(map, 'artifacts')?.value;
  if (isSeq(artifacts)) {
    for (const artifact of artifacts.items) {
      if (!isMap(artifact)) continue;
      const stock = findPair(artifact, 'requires_stock')?.value;
      note('`requires_stock`', quoteNumber(stock));
      if (isMap(stock)) for (const pair of stock.items) note('`requires_stock`', quoteNumber(pair.value));
    }
  }
  const releases = findPair(map, 'releases')?.value;
  if (isSeq(releases)) for (const item of releases.items) if (isMap(item)) note('a `releases` version', quoteNumber(findPair(item, 'version')?.value));
  const media = findPair(map, 'media')?.value;
  if (isSeq(media)) for (const item of media.items) if (isMap(item)) note('a media `version`', quoteNumber(findPair(item, 'version')?.value));

  const builtWith = findPair(map, 'built_with')?.value;
  if (isMap(builtWith)) {
    for (const list of ['toolchain', 'dependencies']) {
      const items = findPair(builtWith, list)?.value;
      if (isSeq(items)) for (const item of items.items) if (isMap(item)) note(`a ${list === 'toolchain' ? 'toolchain' : 'dependency'} \`version\``, quoteNumber(findPair(item, 'version')?.value));
    }
  }
}

/** Fields an earlier draft had that now have one right replacement. */
function renameFormer(doc: Document, map: YAMLMap, changes: string[]): void {
  const kind = findPair(map, 'kind')?.value;
  const isTool = isScalar(kind) && kind.value === 'tool';
  const take = (key: string): Pair | undefined => {
    const pair = findPair(map, key);
    if (pair) map.items.splice(map.items.indexOf(pair), 1);
    return pair;
  };

  const runsOn = findPair(map, 'runs_on');
  if (runsOn && !findPair(map, 'hosts')) {
    (runsOn.key as Scalar).value = 'hosts';
    changes.push('renamed `runs_on` to `hosts`');
  }
  const targets = findPair(map, 'targets');
  if (!targets) return;
  if (isTool && !findPair(map, 'works_with')) {
    // For a tool, `targets` was the devices it is for: that is `works_with` now.
    const devices = isSeq(targets.value)
      ? targets.value.items.map((item) => (isScalar(item) ? { device: item.value } : isMap(item) ? { device: (item.toJSON() as { device?: unknown }).device } : undefined)).filter(Boolean)
      : [];
    const index = map.items.indexOf(targets);
    take('targets');
    const pair = doc.createPair('works_with', devices);
    map.items.splice(index, 0, pair);
    changes.push('moved `targets` to `works_with` (a tool lists the devices it is for there; `hosts` is for boards it runs on)');
  } else if (!isTool && !findPair(map, 'hosts')) {
    (targets.key as Scalar).value = 'hosts';
    changes.push('renamed `targets` to `hosts`');
  }
}

/** Rewrite hardware references that have one right replacement: an alias, or a merged record. */
function fixHardwareRefs(map: YAMLMap, changes: string[], where: string): void {
  if (!registrySeeded()) return;
  const fixScalar = (node: unknown, field: string, types: HardwareType[] = HOST_TYPES) => {
    if (!isScalar(node) || typeof node.value !== 'string') return;
    const finding = checkHardwareRef(node.value, types);
    if (finding?.replacement === undefined) return;
    changes.push(`${where}${field}: \`${node.value}\` -> \`${finding.replacement}\``);
    node.value = finding.replacement;
  };
  const items = (node: unknown): unknown[] => (isSeq(node) ? node.items : []);
  const requiresHardware = (install: unknown) => {
    if (isMap(install)) for (const item of items(findPair(install, 'requires_hardware')?.value)) fixScalar(item, 'install.requires_hardware', ['dev']);
  };

  for (const host of items(findPair(map, 'hosts')?.value)) {
    fixScalar(isMap(host) ? findPair(host, 'device')?.value : host, 'hosts');
  }
  for (const item of items(findPair(map, 'works_with')?.value)) {
    if (isMap(item)) fixScalar(findPair(item, 'device')?.value, 'works_with');
  }
  requiresHardware(findPair(map, 'install')?.value);
  for (const artifact of items(findPair(map, 'artifacts')?.value)) {
    if (!isMap(artifact)) continue;
    const host = findPair(artifact, 'host')?.value;
    if (isSeq(host)) for (const item of host.items) fixScalar(item, 'artifacts[].host');
    else fixScalar(host, 'artifacts[].host');
    const stock = findPair(artifact, 'requires_stock')?.value;
    if (isMap(stock)) for (const pair of stock.items) fixScalar(pair.key, 'artifacts[].requires_stock');
    requiresHardware(findPair(artifact, 'install')?.value);
    for (const part of items(findPair(artifact, 'parts')?.value)) if (isMap(part)) requiresHardware(findPair(part, 'install')?.value);
  }
}

/** `works_with: [korg-nts-1]` -> `works_with: [{ device: korg-nts-1 }]`, when the text names known hardware. */
function fixWorksWith(doc: Document, map: YAMLMap, changes: string[], where: string): void {
  const list = findPair(map, 'works_with')?.value;
  if (!isSeq(list)) return;
  list.items.forEach((item, i) => {
    if (!isScalar(item) || typeof item.value !== 'string' || !resolveHardware(item.value).ok) return;
    const wrapped = doc.createNode({}) as YAMLMap;
    // A comment above the item stays above it; one beside it stays beside the value.
    wrapped.commentBefore = item.commentBefore;
    wrapped.spaceBefore = item.spaceBefore;
    item.commentBefore = undefined;
    item.spaceBefore = false;
    wrapped.items.push(doc.createPair('device', item));
    list.items[i] = wrapped;
    changes.push(`${where}works_with: \`${item.value}\` -> \`device: ${item.value}\``);
  });
}

function fixLayer(doc: Document, map: YAMLMap, changes: string[], where: string): void {
  quoteVersions(map, changes, where);
  fixVocabulary(doc, map, changes, where);
  fixWorksWith(doc, map, changes, where);
  fixHardwareRefs(map, changes, where);

  // Public extensions say so.
  for (const pair of map.items) {
    const namespace = keyOf(pair);
    if (!namespace?.startsWith('x-') || !isMap(pair.value) || findPair(pair.value, 'schema')) continue;
    const plugin = pluginForNamespace(namespace);
    const url = plugin && currentSchemaUrl(plugin);
    if (url) {
      insertAfter(doc, pair.value, undefined, 'schema', url);
      changes.push(`${where}added \`schema\` to \`${namespace}\``);
    }
  }
}

/** The editor hint at the top of a file: `# yaml-language-server: $schema=<url>`. */
const LANGUAGE_SERVER = /^(#\s*yaml-language-server:\s*\$schema=)(\S+)/gm;

/**
 * A `schema` on a former schema host, moved to the current one. Returns the
 * same move made in `source` as text, for when it is the only change, so the
 * rest of the file keeps its formatting (undefined when the URL isn't written
 * out as is, e.g. with escapes).
 */
function moveSchema(map: YAMLMap, source: string, changes: string[]): string | undefined {
  const node = findPair(map, 'schema')?.value;
  if (!isScalar(node)) return undefined;
  const from = node.value;
  const moved = movedSchemaUrl(from);
  if (typeof from !== 'string' || !moved) return undefined;
  changes.push(`\`schema\`: \`${from}\` -> \`${moved}\` (the spec's schemas moved)`);
  node.value = moved;
  const [start, end] = node.range ?? [];
  if (start === undefined || end === undefined) return undefined;
  const written = source.slice(start, end);
  if (!written.includes(from)) return undefined;
  return `${source.slice(0, start)}${written.replace(from, moved)}${source.slice(end)}`;
}

export async function fixText(file: string, text: string, options: FixOptions = {}): Promise<FixResult> {
  const kind = options.kind ?? kindFromName(file);

  const changes: string[] = [];
  // A comment is not part of the parsed document, so the editor hint is moved in the text.
  const source = text.replace(LANGUAGE_SERVER, (line, prefix: string, url: string) => {
    const moved = movedSchemaUrl(url);
    if (!moved) return line;
    changes.push(`\`yaml-language-server\` comment: \`${url}\` -> \`${moved}\``);
    return `${prefix}${moved}`;
  });
  const inText = changes.length;

  const doc = parseDocument(source, { prettyErrors: false, uniqueKeys: true, version: '1.2', merge: false });
  if (doc.errors.length) return { text, changes: [], problem: doc.errors[0]!.message };
  const map = doc.contents;
  if (!isMap(map)) return { text, changes: [], problem: 'the file must contain a mapping of fields at the top level' };

  const movedInText = moveSchema(map, source, changes);
  const hostMoves = changes.length;
  if (kind === 'defaults') {
    if (!findPair(map, 'schema')) {
      insertAfter(doc, map, undefined, 'schema', schemaUrl('ifw'));
      changes.push('added `schema`');
    }
    const defaults = findPair(map, 'defaults')?.value;
    if (isMap(defaults)) fixLayer(doc, defaults, changes, 'defaults: ');
  } else {
    // Key spelling: only when the respelled key is a field and isn't there already.
    const known = entryFields();
    for (const pair of map.items) {
      const key = keyOf(pair);
      if (key === undefined || known.includes(key) || key.startsWith('x-')) continue;
      const spelled = normalizeKey(key);
      if (known.includes(spelled) && !findPair(map, spelled)) {
        (pair.key as Scalar).value = spelled;
        changes.push(`renamed \`${key}\` to \`${spelled}\``);
      }
    }
    renameFormer(doc, map, changes);

    if (!findPair(map, 'schema')) {
      insertAfter(doc, map, undefined, 'schema', coreSchemaUrl());
      changes.push('added `schema`');
    }
    if (!findPair(map, 'id')) {
      const pinned = await pinId(options.dir ?? process.cwd(), { offline: options.offline });
      insertAfter(doc, map, 'schema', 'id', pinned.id);
      changes.push(
        pinned.how === 'computed'
          ? `pinned \`id\` ${pinned.id} (computed from the repo, the same value every consumer would compute)`
          : `minted \`id\` ${pinned.id} (${pinned.reason})`,
      );
    }

    fixLayer(doc, map, changes, '');

    const versions = findPair(map, 'versions')?.value;
    if (isMap(versions)) {
      for (const pair of versions.items) {
        const key = pair.key;
        const quoted = quoteNumber(key);
        if (quoted !== undefined) changes.push(`quoted the \`versions\` key "${quoted}"`);
        const label = isScalar(key) ? String(key.value) : '?';
        if (isMap(pair.value)) fixLayer(doc, pair.value, changes, `versions."${label}": `);
      }
    }
  }

  // Only the comment changed (or nothing): keep the text as written.
  if (changes.length === inText) return { text: source, changes };
  // Only the host moved: make the move in the text, so the rest of the file stays as written.
  if (changes.length === hostMoves && movedInText !== undefined) return { text: movedInText, changes };
  return { text: doc.toString({ lineWidth: 0, flowCollectionPadding: false }), changes };
}
