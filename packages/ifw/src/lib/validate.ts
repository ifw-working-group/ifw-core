/**
 * Checking files: an entry (`info.yaml`), shared defaults (`.ifw.yaml`) and a
 * lock (`info-lock.yaml`).
 *
 * For an entry: the file against the spec's schema; the resolved entry
 * (defaults, then the file, then the matching `versions` key) against
 * `$defs/resolved`, which holds the required fields; each `x-<site>` block
 * against the schema it names; then the rules a schema cannot express
 * (checks.ts and the site plugins).
 *
 * Three levels, as in the README's validation section. An `error` makes the
 * file invalid (consumers reject it or drop the affected part). A `warning` is
 * kept but probably not what the author meant. An `info` is a suggestion.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { entryChecks, defaultsChecks, lockChecks, repoChecks } from './checks.js';
import { at, dottedPath, isMap, type Diagnostic, type FieldMap, type Severity } from './diagnostics.js';
import { findDefaultsFile, kindFromName, loadInfo, mergeKeys, type FileKind, type InfoDocument } from './document.js';
import { bundledSchema, currentSchemaUrl, fetchSchema, pluginChecks, pluginForNamespace } from './plugins.js';
import { entryContext, entryFor, loadEntry, loadRepo, lockPath, type Entry, type LoadedEntry, type Repo } from './repo.js';
import { resolveEntry } from './resolve.js';
import {
  compile,
  coreDef,
  entryFields,
  isSpecUrl,
  schemaUrl,
  schemaVersion,
  specValidator,
  type JsonSchema,
  type SpecFile,
} from './schema.js';

export type { Diagnostic, Severity } from './diagnostics.js';
export { at, dottedPath, isMap, type FieldMap } from './diagnostics.js';
export { schemaVersion } from './schema.js';

export interface ExtensionReport {
  namespace: string;
  /**
   * `checked`: validated against its public schema. `unsupported`: no `schema`
   * URL, so not checked. `unresolved`: public, but the schema was not available.
   */
  status: 'checked' | 'unsupported' | 'unresolved';
  schema?: string;
}

export interface ValidationResult {
  file: string;
  valid: boolean;
  kind: FileKind;
  /** The spec schema the file was checked against. */
  schema: string;
  schemaVersion: string;
  extensions: ExtensionReport[];
  diagnostics: Diagnostic[];
  /** Entries only: the version it was resolved for (spec §2.5 step 3), if any. */
  version?: string;
  /** Entries only: the `versions` key applied, if any. */
  versionKey?: string;
  /** Entries only: where the known releases came from. */
  releasesFrom?: 'lock' | 'tags';
  /** Entries only: the entry as consumers see it. */
  resolved?: FieldMap;
  /** Found in a walk but not checked: an `info.yaml` with no `schema` is not an entry (spec §4.1). */
  skipped?: true;
}

export interface ValidateOptions {
  /** Extension schemas to use for blocks that name their URL, ahead of the bundled copies. */
  schemas?: Map<string, JsonSchema>;
  /** Download extension schemas that are not bundled, and ask unknown hosts whether they are forges. */
  online?: boolean;
  /** Look at the repo around the file (defaults, lock, tags, files). Default: when the file came from disk. */
  local?: boolean;
  /** Resolve entries for this version instead of their default. */
  version?: string;
}

export function suggestion(name: string, candidates: string[]): string | undefined {
  const distance = (a: string, b: string): number => {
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
  };
  const limit = Math.max(1, Math.floor(name.length / 3));
  return candidates
    .map((candidate) => ({ candidate, d: distance(name.toLowerCase(), candidate.toLowerCase()) }))
    .filter(({ d }) => d <= limit)
    .sort((a, b) => a.d - b.d)[0]?.candidate;
}

/** `Short-Description` -> `short_description`. Keys are case-sensitive (spec §2.5), so this is only a suggestion. */
export const normalizeKey = (key: string): string => key.trim().toLowerCase().replace(/[\s-]+/g, '_');

