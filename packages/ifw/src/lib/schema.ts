/**
 * The spec's JSON Schemas (info, .ifw.yaml and the hardware list records), and the Ajv setup
 * shared with extension schemas. The schema files are the source of truth for
 * structure; nothing here knows field names.
 */
import { readFileSync } from 'node:fs';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { SCHEMAS_DIR } from './paths.js';

export type JsonSchema = Record<string, unknown>;

// ajv-formats is CommonJS with both `module.exports` and `exports.default`.
const addFormats = ((addFormatsModule as unknown as { default?: unknown }).default ??
  addFormatsModule) as (ajv: Ajv2020) => void;

/** Keywords `ifw` reads from a schema; other validators ignore them (schemas/README.md). */
export const IFW_KEYWORDS = ['errorMessage', 'severity', 'vocabulary', 'formerFields'];

/** The schemas of files an author writes, which `ifw check` reads. */
export type SpecFile = 'info' | 'ifw';
export const SPEC_FILES: SpecFile[] = ['info', 'ifw'];

/** The four record types of the shared hardware lists, by id prefix. */
export type HardwareType = 'mfr' | 'dev' | 'fam' | 'plt';
export const HARDWARE_TYPES: HardwareType[] = ['mfr', 'dev', 'fam', 'plt'];

/** Every schema in schemas/: the spec files, the hardware records and their shared `hardware` definitions. */
export type SchemaName = SpecFile | HardwareType | 'hardware';
export const SCHEMA_NAMES: SchemaName[] = [...SPEC_FILES, 'hardware', ...HARDWARE_TYPES];

const loaded = new Map<SchemaName, JsonSchema>();

export function loadSpecSchema(name: SchemaName): JsonSchema {
  let schema = loaded.get(name);
  if (!schema) {
    schema = JSON.parse(readFileSync(`${SCHEMAS_DIR}${name}/v1.json`, 'utf8')) as JsonSchema;
    loaded.set(name, schema);
  }
  return schema;
}

export const loadCoreSchema = (): JsonSchema => loadSpecSchema('info');

export function schemaUrl(name: SchemaName): string {
  return String(loadSpecSchema(name).$id);
}

/** The URL every entry names in `schema`. The major version is part of it. */
export const coreSchemaUrl = (): string => schemaUrl('info');

/**
 * Hosts the spec's schema URLs used before the current one. A URL on one of
 * these is read as the same schema at the current host, with an info that
 * `ifw fix` moves it. `instrument-firmware.example` is the placeholder used
 * before the schema site existed; files written by `ifw` 0.1.x carry it. A
 * host stays here for the whole major version, so files in the wild keep
 * working. The current host comes from the schemas' `$id`s, and
 * `pnpm schema-host` changes it (scripts/set-schema-host.ts).
 */
export const FORMER_SCHEMA_HOSTS: readonly string[] = ['instrument-firmware.example'];

const HOST = /^https:\/\/([^/]+)(\/.*)$/;

/** The host the spec's schemas are published at, from the core schema's `$id`. */
export const schemaHost = (): string => HOST.exec(coreSchemaUrl())?.[1] ?? '';

/**
 * A URL on a former schema host, at the current host instead
 * (`https://instrument-firmware.example/info/v1.json` -> `https://<host>/info/v1.json`).
 * Undefined for anything else, including a URL already at the current host.
 */
export function movedSchemaUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const match = HOST.exec(url);
  const host = schemaHost();
  if (!match || match[1] === host || !FORMER_SCHEMA_HOSTS.includes(match[1]!)) return undefined;
  return `https://${host}${match[2]}`;
}

/** `v1`, from a schema URL that ends in `/v1.json`. */
export function schemaVersion(url: string): string {
  return /\/(v\d+)\.json$/.exec(url)?.[1] ?? 'unversioned';
}

export const coreSchemaVersion = (): string => schemaVersion(coreSchemaUrl());

/** Which spec file a `schema` value names, if any. A former host counts. */
export function specFileFor(url: unknown): SpecFile | undefined {
  const current = movedSchemaUrl(url) ?? url;
  return SPEC_FILES.find((name) => current === schemaUrl(name));
}

/** True for a URL of this spec in any major version, which marks a file as ours (spec §4.1). A former host counts. */
export function isSpecUrl(url: unknown, name: SpecFile): boolean {
  const base = schemaUrl(name).replace(/v\d+\.json$/, '');
  const current = movedSchemaUrl(url) ?? url;
  return typeof current === 'string' && current.startsWith(base) && /\/v\d+\.json$/.test(current);
}

const defsOf = (name: SpecFile): Record<string, JsonSchema> =>
  (loadSpecSchema(name).$defs ?? {}) as Record<string, JsonSchema>;

/** Top-level fields an entry may set: the file's own, then the overridable ones. */
export function entryFields(): string[] {
  const own = Object.keys((loadCoreSchema().properties ?? {}) as Record<string, unknown>);
  const overridable = Object.keys((defsOf('info').overridable?.properties ?? {}) as Record<string, unknown>);
  return [...new Set([...own, ...overridable])];
}

/** The schema of one `$defs` entry of the core schema, by name. */
export const coreDef = (name: string): JsonSchema | undefined => defsOf('info')[name];

/**
 * `strict: false` when validating documents, because extension schemas come
 * from other sites and may use keywords this version does not know.
 * `strict: true` is for `ifw plugins check`, where the author of a schema
 * wants typos in keywords reported. strictRequired and strictTypes stay off:
 * they are Ajv-only lints that reject ordinary 2020-12 patterns.
 */
export function createAjv(options: { strict?: boolean } = {}): Ajv2020 {
  const ajv = new Ajv2020({
    allErrors: true,
    verbose: true,
    strict: options.strict ?? false,
    strictRequired: false,
    strictTypes: false,
    allowUnionTypes: true,
  });
  addFormats(ajv);
  if (options.strict) for (const keyword of IFW_KEYWORDS) ajv.addKeyword(keyword);
  return ajv;
}

let spec: Ajv2020 | undefined;

/** The validator for a spec schema, or one of its `$defs` (`info/v1.json#/$defs/resolved`). */
export function specValidator(name: SchemaName, fragment = ''): ValidateFunction {
  if (!spec) {
    spec = createAjv();
    for (const file of SCHEMA_NAMES) spec.addSchema(loadSpecSchema(file));
  }
  const fn = spec.getSchema(`${schemaUrl(name)}${fragment}`);
  if (!fn) throw new Error(`schema not found: ${name}${fragment}`);
  return fn;
}

let shared: Ajv2020 | undefined;
const compiled = new WeakMap<JsonSchema, ValidateFunction>();

/** Compile an extension schema once per object. */
export function compile(schema: JsonSchema): ValidateFunction {
  let validate = compiled.get(schema);
  if (!validate) {
    shared ??= createAjv();
    try {
      validate = shared.compile(schema);
    } catch (error) {
      // A draft given with `--schema` may carry the `$id` of a schema already
      // compiled (the bundled copy). It gets an instance of its own.
      if (!/already exists/.test((error as Error).message)) throw error;
      validate = createAjv().compile(schema);
    }
    compiled.set(schema, validate);
  }
  return validate;
}
