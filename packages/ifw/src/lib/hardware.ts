/**
 * The shared hardware lists: manufacturers (`mfr_`), devices (`dev_`),
 * families (`fam_`) and platforms (`plt_`), one YAML file per record under
 * `registry/` (spec §5). `hosts`, `works_with` devices, `artifacts[].host`,
 * `requires_stock` keys and `install.requires_hardware` resolve against them.
 *
 * A record has a permanent id, a slug that may be renamed (the old slug
 * becomes an alias) and a display name. References inside the registry
 * (`manufacturer`, `variant_of`, `platform`, `platform_options`,
 * `processors[].platform`, `based_on`, `members`,
 * `replaced_by`) may use a slug, alias or id; the loader normalises them to
 * ids. Slugs and aliases are one namespace across devices, families and
 * platforms, except that a device and the platform it is built on may share a
 * slug, and aliases with it (a Daisy Seed is both): the name then names the
 * device. A design never shares its slug with a device.
 * Manufacturers have a namespace of their own, since they are never hosts.
 *
 * The lists are released apart from `ifw`, as one `registry.json` holding every
 * record (registry-install.ts). The loader reads either form.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ErrorObject } from 'ajv';
import { parse } from 'yaml';
import { isMap, type FieldMap } from './diagnostics.js';
import { idPattern } from './id.js';
import { currentRegistryDir, REGISTRY_ASSET, REGISTRY_DIR, VERSION } from './paths.js';
import { HARDWARE_TYPES, movedSchemaUrl, schemaUrl, specValidator, type HardwareType } from './schema.js';
import { worksWith } from './versions.js';

export type { HardwareType } from './schema.js';

/** The directory under `registry/` that holds each type. */
export const TYPE_DIRS: Record<HardwareType, string> = {
  mfr: 'manufacturers',
  dev: 'devices',
  fam: 'families',
  plt: 'platforms',
};

export const TYPE_NAMES: Record<HardwareType, string> = {
  mfr: 'manufacturer',
  dev: 'device',
  fam: 'family',
  plt: 'platform',
};

/** The types an entry may name where a host is expected. */
export const HOST_TYPES: HardwareType[] = ['dev', 'fam', 'plt'];

/** Fields of a record that refer to other records, and the types they may name. */
const REFERENCE_FIELDS: Record<string, HardwareType[] | 'same'> = {
  manufacturer: ['mfr'],
  variant_of: ['dev'],
  platform: ['plt'],
  based_on: ['plt'],
  members: ['dev', 'plt'],
  platform_options: ['plt'],
  succeeds: ['dev'],
  expands: ['dev'],
  made_with: ['mfr'],
  parent: ['mfr'],
  replaced_by: 'same',
};

const ANY_ID = /^(mfr|dev|fam|plt)_[0-9A-HJKMNP-TV-Z]{26}$/;

export interface HardwareRecord {
  type: HardwareType;
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  status: 'active' | 'discontinued' | 'withdrawn';
  /** Path relative to the registry directory, e.g. `devices/korg-nts-1.yaml`. */
  file: string;
  /** The file as written. */
  data: FieldMap;
  /** Reference fields, normalised to ids. Unresolvable references are left out. */
  refs: {
    manufacturer?: string;
    variant_of?: string;
    platform?: string;
    platform_options?: string[];
    processors?: Processor[];
    based_on?: string;
    replaced_by?: string;
    members?: string[];
    succeeds?: string;
    expands?: string[];
    sold_as?: SoldAs[];
    made_with?: string[];
    parent?: string;
  };
}

/** A processor besides a device's main platform; `platform` is an id once normalised. */
export interface Processor {
  role: string;
  platform?: string;
  name?: string;
  count?: number;
}

/** Another name a device is sold under; `device` is an id once normalised. */
export interface SoldAs {
  name: string;
  brand: string;
  device?: string;
  source_url?: string;
}

/** Fields that hold a list of references. */
const LIST_FIELDS = new Set(['members', 'platform_options', 'expands', 'made_with']);

export interface RegistryProblem {
  severity: 'error' | 'warning';
  /** Path relative to the registry directory. */
  file: string;
  message: string;
}