/** Former field names `ifw fix` renames, because the new field means the same. */
export const RENAMED_FIELDS: Record<string, string> = { targets: 'hosts', runs_on: 'hosts' };

const FORMAT_NAMES: Record<string, string> = { uri: 'URL', date: 'date (YYYY-MM-DD)', 'date-time': 'date-time' };

const annotation = (error: ErrorObject, keyword: string): unknown =>
  (error.parentSchema as JsonSchema | undefined)?.[keyword];

function describe(error: ErrorObject): string {
  const params = error.params as Record<string, unknown>;
  const data = error.data;
  switch (error.keyword) {
    case 'required':
      return `missing required field \`${String(params.missingProperty)}\``;
    case 'enum':
      return `must be one of: ${(params.allowedValues as unknown[]).filter((value) => value !== null).join(', ')}`;
    case 'const':
      return `must be \`${String(params.allowedValue)}\``;
    case 'type': {
      const expected = String(params.type).replace(/,null$/, '');
      if (/string/.test(expected) && (typeof data === 'number' || typeof data === 'boolean')) {
        return 'must be a string (put the value in quotes)';
      }
      if (/array/.test(expected) && typeof data === 'string') return 'must be a list, for example `[value]`';
      return `must be ${/^[aeio]/.test(expected) ? 'an' : 'a'} ${expected.replace(/,/g, ' or ')}`;
    }
    case 'format':
      return `must be a valid ${FORMAT_NAMES[String(params.format)] ?? String(params.format)}`;
    case 'minLength':
      return params.limit === 1 ? 'must not be empty' : `must be at least ${String(params.limit)} characters`;
    case 'maxLength':
      return `must be ${String(params.limit)} characters or fewer (it is ${String((data as string).length)})`;
    case 'minItems':
      return params.limit === 1 ? 'needs at least one item' : `needs at least ${String(params.limit)} items`;
    case 'uniqueItems':
      return 'has duplicate items';
    case 'pattern':
      return `does not match the expected pattern ${String(params.pattern)}`;
    case 'not':
      return 'is not allowed here';
    default:
      return error.message ?? `failed \`${error.keyword}\``;
  }
}

/** Fields an entry may set, for "did you mean" on unknown keys in entries, overrides and defaults. */
const isFieldLevel = (pointer: string): boolean =>
  pointer === '' || pointer === '/defaults' || /^\/versions\/[^/]+$/.test(pointer);

/**
 * Turn Ajv's errors into diagnostics. An error on a schema that carries
 * `errorMessage` replaces the errors raised beneath it; unknown keys and
 * schemas marked `severity: "warning"` are warnings.
 */
