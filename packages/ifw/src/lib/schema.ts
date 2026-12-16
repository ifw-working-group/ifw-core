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

/** Keywords `ifw` reads from a schema; other validators ignore them (README, JSON Schemas). */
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

/** `v1`, from a schema URL that ends in `/v1.json`. */
export function schemaVersion(url: string): string {
  return /\/(v\d+)\.json$/.exec(url)?.[1] ?? 'unversioned';
}

export const coreSchemaVersion = (): string => schemaVersion(coreSchemaUrl());

/** Which spec file a `schema` value names, if any. */
export function specFileFor(url: unknown): SpecFile | undefined {
  return SPEC_FILES.find((name) => url === schemaUrl(name));
}

/** True for a URL of this spec in any major version, which marks a file as ours (spec §4.1). */
export function isSpecUrl(url: unknown, name: SpecFile): boolean {
  const base = schemaUrl(name).replace(/v\d+\.json$/, '');
  return typeof url === 'string' && url.startsWith(base) && /\/v\d+\.json$/.test(url);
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