export interface Registry {
  dir: string;
  /** The lists' own version, when the directory gives one (`registry.json` or package.json). */
  version?: string;
  records: HardwareRecord[];
  byId: Map<string, HardwareRecord>;
  /** Slugs and aliases of devices, families and platforms. */
  hostNames: Map<string, HardwareRecord[]>;
  /** Slugs and aliases of manufacturers. */
  mfrNames: Map<string, HardwareRecord[]>;
  problems: RegistryProblem[];
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

function schemaMessage(error: ErrorObject): string {
  const parent = error.parentSchema as Record<string, unknown> | undefined;
  const custom = parent?.errorMessage;
  const where = error.instancePath || '/';
  if (error.keyword === 'unevaluatedProperties' || error.keyword === 'additionalProperties') {
    const params = error.params as Record<string, unknown>;
    return `${where}: unknown field \`${String(params.unevaluatedProperty ?? params.additionalProperty)}\``;
  }
  return `${where}: ${typeof custom === 'string' ? custom : error.message}`;
}

function schemaProblems(type: HardwareType, file: string, data: unknown): RegistryProblem[] {
  const validate = specValidator(type);
  if (validate(data)) return [];
  const errors = validate.errors ?? [];
  // An errorMessage replaces the failures raised beneath it, as in `ifw check`.
  const replaced = errors.filter((e) => typeof (e.parentSchema as Record<string, unknown> | undefined)?.errorMessage === 'string').map((e) => `${e.schemaPath}/`);
  const seen = new Set<string>();
  const out: RegistryProblem[] = [];
  for (const error of errors) {
    if (error.keyword === 'if' || replaced.some((prefix) => error.schemaPath.startsWith(prefix))) continue;
    const unknownKey = error.keyword === 'unevaluatedProperties' || error.keyword === 'additionalProperties';
    const message = schemaMessage(error);
    if (seen.has(message)) continue;
    seen.add(message);
    out.push({ severity: unknownKey ? 'warning' : 'error', file, message });
  }
  return out;
}

function addName(map: Map<string, HardwareRecord[]>, name: string, record: HardwareRecord): void {
  const list = map.get(name) ?? [];
  if (!list.includes(record)) list.push(record);
  map.set(name, list);
}

/** A record as found: its data, or why it can't be read. */
interface RecordSource {
  type: HardwareType;
  /** Path relative to the registry directory; for a release, where the record's file is in ifw-core. */
  file: string;
  read(): unknown;
}

function readJson(path: string): FieldMap {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isMap(value)) throw new Error('not a JSON object');
  return value;
}

/** Every record in a release's `registry.json`. */
function releasedRecords(lists: FieldMap): RecordSource[] {
  return HARDWARE_TYPES.flatMap((type) => {
    const records = lists[TYPE_DIRS[type]];
    return (Array.isArray(records) ? records : []).map((data: unknown, i) => ({
      type,
      file: `${TYPE_DIRS[type]}/${isMap(data) && typeof data.slug === 'string' ? data.slug : i}.yaml`,
      read: () => data,
    }));
  });
}

/** Every record file in a registry directory. */
function recordFiles(dir: string): RecordSource[] {
  return HARDWARE_TYPES.flatMap((type) => {
    const typeDir = join(dir, TYPE_DIRS[type]);
    if (!existsSync(typeDir)) return [];
    return readdirSync(typeDir)
      .filter((name) => /\.ya?ml$/.test(name))
      .sort()
      .map((name) => ({
        type,
        file: `${TYPE_DIRS[type]}/${name}`,
        read: () => parse(readFileSync(join(typeDir, name), 'utf8'), { version: '1.2', maxAliasCount: 100 }) as unknown,
      }));
  });
}

/**
 * Read a registry directory: a `registry.json` (a release of the lists), or
 * one YAML file per record. Problems are collected, never thrown.
 */
export function loadRegistry(dir = REGISTRY_DIR, ifwVersion = VERSION): Registry {
  const registry: Registry = { dir, records: [], byId: new Map(), hostNames: new Map(), mfrNames: new Map(), problems: [] };
  const problem = (file: string, message: string, severity: RegistryProblem['severity'] = 'error') =>
    registry.problems.push({ severity, file, message });
  if (!existsSync(dir)) return registry;

  const released = existsSync(join(dir, REGISTRY_ASSET));
  const about = released ? REGISTRY_ASSET : 'package.json';
  let info: FieldMap = {};
  try {
    if (existsSync(join(dir, about))) info = readJson(join(dir, about));
  } catch (error) {
    problem(about, `does not parse as JSON: ${(error as Error).message}`);
  }
  if (typeof info.version === 'string') registry.version = info.version;
  // Only for a release: in a checkout, the range may name the `ifw` version about to be released.
  if (released && info.ifw !== undefined && !worksWith(String(info.ifw), ifwVersion)) {
    problem(about, `these lists need ifw ${String(info.ifw)}, and this is ifw ${ifwVersion}, which may misread them`);
  }

  for (const { type, file, read } of released ? releasedRecords(info) : recordFiles(dir)) {
    let data: unknown;
    try {
      data = read();
    } catch (error) {
      problem(file, `does not parse as YAML: ${(error as Error).message}`);
      continue;
    }
    if (!isMap(data)) {
      problem(file, 'is not a YAML mapping');
      continue;
    }
    // A record copied from a release that used a former schema host still counts.
    const moved = movedSchemaUrl(data.schema);
    if (moved) data.schema = moved;
    if (data.schema !== schemaUrl(type)) {
      problem(file, `\`schema\` must be \`${schemaUrl(type)}\`: files in ${TYPE_DIRS[type]}/ are ${TYPE_NAMES[type]} records`);
    }
    registry.problems.push(...schemaProblems(type, file, data));
    if (typeof data.id !== 'string' || !idPattern(type).test(data.id) || typeof data.slug !== 'string') continue;
    if (basename(file).replace(/\.ya?ml$/, '') !== data.slug) problem(file, `the file name must be the slug: \`${data.slug}.yaml\``);
    const status = data.status === 'discontinued' || data.status === 'withdrawn' ? data.status : 'active';
    const record: HardwareRecord = {
      type,
      id: data.id,
      slug: data.slug,
      name: typeof data.name === 'string' ? data.name : data.slug,
      aliases: strings(data.aliases),
      status,
      file,
      data,
      refs: {},
    };
    const other = registry.byId.get(record.id);
    if (other) {
      problem(file, `the id \`${record.id}\` is already used by ${other.file}; ids are never shared or reused`);
      continue;
    }
    registry.byId.set(record.id, record);
    registry.records.push(record);
    const names = type === 'mfr' ? registry.mfrNames : registry.hostNames;
    for (const key of [record.slug, ...record.aliases]) addName(names, key, record);
  }

  checkNames(registry, problem);
  for (const record of registry.records) normaliseRefs(registry, record, problem);
  checkChains(registry, problem);
  checkSeries(registry, problem);
  checkConsistency(registry, problem);
  checkSoldAs(registry, problem);
  return registry;
}