export function translate(
  errors: ErrorObject[],
  doc: InfoDocument,
  source: string,
  options: { base?: string; keep?: (error: ErrorObject) => boolean } = {},
): Diagnostic[] {
  const base = options.base ?? '';
  const relevant = options.keep ? errors.filter(options.keep) : errors;
  const replaced = errors.filter((error) => annotation(error, 'errorMessage')).map((error) => `${error.schemaPath}/`);
  // An `anyOf` lists a failure per branch. Branches whose type didn't match the
  // value say nothing useful, and the anyOf's own "must match a schema in
  // anyOf" says less than the branch that did apply.
  const noise = new Set<ErrorObject>();
  for (const any of errors.filter((error) => error.keyword === 'anyOf' && !annotation(error, 'errorMessage'))) {
    // Branch errors inside a `$ref` carry the referenced schema's path, so group by the value instead.
    const branches = errors.filter(
      (error) =>
        error !== any &&
        error.instancePath === any.instancePath &&
        error.keyword !== 'unevaluatedProperties' &&
        error.keyword !== 'additionalProperties' &&
        error.keyword !== 'if',
    );
    const typeMisses = branches.filter((error) => error.keyword === 'type');
    if (branches.length > typeMisses.length) {
      noise.add(any);
      for (const miss of typeMisses) noise.add(miss);
    }
  }
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();

  for (const error of relevant) {
    if (error.keyword === 'if' || noise.has(error)) continue;
    if (replaced.some((prefix) => error.schemaPath.startsWith(prefix))) continue;

    const params = error.params as Record<string, unknown>;
    const pointer = base + error.instancePath;
    let key: string | undefined;
    const custom = annotation(error, 'errorMessage');
    let message = typeof custom === 'string' ? custom : describe(error);
    let severity: Severity = annotation(error, 'severity') === 'warning' ? 'warning' : 'error';
    let fixable = false;

    if (error.keyword === 'unevaluatedProperties' || error.keyword === 'additionalProperties') {
      // Unknown keys are kept and ignored by consumers, so they warn.
      severity = 'warning';
      const name = String(params.unevaluatedProperty ?? params.additionalProperty);
      key = name;
      const own = Object.keys(((error.parentSchema as JsonSchema | undefined)?.properties ?? {}) as Record<string, unknown>);
      const known = isFieldLevel(error.instancePath) ? [...new Set([...own, ...entryFields()])] : own;
      const former = ((error.parentSchema as JsonSchema | undefined)?.formerFields ??
        (isFieldLevel(error.instancePath) ? (specValidator('info').schema as JsonSchema).formerFields : undefined) ??
        {}) as Record<string, string>;
      // A known field reported as unevaluated: a sibling failed, so the branch that
      // knows it didn't count. The real failure is reported on its own.
      if ((known.includes(name) || (isFieldLevel(error.instancePath) && /^x-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))) && !former[name]) continue;
      const respelled = known.find((candidate) => candidate === normalizeKey(name) && candidate !== name);
      const near = respelled ?? suggestion(name, known);
      message = `unknown field \`${name}\``;
      if (former[name]) {
        message += `; ${former[name]}`;
        fixable = name in RENAMED_FIELDS;
      } else if (respelled) {
        message += `; keys are lowercase snake_case and case-sensitive, so use \`${respelled}\``;
        fixable = true;
      } else if (near) message += ` (did you mean \`${near}\`?)`;
      else if (error.instancePath === '' && /^x[-_]/i.test(name)) {
        message += '; extension namespaces are lowercase and look like `x-name`';
      }
    } else if (error.keyword === 'type' && typeof error.data === 'number' && severity === 'warning') {
      fixable = true;
    } else if (error.keyword === 'required' && params.missingProperty === 'schema' && pointer === '') {
      fixable = true;
    }

    const diagnostic = at(doc, severity, pointer, message, source, { key, fixable });
    const id = `${diagnostic.path}|${message}`;
    if (seen.has(id)) continue;
    seen.add(id);
    diagnostics.push(diagnostic);
  }
  return diagnostics;
}

function runSpec(validate: ValidateFunction, value: unknown, doc: InfoDocument, options: Parameters<typeof translate>[3] = {}): Diagnostic[] {
  if (validate(value)) return [];
  return translate(validate.errors ?? [], doc, 'core', options);
}

let resolvedNodes: Set<unknown> | undefined;

/**
 * The schema nodes that belong to `$defs/resolved` itself, not to the file
 * schema it includes. Errors raised by these are what resolution adds.
 */
function isResolvedRule(error: ErrorObject): boolean {
  if (!resolvedNodes) {
    resolvedNodes = new Set();
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      resolvedNodes!.add(node);
      for (const value of Object.values(node as Record<string, unknown>)) walk(value);
    };
    // The validator's own copy: Ajv reports the schema objects it compiled.
    walk((specValidator('info', '#/$defs/resolved').schema as JsonSchema) ?? coreDef('resolved'));
  }
  return resolvedNodes.has(error.parentSchema);
}

function syntaxResult(doc: InfoDocument, spec: SpecFile): ValidationResult {
  return {
    file: doc.file,
    valid: false,
    kind: doc.kind,
    schema: schemaUrl(spec),
    schemaVersion: schemaVersion(schemaUrl(spec)),
    extensions: [],
    diagnostics: doc.problems.map((problem) => ({
      severity: 'error',
      path: '',
      message: problem.message,
      line: problem.line,
      col: problem.col,
      source: 'syntax',
    })),
  };
}

