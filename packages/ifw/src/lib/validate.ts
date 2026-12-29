/**
 * Checking files: an entry (`info.yaml`) and shared defaults (`.ifw.yaml`).
 *
 * For an entry: the file against the spec's schema; the resolved entry
 * (defaults, then the file, then the matching `versions` key) against
 * `$defs/resolved`, which holds the required fields; each `x-<site>` block
 * against the schema it names; then the rules a schema cannot express
 * (checks.ts and the site plugins).
 *
 * Three levels, as in docs/validation.md. An `error` makes the
 * file invalid (consumers reject it or drop the affected part). A `warning` is
 * kept but probably not what the author meant. An `info` is a suggestion.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { ErrorObject, ValidateFunction } from 'ajv';
import { entryChecks, defaultsChecks, repoChecks } from './checks.js';
import { at, dottedPath, isMap, type Diagnostic, type FieldMap, type Severity } from './diagnostics.js';
import { findDefaultsFile, kindFromName, loadInfo, mergeKeys, type FileKind, type InfoDocument } from './document.js';
import { bundledSchema, currentSchemaUrl, fetchSchema, pluginChecks, pluginForNamespace } from './plugins.js';
import { entryContext, entryFor, loadEntry, loadRepo, type Entry, type LoadedEntry, type ReleaseOptions, type Repo } from './repo.js';
import type { Release } from './releases.js';
import { resolveEntry } from './resolve.js';
import { schemaFindings } from './schema-errors.js';
import {
  compile,
  coreDef,
  entryFields,
  isSpecUrl,
  movedSchemaUrl,
  schemaUrl,
  schemaVersion,
  specValidator,
  type JsonSchema,
  type SpecFile,
} from './schema.js';
import { sameVersion } from './versions.js';

export type { Diagnostic, Severity } from './diagnostics.js';
export { at, dottedPath, isMap, type FieldMap } from './diagnostics.js';
export { schemaVersion } from './schema.js';
export { normalizeKey, RENAMED_FIELDS, suggestion } from './schema-errors.js';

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
  releasesFrom?: 'forge' | 'tags' | 'authored';
  /** Entries only: the release of `version`, for `check --resolved`. Not in the JSON output. */
  release?: Release;
  /** Entries only: the entry as consumers see it. */
  resolved?: FieldMap;
  /** Found in a walk but not checked: an `info.yaml` with no `schema` is not an entry (spec §4.1). */
  skipped?: true;
}

export interface ValidateOptions {
  /** Extension schemas to use for blocks that name their URL, ahead of the bundled copies. */
  schemas?: Map<string, JsonSchema>;
  /** Download extension schemas that are not bundled, ask unknown hosts whether they are forges, and read the forge's releases. */
  online?: boolean;
  /** Replace the real forge clients (tests). */
  forgeClient?: ReleaseOptions['forgeClient'];
  /** Look at the repo around the file (defaults, tags, files). Default: when the file came from disk. */
  local?: boolean;
  /** Resolve entries for this version instead of their default. */
  version?: string;
}

/**
 * Turn Ajv's errors into diagnostics, placed in the file. Which errors count
 * and what they say is `schemaFindings` (schema-errors.ts), which consumers
 * use through `prune` as well.
 */
export function translate(
  errors: ErrorObject[],
  doc: InfoDocument,
  source: string,
  options: { base?: string; keep?: (error: ErrorObject) => boolean } = {},
): Diagnostic[] {
  return schemaFindings(errors, options).map(({ severity, pointer, message, key, fixable }) => at(doc, severity, pointer, message, source, { key, fixable }));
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

const SPEC_FOR: Record<FileKind, SpecFile> = { entry: 'info', defaults: 'ifw' };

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

/**
 * A `schema` on a former host (FORMER_SCHEMA_HOSTS) names the same schema:
 * the file is checked with the current URL in its place, and an info says
 * `ifw fix` moves it.
 */
function movedSchema(doc: InfoDocument, data: FieldMap): { data: FieldMap; diagnostics: Diagnostic[] } {
  const moved = movedSchemaUrl(data.schema);
  if (!moved) return { data, diagnostics: [] };
  const message = `\`schema\` uses the spec's former schema URL; it is read as \`${moved}\`, which \`ifw fix\` writes in its place`;
  return { data: { ...data, schema: moved }, diagnostics: [at(doc, 'info', '', message, 'core', { key: 'schema', fixable: true })] };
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
  if (!isMap(doc.data)) {
    result.diagnostics.push({ severity: 'error', path: '', message: 'the file must contain a mapping of fields at the top level', line: 1, col: 1, source: 'core' });
    return finish(result);
  }
  const moved = movedSchema(doc, doc.data);
  const data = moved.data;

  result.version = loaded.resolution.version;
  result.versionKey = loaded.resolution.versionKey;
  result.releasesFrom = loaded.known?.from;
  result.resolved = loaded.resolution.entry;
  const version = loaded.resolution.version;
  if (version !== undefined) result.release = loaded.known?.releases.find((release) => sameVersion(release.version, version));

  const diagnostics = [...mergeKeyErrors(doc), ...moved.diagnostics, ...runSpec(specValidator('info'), data, doc)];

  // What resolution adds: required fields, hosts or works_with, homepage when not open.
  const resolvedValidate = specValidator('info', '#/$defs/resolved');
  // Without `kind`, the firmware and tool rules both apply vacuously; only the missing `kind` is worth saying.
  const kindKnown = typeof loaded.resolution.entry.kind === 'string';
  const resolvedEntry: unknown = moved.data === doc.data ? loaded.resolution.entry : { ...loaded.resolution.entry, schema: data.schema };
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
  if (!isMap(doc.data)) {
    result.diagnostics.push({ severity: 'error', path: '', message: 'the file must contain a mapping of fields at the top level', line: 1, col: 1, source: 'core' });
    return finish(result);
  }
  const moved = movedSchema(doc, doc.data);
  const data = moved.data;
  const diagnostics = [...mergeKeyErrors(doc), ...moved.diagnostics, ...runSpec(specValidator('ifw'), data, doc)];
  if (isMap(data.defaults)) diagnostics.push(...(await checkExtensions(doc, data.defaults, '/defaults', options, result)));
  diagnostics.push(...defaultsChecks(doc, repo));
  result.diagnostics = diagnostics;
  return finish(result);
}

/**
 * Check one document. With `local` (the default when it was read from disk),
 * the repo around it counts: its defaults, tags and files.
 */
export async function validateDocument(doc: InfoDocument, options: ValidateOptions = {}): Promise<ValidationResult> {
  const local = (options.local ?? true) && doc.dir !== undefined;
  const repo = local ? await loadRepo(doc.dir!) : undefined;
  if (doc.kind === 'defaults') return checkDefaults(doc, repo, options);
  if (repo) return checkLoadedEntry(await entryContext(repo, entryFor(repo, doc), doc, options.version, options), repo, options, true);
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
 * (spec §4.1), with the `.ifw.yaml` files above each.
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
      const loaded = await loadEntry(repo, entry, relativeTo(entry.path), options.version, local ? options : {});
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
    }

    // A `.ifw.yaml` named outright, or the `.ifw.yaml` of a named directory.
    const loose: string[] = [];
    if (kind === 'defaults') loose.push(abs);
    if (isDir) {
      const own = findDefaultsFile(abs);
      if (own) loose.push(own);
    }
    for (const path of loose) {
      if (done.has(real(path))) continue;
      add(await checkDefaults(await loadInfo(relativeTo(path), 'defaults'), local ? repo : undefined, options), path);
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