/** A platform's place in the stack: `based_on` points to a lower layer (an SoC may sit on another SoC). */
const LAYER: Record<string, number> = { soc: 0, module: 1, board: 2, design: 3 };

/** Rules across records that the schemas can't express. */
function checkConsistency(registry: Registry, problem: (file: string, message: string) => void): void {
  const get = (id: string | undefined) => (id ? registry.byId.get(id) : undefined);
  const names = new Map<string, HardwareRecord>();
  for (const record of registry.records) {
    // based_on goes down the stack: a module or board to its SoC, a design to its board.
    const base = get(record.refs.based_on);
    if (record.type === 'plt' && base) {
      const own = LAYER[String(record.data.kind)];
      const below = LAYER[String(base.data.kind)];
      if (own !== undefined && below !== undefined && !(below < own || (own === 0 && below === 0))) {
        problem(record.file, `\`based_on\`: a ${record.data.kind} can't be built on a ${base.data.kind} (\`${base.slug}\`); \`based_on\` points to a lower layer`);
      }
    }
    // A variant is the same maker's product; the same product under another brand goes in `sold_as`.
    const original = get(record.refs.variant_of);
    if (original && original.refs.manufacturer !== record.refs.manufacturer) {
      problem(record.file, `\`variant_of\`: \`${original.slug}\` is another maker's device; if it is the same product under another brand, list it in \`sold_as\` on the main device`);
    }
    // Two records of a type (devices: of one maker) with the same name are almost always one product twice.
    const key = `${record.type}|${record.type === 'dev' ? record.refs.manufacturer : ''}|${record.name.toLowerCase()}`;
    const twin = names.get(key);
    if (twin && record.status !== 'withdrawn' && !record.refs.replaced_by) {
      problem(record.file, `has the same name as ${twin.file} (\`${record.name}\`); if they are one product, merge them with \`replaced_by\``);
    } else if (!twin) names.set(key, record);
    // Nothing points at a withdrawn record.
    const refs = [
      record.refs.manufacturer, record.refs.variant_of, record.refs.platform, record.refs.based_on, record.refs.succeeds,
      record.refs.parent, ...(record.refs.sold_as ?? []).map((s) => s.device), ...(record.refs.members ?? []), ...(record.refs.platform_options ?? []),
      ...(record.refs.expands ?? []), ...(record.refs.made_with ?? []), ...(record.refs.processors ?? []).map((p) => p.platform),
    ];
    for (const target of refs.map(get)) {
      if (target?.status === 'withdrawn') problem(record.file, `names \`${target.slug}\`, which is withdrawn`);
    }
  }
}

/** Lowercase letters and digits only, to compare names however they are punctuated. */
const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const soldAsLabel = (s: SoldAs): string => `${s.brand} ${s.name}`;