function finish(result: ValidationResult): ValidationResult {
  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  const seen = new Set<string>();
  result.diagnostics = result.diagnostics
    .filter((d) => {
      const id = `${d.severity}|${d.path}|${d.message}|${d.source}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || (a.col ?? 0) - (b.col ?? 0) || order[a.severity] - order[b.severity]);
  result.valid = !result.diagnostics.some((d) => d.severity === 'error');
  return result;
}

const SPEC_FOR: Record<FileKind, SpecFile> = { entry: 'info', defaults: 'ifw', lock: 'info-lock' };

function baseResult(doc: InfoDocument): ValidationResult {
  const spec = SPEC_FOR[doc.kind];
  return {
    file: doc.file,
    valid: false,
    kind: doc.kind,
    schema: schemaUrl(spec),
    schemaVersion: schemaVersion(schemaUrl(spec)),
    extensions: [],
    diagnostics: [],
  };
}

/** `<<` merge keys: YAML 1.1 only, and parsers disagree on them (spec §2.5). */
function mergeKeyErrors(doc: InfoDocument): Diagnostic[] {
  return mergeKeys(doc).map((pointer) =>
    at(doc, 'error', pointer, '`<<` merge keys are not allowed: they are YAML 1.1 only, and parsers disagree on them. Use an anchor and alias for the value instead', 'core', { key: '<<' }),
  );
}

/** Check every `x-<site>` block in `blocks` against the schema it names. */
export async function checkExtensions(
  doc: InfoDocument,
  blocks: FieldMap,
  base: string,
  options: ValidateOptions,
  result: ValidationResult,
  context?: { data: FieldMap; local: boolean },
): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  const core = new Set(entryFields());

  for (const [namespace, block] of Object.entries(blocks)) {
    if (!namespace.startsWith('x-') || !isMap(block)) continue;
    const pointer = `${base}/${namespace}`;

    // An extension may not restate a core field for one site (spec §3.1).
    for (const key of Object.keys(block)) {
      if (key !== 'schema' && core.has(key)) {
        diagnostics.push(
          at(doc, 'warning', pointer, `repeats the core field \`${key}\`. An extension can't give a core field a different value for one site; narrowing belongs in its schema`, namespace, { key }),
        );
      }
    }

    const plugin = pluginForNamespace(namespace);
    let url = typeof block.schema === 'string' ? block.schema : undefined;
    if (!url) {
      // Unsupported by default (spec §3.1): only a `schema` URL makes a block public.
      const current = plugin && currentSchemaUrl(plugin);
      result.extensions.push({ namespace, status: 'unsupported' });
      diagnostics.push(
        current
          ? at(doc, 'info', base, `unsupported extension: the block has no \`schema\`, so it was not checked. Its site publishes one: add \`schema: ${current}\``, namespace, { key: namespace, fixable: true })
          : at(doc, 'info', base, 'unsupported extension: the block has no `schema` URL, so its contents were not checked', namespace, { key: namespace }),
      );
      continue;
    }

    let schema = options.schemas?.get(url) ?? bundledSchema(url);
    let why = 'run with `--online` to download it';
    if (!schema && options.online) {
      try {
        schema = await fetchSchema(url);
      } catch (error) {
        why = `it could not be downloaded (${(error as Error).message})`;
      }
    }
    if (!schema) {
      result.extensions.push({ namespace, status: 'unresolved', schema: url });
      diagnostics.push(
        at(doc, 'warning', pointer, `public extension, but \`ifw\` has no copy of its schema (${url}), so the block was not checked; ${why}`, namespace, {
          key: typeof block.schema === 'string' ? 'schema' : undefined,
        }),
      );
      continue;
    }

    let validate: ValidateFunction;
    try {
      validate = compile(schema);
    } catch (error) {
      result.extensions.push({ namespace, status: 'unresolved', schema: url });
      diagnostics.push(at(doc, 'warning', pointer, `the schema at ${url} is not a usable JSON Schema (${(error as Error).message}), so the block was not checked`, namespace));
      continue;
    }
    if (!validate(block)) diagnostics.push(...translate(validate.errors ?? [], doc, namespace, { base: pointer }));
    result.extensions.push({ namespace, status: 'checked', schema: url });

    const check = plugin && context ? await pluginChecks(plugin) : undefined;
    if (check && context) diagnostics.push(...(await check({ doc, data: context.data, block, namespace, local: context.local })));
  }
  return diagnostics;
}