/** `sold_as`: each name is listed once, on one main device, and points at its own record when it has one. */
function checkSoldAs(registry: Registry, problem: (file: string, message: string) => void): void {
  const makerOf = (r: HardwareRecord) => (r.refs.manufacturer ? registry.byId.get(r.refs.manufacturer) : undefined);
  const isMaker = (r: HardwareRecord, brand: string) => {
    const maker = makerOf(r);
    return !!maker && [maker.name, maker.slug, ...maker.aliases].some((n) => squash(n) === squash(brand));
  };
  // The devices a `sold_as` name could have as its own record. Merged and withdrawn records don't count.
  const devices = registry.records.filter((r) => r.type === 'dev' && r.status !== 'withdrawn' && !r.refs.replaced_by);
  const listed = new Map<string, string>();
  for (const record of registry.records) {
    for (const s of record.refs.sold_as ?? []) {
      const label = soldAsLabel(s);
      const first = listed.get(squash(label));
      if (first) problem(record.file, `\`sold_as\`: \`${label}\` is already listed in ${first}`);
      else listed.set(squash(label), record.file);
      const target = s.device ? registry.byId.get(s.device) : undefined;
      if (target) {
        if (target === record) problem(record.file, `\`sold_as\`: \`${label}\` names the record itself`);
        else if (!isMaker(target, s.brand)) problem(record.file, `\`sold_as\`: \`${label}\` points at \`${target.slug}\`, which is not by ${s.brand}`);
        if (target !== record && target.refs.sold_as) problem(target.file, `has \`sold_as\`, but ${record.file} lists it as another name; keep \`sold_as\` on the main device only`);
        continue;
      }
      const own = devices.find((d) => squash(d.name) === squash(label) || (squash(d.name) === squash(s.name) && isMaker(d, s.brand)));
      if (own) problem(record.file, `\`sold_as\`: \`${label}\` has its own record; set \`device: ${own.slug}\``);
    }
  }
}

/** The device that lists `record` in its `sold_as`, when there is one. */
export function mainDeviceOf(record: HardwareRecord, reg = registry()): HardwareRecord | undefined {
  return reg.records.find((r) => r.refs.sold_as?.some((s) => s.device === record.id));
}

/**
 * The device sold under the name `ref` spells (`other-brand-synth`), when that
 * name has no record of its own. For messages only: it never resolves, since
 * an entry for the main device may not run on the rebrand.
 */
export function soldUnder(ref: string, reg = registry()): { record: HardwareRecord; label: string } | undefined {
  for (const record of reg.records) {
    if (record.status === 'withdrawn' || record.refs.replaced_by) continue;
    const match = record.refs.sold_as?.find((s) => !s.device && squash(soldAsLabel(s)) === squash(ref));
    if (match) return { record, label: soldAsLabel(match) };
  }
  return undefined;
}

/** A manufacturer's devices spell each `series` one way: `Pocket Operator`, not also `pocket operator` or `Pocket-Operator`. */
function checkSeries(registry: Registry, problem: (file: string, message: string) => void): void {
  const seen = new Map<string, { spelling: string; file: string }>();
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  for (const record of registry.records) {
    const series = record.data.series;
    if (record.type !== 'dev' || typeof series !== 'string') continue;
    const k = `${record.refs.manufacturer ?? ''}|${key(series)}`;
    const first = seen.get(k);
    if (!first) seen.set(k, { spelling: series, file: record.file });
    else if (first.spelling !== series) problem(record.file, `\`series\` is spelled \`${series}\` here but \`${first.spelling}\` in ${first.file}`);
  }
}

/** A dev and the plt it is built on may share a slug; nothing else may share a slug or alias. */
function checkNames(registry: Registry, problem: (file: string, message: string) => void): void {
  for (const [names, scope] of [
    [registry.hostNames, 'devices, families and platforms'],
    [registry.mfrNames, 'manufacturers'],
  ] as const) {
    for (const [name, records] of names) {
      if (records.length < 2) continue;
      if (isPairedSlug(registry, name, records)) continue;
      const files = records.map((r) => r.file).join(', ');
      const design = records.find((r) => r.type === 'plt' && r.data.kind === 'design');
      if (design && records.some((r) => r.type === 'dev')) {
        problem(records[1]!.file, `\`${name}\` names a device and a design (${files}); the design keeps the name, since it covers every device built to it, so give the device its own slug`);
      } else {
        problem(records[1]!.file, `\`${name}\` names more than one record (${files}); slugs and aliases are unique across ${scope}`);
      }
    }
  }
}

/**
 * True when `records` are one device and the platform it is built on, both
 * named `name` (by slug or alias) and sharing their slug. A design never
 * pairs: its name must reach the design, which covers every build of it.
 */
function isPairedSlug(registry: Registry, name: string, records: HardwareRecord[]): boolean {
  if (records.length !== 2) return false;
  const dev = records.find((r) => r.type === 'dev');
  const plt = records.find((r) => r.type === 'plt');
  if (!dev || !plt || dev.slug !== plt.slug || plt.data.kind === 'design') return false;
  const platform = dev.data.platform;
  return platform === plt.id || platform === plt.slug || (typeof platform === 'string' && plt.aliases.includes(platform));
}