/** The parts of an entry check that need only the entry and its context. */
async function checkLoadedEntry(loaded: LoadedEntry, repo: Repo | undefined, options: ValidateOptions, local: boolean): Promise<ValidationResult> {
  const { doc } = loaded;
  const result = baseResult(doc);
  if (doc.problems.length) return syntaxResult(doc, 'info');
  const data = doc.data;
  if (!isMap(data)) {
    result.diagnostics.push({ severity: 'error', path: '', message: 'the file must contain a mapping of fields at the top level', line: 1, col: 1, source: 'core' });
    return finish(result);
  }

  result.version = loaded.resolution.version;
  result.versionKey = loaded.resolution.versionKey;
  result.releasesFrom = loaded.known?.from;
  result.resolved = loaded.resolution.entry;

  const diagnostics = [...mergeKeyErrors(doc), ...runSpec(specValidator('info'), data, doc)];

  // What resolution adds: required fields, hosts or works_with, homepage when not open.
  const resolvedValidate = specValidator('info', '#/$defs/resolved');
  // Without `kind`, the firmware and tool rules both apply vacuously; only the missing `kind` is worth saying.
  const kindKnown = typeof loaded.resolution.entry.kind === 'string';
  const resolvedEntry: unknown = loaded.resolution.entry;
  if (!resolvedValidate(resolvedEntry)) {
    const inherited = loaded.defaults.length > 0;
    // Name the version only for failures its `versions` key causes.
    let versionOnly: Set<string> | undefined;
    if (loaded.resolution.versionKey) {
      const seen = (errors: ErrorObject[] | null | undefined) =>
        new Set(translate(errors ?? [], doc, 'core', { keep: isResolvedRule }).map((d) => `${d.path}|${d.message}`));
      const now = seen(resolvedValidate.errors);
      const base = resolveEntry(data, loaded.defaults.map((layer) => (isMap(layer.data) && isMap(layer.data.defaults) ? layer.data.defaults : {})), {
        skipVersions: true,
      }).entry;
      const before = resolvedValidate(base) ? new Set<string>() : seen(resolvedValidate.errors);
      versionOnly = new Set([...now].filter((id) => !before.has(id)));
      resolvedValidate(resolvedEntry);
    }
    for (const diagnostic of translate(resolvedValidate.errors ?? [], doc, 'core', { keep: isResolvedRule })) {
      if (!kindKnown && !/^missing required field/.test(diagnostic.message)) continue;
      if (diagnostic.path === '' && /^missing required field/.test(diagnostic.message) && inherited) {
        diagnostic.message += ', here or in a `.ifw.yaml` above it';
      }
      if (versionOnly?.has(`${diagnostic.path}|${diagnostic.message}`)) {
        diagnostic.message += ` (for version ${loaded.resolution.version}, with \`versions."${loaded.resolution.versionKey}"\` applied)`;
      }
      diagnostics.push(diagnostic);
    }
  }

  // Extension blocks written in this file, and in each `versions` override.
  diagnostics.push(...(await checkExtensions(doc, data, '', options, result, { data: loaded.resolution.entry, local })));
  if (isMap(data.versions)) {
    for (const [key, layer] of Object.entries(data.versions)) {
      if (isMap(layer)) diagnostics.push(...(await checkExtensions(doc, layer, `/versions/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, options, result)));
    }
  }

  diagnostics.push(...(await entryChecks(loaded, repo, { local, online: Boolean(options.online) })));
  result.diagnostics = diagnostics;
  return finish(result);
}

/** Check a `.ifw.yaml`. */
async function checkDefaults(doc: InfoDocument, repo: Repo | undefined, options: ValidateOptions): Promise<ValidationResult> {
  if (doc.problems.length) return syntaxResult(doc, 'ifw');
  const result = baseResult(doc);
  const data = doc.data;
  if (!isMap(data)) {
    result.diagnostics.push({ severity: 'error', path: '', message: 'the file must contain a mapping of fields at the top level', line: 1, col: 1, source: 'core' });
    return finish(result);
  }
  const diagnostics = [...mergeKeyErrors(doc), ...runSpec(specValidator('ifw'), data, doc)];
  if (isMap(data.defaults)) diagnostics.push(...(await checkExtensions(doc, data.defaults, '/defaults', options, result)));
  diagnostics.push(...defaultsChecks(doc, repo));
  result.diagnostics = diagnostics;
  return finish(result);
}

/** Check an `info-lock.yaml`, against its schema and the entry beside it. */
async function checkLock(doc: InfoDocument, loaded: LoadedEntry | undefined, repo: Repo | undefined): Promise<ValidationResult> {
  if (doc.problems.length) return syntaxResult(doc, 'info-lock');
  const result = baseResult(doc);
  if (!isMap(doc.data)) {
    result.diagnostics.push({ severity: 'error', path: '', message: 'the file must contain a mapping of fields at the top level', line: 1, col: 1, source: 'core' });
    return finish(result);
  }
  const diagnostics = [...mergeKeyErrors(doc)];
  const schemaDiagnostics = runSpec(specValidator('info-lock'), doc.data, doc);
  if (schemaDiagnostics.some((d) => d.severity === 'error')) {
    // README: a lock that fails its own schema was hand-edited. Consumers ignore it and use the forge.
    diagnostics.push(at(doc, 'warning', '', 'this lock fails its own schema, so it looks hand-edited. Consumers ignore a broken lock and use the forge; run `ifw sync` to rewrite it', 'core'));
  }
  diagnostics.push(...schemaDiagnostics);
  if (loaded) diagnostics.push(...lockChecks(doc, loaded, repo));
  result.diagnostics = diagnostics;
  return finish(result);
}

/**
 * Check one document. With `local` (the default when it was read from disk),
 * the repo around it counts: its defaults, lock, tags and files.
 */
export async function validateDocument(doc: InfoDocument, options: ValidateOptions = {}): Promise<ValidationResult> {
  const local = (options.local ?? true) && doc.dir !== undefined;
  const repo = local ? await loadRepo(doc.dir!) : undefined;
  if (doc.kind === 'defaults') return checkDefaults(doc, repo, options);
  if (doc.kind === 'lock') {
    const entry = repo?.entries.find((candidate) => candidate.dir === real(doc.dir!));
    const loaded = repo && entry ? await loadEntry(repo, entry, relativeTo(entry.path), options.version) : undefined;
    return checkLock(doc, loaded, repo);
  }
  if (repo) return checkLoadedEntry(await entryContext(repo, entryFor(repo, doc), doc, options.version), repo, options, true);
  const data = isMap(doc.data) ? doc.data : {};
  const loaded: LoadedEntry = {
    entry: { path: doc.file, dir: process.cwd(), relDir: '.', duplicate: false },
    doc,
    defaults: [],
    resolution: resolveEntry(data, [], { version: options.version }),
  };
  return checkLoadedEntry(loaded, undefined, options, false);
}

const real = (path: string): string => (existsSync(path) ? realpathSync(path) : resolve(path));

/** A path for output: relative to the working directory when it is below it. */
export const relativeTo = (path: string): string => {
  const cwd = real(process.cwd());
  const abs = real(path);
  return abs.startsWith(`${cwd}/`) ? abs.slice(cwd.length + 1) : abs;
};

/** In a walk, an `info.yaml` whose `schema` is someone else's is not an entry (spec §4.1). */
function foreignSchema(doc: InfoDocument): boolean {
  const value = isMap(doc.data) ? doc.data.schema : undefined;
  return typeof value === 'string' && !isSpecUrl(value, 'info');
}

/**
 * Check files and directories. A directory means every entry found under it
 * (spec §4.1), with the `.ifw.yaml` files above each and the locks beside them.
 * Files are reported once, whichever target found them first.
 */
export async function checkPaths(paths: string[], options: ValidateOptions = {}): Promise<ValidationResult[]> {
  const local = options.local ?? true;
  const results: ValidationResult[] = [];
  const done = new Set<string>();
  const checkedRepos = new Set<string>();
  const add = (result: ValidationResult, path: string) => {
    done.add(real(path));
    results.push(result);
  };

  for (const target of paths) {
    const abs = real(target);
    const repo = await loadRepo(abs);
    const isDir = statSync(abs).isDirectory();
    const kind = isDir ? undefined : kindFromName(abs);

    // Every `info.yaml`, entries or not: one with no `schema` is reported as skipped below.
    const entries: Entry[] = isDir
      ? repo.candidates.filter((entry) => abs === repo.root || entry.dir === abs || entry.dir.startsWith(`${abs}/`))
      : repo.candidates.filter((entry) => entry.path === abs);
    if (kind === 'entry' && entries.length === 0) {
      // Named outright, but not where discovery looks (outside `entries`, or another file name).
      entries.push(entryFor(repo, await loadInfo(abs, 'entry')));
      entries[entries.length - 1]!.path = abs;
    }

    for (const entry of entries) {
      if (done.has(entry.path)) continue;
      const loaded = await loadEntry(repo, entry, relativeTo(entry.path), options.version);
      if (isDir && foreignSchema(loaded.doc)) continue;
      if (isDir && isMap(loaded.doc.data) && loaded.doc.data.schema === undefined) {
        const skipped: ValidationResult = { ...baseResult(loaded.doc), skipped: true };
        skipped.diagnostics.push(
          at(loaded.doc, 'info', '', 'skipped: this file has no `schema`, so it is not an entry. Add `schema` if it is meant to be one: `ifw fix` on this file, or in its folder, can', 'core', { fixable: true }),
        );
        add(finish(skipped), entry.path);
        continue;
      }
      add(await checkLoadedEntry(loaded, repo, options, local), entry.path);
      for (const defaults of loaded.defaults) {
        const path = join(defaults.dir!, basename(defaults.file));
        if (!done.has(real(path))) add(await checkDefaults({ ...defaults, file: relativeTo(path) }, local ? repo : undefined, options), path);
      }
      const lock = lockPath(entry.dir);
      if (loaded.lock && !done.has(real(lock))) add(await checkLock({ ...loaded.lock, file: relativeTo(lock) }, loaded, local ? repo : undefined), lock);
    }

    // A `.ifw.yaml` or lock named outright, or the `.ifw.yaml` of a named directory.
    const loose: { path: string; kind: FileKind }[] = [];
    if (kind === 'defaults' || kind === 'lock') loose.push({ path: abs, kind });
    if (isDir) {
      const own = findDefaultsFile(abs);
      if (own) loose.push({ path: own, kind: 'defaults' });
    }
    for (const file of loose) {
      if (done.has(real(file.path))) continue;
      const doc = await loadInfo(relativeTo(file.path), file.kind);
      if (file.kind === 'defaults') add(await checkDefaults(doc, local ? repo : undefined, options), file.path);
      else {
        const entry = repo.entries.find((candidate) => candidate.dir === doc.dir);
        const loaded = entry ? await loadEntry(repo, entry, relativeTo(entry.path), options.version) : undefined;
        add(await checkLock(doc, local ? loaded : undefined, local ? repo : undefined), file.path);
      }
    }

    // Rules across the repo: tag claims, unused defaults, `entries` patterns.
    if (local && !checkedRepos.has(repo.root)) {
      checkedRepos.add(repo.root);
      for (const { path, diagnostic } of await repoChecks(repo)) {
        const result = results.find((candidate) => real(candidate.file) === real(path));
        if (result) {
          result.diagnostics.push(diagnostic);
          finish(result);
        }
      }
    }
  }
  return results.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}