/** Find a record by slug, alias or id among `types`, without following `replaced_by`. */
function find(registry: Registry, ref: string, types: HardwareType[]): { record?: HardwareRecord; via?: 'id' | 'slug' | 'alias'; elsewhere?: HardwareRecord } {
  if (ANY_ID.test(ref)) {
    const record = registry.byId.get(ref);
    if (!record) return {};
    return types.includes(record.type) ? { record, via: 'id' } : { elsewhere: record };
  }
  const candidates = [...(registry.hostNames.get(ref) ?? []), ...(registry.mfrNames.get(ref) ?? [])];
  const allowed = candidates.filter((r) => types.includes(r.type));
  // The device wins a slug it shares with its platform.
  const record = allowed.find((r) => r.type === 'dev') ?? allowed[0];
  if (record) return { record, via: record.slug === ref ? 'slug' : 'alias' };
  return candidates.length ? { elsewhere: candidates[0] } : {};
}

function normaliseRefs(registry: Registry, record: HardwareRecord, problem: (file: string, message: string) => void): void {
  for (const [field, allowed] of Object.entries(REFERENCE_FIELDS)) {
    const value = record.data[field];
    if (value === undefined) continue;
    const types = allowed === 'same' ? [record.type] : allowed;
    const resolveOne = (ref: unknown): string | undefined => {
      if (typeof ref !== 'string') return undefined;
      const found = find(registry, ref, types);
      if (found.record) return found.record.id;
      const wanted = types.map((t) => TYPE_NAMES[t]).join(' or ');
      if (found.elsewhere) problem(record.file, `\`${field}\`: \`${ref}\` is a ${TYPE_NAMES[found.elsewhere.type]} (${found.elsewhere.file}), not a ${wanted}`);
      else problem(record.file, `\`${field}\`: \`${ref}\` is not a ${wanted} in the registry`);
      return undefined;
    };
    if (LIST_FIELDS.has(field)) {
      const ids = strings(value).map(resolveOne).filter((id): id is string => !!id);
      const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
      if (twice.length) problem(record.file, `\`${field}\` names ${registry.byId.get(twice[0]!)!.slug} more than once`);
      (record.refs as Record<string, string[]>)[field] = [...new Set(ids)];
    } else {
      const id = resolveOne(value);
      if (id === record.id) problem(record.file, `\`${field}\` names the record itself`);
      else if (id) (record.refs as Record<string, string>)[field] = id;
    }
  }
  normaliseProcessors(registry, record, problem);
  normaliseSoldAs(registry, record, problem);
}

/** `sold_as`: brand and model as text, with `device` only when that name has a record. */
function normaliseSoldAs(registry: Registry, record: HardwareRecord, problem: (file: string, message: string) => void): void {
  if (record.type !== 'dev' || !Array.isArray(record.data.sold_as)) return;
  const out: SoldAs[] = [];
  record.data.sold_as.forEach((item: unknown, i: number) => {
    if (!isMap(item) || typeof item.name !== 'string' || typeof item.brand !== 'string') return;
    const { device, ...rest } = item;
    const soldAs = { ...rest } as unknown as SoldAs;
    if (typeof device === 'string') {
      const found = find(registry, device, ['dev']);
      if (!found.record) {
        // Left out, so the entry isn't also reported as missing its `device`.
        problem(record.file, `\`sold_as[${i}].device\`: \`${device}\` is not a device in the registry`);
        return;
      }
      soldAs.device = found.record.id;
    }
    out.push(soldAs);
  });
  record.refs.sold_as = out;
}

/** `processors`: each names a platform record or a chip by text; `main` only when the device has no platform. */
function normaliseProcessors(registry: Registry, record: HardwareRecord, problem: (file: string, message: string) => void): void {
  if (!Array.isArray(record.data.processors)) return;
  const out: Processor[] = [];
  record.data.processors.forEach((item: unknown, i: number) => {
    if (!isMap(item) || typeof item.role !== 'string') return;
    const processor: Processor = { role: item.role };
    if (typeof item.platform === 'string') {
      const found = find(registry, item.platform, ['plt']);
      if (found.record) processor.platform = found.record.id;
      else problem(record.file, `\`processors[${i}].platform\`: \`${item.platform}\` is not a platform in the registry`);
    }
    if (typeof item.name === 'string') processor.name = item.name;
    if (typeof item.count === 'number') processor.count = item.count;
    out.push(processor);
  });
  const mains = out.filter((p) => p.role === 'main');
  const hasPlatform = record.data.platform !== undefined || record.data.platform_options !== undefined;
  if (mains.length && hasPlatform) problem(record.file, '`processors` has a `main` processor, but `platform` already names it');
  if (mains.length > 1) problem(record.file, '`processors` has more than one `main` processor; use `count`');
  record.refs.processors = out;
}

/** `variant_of`, `based_on`, `replaced_by`, `succeeds` and `parent` must not loop. */
function checkChains(registry: Registry, problem: (file: string, message: string) => void): void {
  for (const field of ['variant_of', 'based_on', 'replaced_by', 'succeeds', 'parent'] as const) {
    const reported = new Set<string>();
    for (const start of registry.records) {
      const seen: HardwareRecord[] = [];
      let current: HardwareRecord | undefined = start;
      while (current) {
        if (seen.includes(current)) {
          const loop = seen.slice(seen.indexOf(current));
          const key = loop.map((r) => r.id).sort().join();
          if (!reported.has(key)) {
            reported.add(key);
            problem(current.file, `\`${field}\` loops: ${[...loop, current].map((r) => r.slug).join(' → ')}`);
          }
          break;
        }
        seen.push(current);
        const next: string | undefined = current.refs[field];
        current = next ? registry.byId.get(next) : undefined;
      }
    }
  }
}

let cached: Registry | undefined;

/** The registry `ifw` checks against (paths.ts, `currentRegistryDir`). */
export function registry(): Registry {
  cached ??= loadRegistry(currentRegistryDir());
  return cached;
}

export const registrySeeded = (reg = registry()): boolean => reg.records.length > 0;

export type Resolution =
  | {
      ok: true;
      record: HardwareRecord;
      via: 'id' | 'slug' | 'alias';
      /** Set when the reference named a record that was merged into `record`. */
      replaced?: HardwareRecord;
    }
  | {
      ok: false;
      /** `unknown`: nothing has this name. `type`: a record of a type not allowed here. `loop`: a `replaced_by` chain that never ends. */
      reason: 'unknown' | 'type' | 'loop';
      record?: HardwareRecord;
      suggestions: string[];
    };

/** Resolve a reference from an entry: by id, slug or alias, following `replaced_by`. */
export function resolveHardware(ref: string, types: HardwareType[] = HOST_TYPES, reg = registry()): Resolution {
  const found = find(reg, ref, types);
  if (!found.record) {
    return found.elsewhere
      ? { ok: false, reason: 'type', record: found.elsewhere, suggestions: [] }
      : { ok: false, reason: 'unknown', suggestions: suggestHardware(ref, types, reg) };
  }
  let record = found.record;
  const visited = new Set<string>([record.id]);
  while (record.refs.replaced_by) {
    const next = reg.byId.get(record.refs.replaced_by);
    if (!next || visited.has(next.id)) return { ok: false, reason: 'loop', record: found.record, suggestions: [] };
    visited.add(next.id);
    record = next;
  }
  return record === found.record
    ? { ok: true, record, via: found.via! }
    : { ok: true, record, via: found.via!, replaced: found.record };
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

/** Up to three slugs close to `ref`: near misses first, then names that contain it or that it contains. */
export function suggestHardware(ref: string, types: HardwareType[] = HOST_TYPES, reg = registry()): string[] {
  const query = ref.toLowerCase();
  const scored: { slug: string; score: number }[] = [];
  for (const record of reg.records) {
    if (!types.includes(record.type) || record.status === 'withdrawn' || record.refs.replaced_by) continue;
    let best = Infinity;
    for (const name of [record.slug, ...record.aliases]) {
      const d = distance(query, name);
      if (d <= Math.max(2, Math.floor(name.length / 4))) best = Math.min(best, d);
      else if (squash(name) === squash(query)) best = Math.min(best, 1);
      else if (query.length >= 3 && (name.includes(query) || query.includes(name))) best = Math.min(best, 10 + Math.abs(name.length - query.length));
    }
    if (best < Infinity && !scored.some((s) => s.slug === record.slug)) scored.push({ slug: record.slug, score: best });
  }
  return scored.sort((a, b) => a.score - b.score || a.slug.localeCompare(b.slug)).slice(0, 3).map((s) => s.slug);
}

/** Records whose slug, alias, name, id or `sold_as` name contains `query`, or whose manufacturer's or platform's does. */
export function searchHardware(query = '', types: HardwareType[] = HARDWARE_TYPES, reg = registry()): HardwareRecord[] {
  const q = query.toLowerCase();
  const matches = (record: HardwareRecord | undefined): boolean =>
    !!record && [record.slug, record.name, record.id, ...record.aliases, ...(record.refs.sold_as ?? []).map(soldAsLabel)].some((s) => s.toLowerCase().includes(q));
  return reg.records.filter(
    (record) =>
      types.includes(record.type) &&
      (!q ||
        matches(record) ||
        (record.refs.manufacturer !== undefined && matches(reg.byId.get(record.refs.manufacturer))) ||
        (record.refs.platform !== undefined && matches(reg.byId.get(record.refs.platform)))),
  );
}

/**
 * The devices a host reference covers (spec §5): a device covers only
 * itself, not the same product under another brand (`sold_as`); a family covers what its members cover; a platform of kind `design` covers
 * every device built to it; any other platform covers only the device that
 * is the platform itself (the Daisy Seed you buy), not the products built
 * around it. Sorted by slug.
 */
export function devicesCovered(record: HardwareRecord, reg = registry()): HardwareRecord[] {
  const out = new Set<HardwareRecord>();
  const visit = (r: HardwareRecord | undefined, seen: Set<string>) => {
    if (!r || seen.has(r.id)) return;
    seen.add(r.id);
    if (r.type === 'dev') out.add(r);
    else if (r.type === 'fam') for (const id of r.refs.members ?? []) visit(reg.byId.get(id), seen);
    else if (r.type === 'plt') {
      const design = r.data.kind === 'design';
      for (const d of reg.records) {
        if (d.type !== 'dev') continue;
        // A design covers devices built to it, including those that may be built to it (platform_options).
        if (design && (d.refs.platform === r.id || d.refs.platform_options?.includes(r.id))) out.add(d);
        else if (!design && d.refs.platform === r.id && d.slug === r.slug) out.add(d);
      }
    }
  };
  visit(record, new Set());
  return [...out].sort((a, b) => a.slug.localeCompare(b.slug));
}

/**
 * For each short-form host (a bare reference, no `tested` rows) that another
 * listed host already covers, the reference that covers it. A device listed
 * alongside its family, or a build listed alongside its design, adds nothing.
 * A family that `hostScopeProblem` flags for this `firmwareType` covers
 * nothing here: the device is the host to keep.
 */
export function redundantHosts(hosts: unknown[], firmwareType?: unknown, reg = registry()): Map<number, string> {
  const out = new Map<number, string>();
  const refs = hosts.map((h) => (typeof h === 'string' ? h : isMap(h) && typeof h.device === 'string' ? h.device : undefined));
  const covers = refs.map((ref) => {
    if (!ref || hostScopeProblem(ref, firmwareType, reg)) return undefined;
    const r = resolveHardware(ref, HOST_TYPES, reg);
    return r.ok && r.record.type !== 'dev' ? new Set(devicesCovered(r.record, reg).map((d) => d.id)) : undefined;
  });
  hosts.forEach((host, i) => {
    if (typeof host !== 'string') return;
    const r = resolveHardware(host, HOST_TYPES, reg);
    if (!r.ok || r.record.type !== 'dev') return;
    const j = covers.findIndex((set, k) => k !== i && set?.has(r.record.id));
    if (j !== -1) out.set(i, refs[j]!);
  });
  return out;
}

/** Firmware types that replace or underlie the system firmware, so they need a host that runs the same firmware. */
const SYSTEM_FIRMWARE_TYPES = ['full-replacement', 'framework'];

/**
 * A `hosts` reference that names a family whose members share less than the
 * entry needs: a full replacement or framework listed for a family that only
 * shares plugins or ROMs. Undefined when there is nothing to say.
 */
export function hostScopeProblem(ref: string, firmwareType: unknown, reg = registry()): string | undefined {
  if (typeof firmwareType !== 'string' || !SYSTEM_FIRMWARE_TYPES.includes(firmwareType)) return undefined;
  const result = resolveHardware(ref, HOST_TYPES, reg);
  if (!result.ok || result.record.type !== 'fam') return undefined;
  const scope = result.record.data.scope;
  if (scope === 'firmware' || typeof scope !== 'string') return undefined;
  const what = scope === 'plugin' ? 'plugins that the stock firmware loads' : 'ROMs and programs';
  return `\`${ref}\` is a family whose members share ${what}, not system firmware, so a \`${firmwareType}\` doesn't run on all of them. List the devices or platforms it was built for`;
}

/** The families a device or platform belongs to (membership is listed on the family). */
export function familiesOf(record: HardwareRecord, reg = registry()): HardwareRecord[] {
  return reg.records.filter((r) => r.type === 'fam' && r.refs.members?.includes(record.id));
}

/**
 * The machine-readable lists, grouped by type, with every reference
 * normalised to an id and each device's and platform's families added.
 */
export function hardwareIndex(reg = registry()): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const type of HARDWARE_TYPES) {
    out[TYPE_DIRS[type]] = reg.records
      .filter((r) => r.type === type)
      .map((record) => {
        const { schema: _schema, ...data } = record.data;
        const entry: Record<string, unknown> = { ...data, ...record.refs };
        if (type === 'dev' || type === 'plt') {
          const families = familiesOf(record, reg).map((f) => f.id);
          if (families.length) entry.families = families;
        }
        // What naming this record in `hosts` covers (spec §5).
        if (type === 'fam' || type === 'plt') entry.covers = devicesCovered(record, reg).map((d) => d.id);
        return entry;
      });
  }
  return out;
}

/** One place in an `info.yaml` layer that names hardware. */
export interface HardwareSite {
  /** JSON pointer of the value; for a map key, of the map holding it. */
  pointer: string;
  /** Set when the reference is a map key (`requires_stock`), not a value. */
  key?: string;
  ref: string;
  /** The field, for messages: `hosts`, `works_with`, `artifacts[].host`… */
  field: string;
  types: HardwareType[];
}

const isRecord = (value: unknown): value is FieldMap => isMap(value);
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * Every hardware reference in one layer of an entry: the file itself, a
 * `versions` override or `.ifw.yaml` defaults. `base` is the layer's pointer.
 */
export function hardwareSites(layer: FieldMap, base = ''): HardwareSite[] {
  const out: HardwareSite[] = [];
  const add = (pointer: string, ref: unknown, field: string, types: HardwareType[] = HOST_TYPES) => {
    if (typeof ref === 'string') out.push({ pointer, ref, field, types });
  };
  const requiresHardware = (install: unknown, pointer: string, field: string) => {
    if (!isRecord(install)) return;
    asList(install.requires_hardware).forEach((ref, i) => add(`${pointer}/requires_hardware/${i}`, ref, field, ['dev']));
  };

  asList(layer.hosts).forEach((host, i) => {
    if (isRecord(host)) add(`${base}/hosts/${i}/device`, host.device, 'hosts');
    else add(`${base}/hosts/${i}`, host, 'hosts');
  });
  asList(layer.works_with).forEach((item, i) => {
    if (isRecord(item)) add(`${base}/works_with/${i}/device`, item.device, 'works_with');
  });
  requiresHardware(layer.install, `${base}/install`, 'install.requires_hardware');
  asList(layer.artifacts).forEach((artifact, i) => {
    if (!isRecord(artifact)) return;
    const pointer = `${base}/artifacts/${i}`;
    if (Array.isArray(artifact.host)) artifact.host.forEach((ref, j) => add(`${pointer}/host/${j}`, ref, 'artifacts[].host'));
    else add(`${pointer}/host`, artifact.host, 'artifacts[].host');
    if (isRecord(artifact.requires_stock)) {
      for (const key of Object.keys(artifact.requires_stock)) {
        out.push({ pointer: `${pointer}/requires_stock`, key, ref: key, field: 'artifacts[].requires_stock', types: HOST_TYPES });
      }
    }
    requiresHardware(artifact.install, `${pointer}/install`, 'install.requires_hardware');
    asList(artifact.parts).forEach((part, j) => {
      if (isRecord(part)) requiresHardware(part.install, `${pointer}/parts/${j}/install`, 'install.requires_hardware');
    });
  });
  return out;
}

export interface HardwareFinding {
  severity: 'error' | 'warning' | 'info';
  message: string;
  /** The reference `ifw fix` writes instead, when there is one right answer. */
  replacement?: string;
  /** True when nothing in the lists has this name, so newer lists might. */
  unknown?: true;
}

const list = (refs: string[]): string => refs.map((r) => `\`${r}\``).join(', ');

/** What to say about one reference, or nothing when it names a current record by slug or id. */
export function checkHardwareRef(ref: string, types: HardwareType[] = HOST_TYPES, reg = registry()): HardwareFinding | undefined {
  const result = resolveHardware(ref, types, reg);
  const wanted = types.map((t) => TYPE_NAMES[t]);
  const wantedText = wanted.length > 1 ? `${wanted.slice(0, -1).join(', ')} or ${wanted.at(-1)}` : wanted[0];
  if (!result.ok) {
    if (result.reason === 'type') {
      const what = TYPE_NAMES[result.record!.type];
      return { severity: 'error', message: `\`${ref}\` is a ${what} (${result.record!.name}), not a ${wantedText}` };
    }
    if (result.reason === 'loop') return { severity: 'error', message: `\`${ref}\` can't be resolved: its \`replaced_by\` chain loops in the shared hardware lists` };
    const brand = types.includes('dev') ? soldUnder(ref, reg) : undefined;
    if (brand) {
      return {
        severity: 'error',
        message: `\`${ref}\` has no record of its own: the ${brand.label} is another name for \`${brand.record.slug}\` (${brand.record.name}). Name \`${brand.record.slug}\` if that is what you built and tested for; if you support the ${brand.label} separately, open an issue on the spec repo to add it`,
      };
    }
    const near = result.suggestions.length ? ` Did you mean ${list(result.suggestions)}?` : '';
    return {
      severity: 'error',
      message: `\`${ref}\` is not in the shared hardware lists.${near} \`ifw hardware <name>\` searches them; to add hardware, open an issue on the spec repo`,
      unknown: true,
    };
  }
  const written = ANY_ID.test(ref) ? (r: HardwareRecord) => r.id : (r: HardwareRecord) => r.slug;
  if (result.replaced) {
    return {
      severity: 'warning',
      message: `\`${ref}\` (${result.replaced.name}) was merged into \`${result.record.slug}\` (${result.record.name}); use that`,
      replacement: written(result.record),
    };
  }
  if (result.record.status === 'withdrawn') {
    return { severity: 'warning', message: `\`${ref}\` was withdrawn from the shared hardware lists${result.record.data.notes ? `: ${String(result.record.data.notes)}` : ''}` };
  }
  if (result.via === 'alias') {
    return {
      severity: 'info',
      message: `\`${ref}\` is another name for \`${result.record.slug}\` (${result.record.name}); \`ifw fix\` writes the slug`,
      replacement: result.record.slug,
    };
  }
  return undefined;
}
