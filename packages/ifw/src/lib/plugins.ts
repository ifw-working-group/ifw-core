/**
 * Site plugins. A plugin is what one site adds on top of the neutral tool: an
 * offline copy of the public schema of its `x-<site>` block, how to ask it for
 * a listing, where to read its existing listing of a project as a starting
 * point for `ifw init` (a seed, see seed.ts), and optionally a module of checks
 * a schema cannot express.
 *
 * There is no registry of namespaces (spec §3.1). A block says for itself
 * whether it is public, by carrying a `schema` URL; plugins only give `ifw` an
 * offline copy of schemas it knows. The package bundles the spec's
 * illustrative `x-examplesite`. A site keeps its own plugin in its own repo
 * and points `IFW_PLUGIN_PATH` at it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { delimiter, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Diagnostic } from './diagnostics.js';
import type { InfoDocument } from './document.js';
import { PLUGINS_DIR, VERSION } from './paths.js';
import type { FieldMap } from './resolve.js';
import type { JsonSchema } from './schema.js';

export interface PublishConfig {
  type: string;
  [key: string]: unknown;
}

/**
 * Where a site serves its listing of a project as a seed for `ifw init --for`.
 * `http`: GET `url`, whose `{id}`, `{forge}`, `{repo_id}` and `{dir}` are
 * filled in (SEED_VARIABLES). `mock`: read `file`, relative to the plugin
 * folder, for every project; nothing is fetched.
 */
export interface SeedConfig {
  type: string;
  url?: string;
  file?: string;
  [key: string]: unknown;
}

/** The variables a seed URL may use: the entry id, and the parts the fallback id is computed from (spec §4.4). */
export const SEED_VARIABLES = ['id', 'forge', 'repo_id', 'dir'] as const;

const SEED_TYPES = ['http', 'mock'];

function seedProblems(seed: unknown): string[] {
  if (!seed || typeof seed !== 'object' || Array.isArray(seed)) return ['`seed` must be an object'];
  const { type, url, file } = seed as SeedConfig;
  if (typeof type !== 'string') return ['`seed.type` is required when `seed` is set'];
  if (!SEED_TYPES.includes(type)) return [`\`seed.type\` must be one of: ${SEED_TYPES.join(', ')}`];
  if (type === 'mock') return typeof file === 'string' && file ? [] : ['a `mock` seed needs `file`'];
  if (typeof url !== 'string' || !/^https?:\/\/[^/{}]+/.test(url)) return ['an `http` seed needs an http(s) `url`'];
  const unknown = [...url.matchAll(/\{([^}]*)\}/g)].map((match) => match[1]!).filter((name) => !(SEED_VARIABLES as readonly string[]).includes(name));
  if (unknown.length) return [`\`seed.url\` may only use ${SEED_VARIABLES.map((name) => `{${name}}`).join(', ')}, not ${unknown.map((name) => `{${name}}`).join(', ')}`];
  return [];
}

export interface PluginManifest {
  name: string;
  title?: string;
  homepage?: string;
  description?: string;
  /** True when the plugin was made up for this demo. */
  illustrative?: boolean;
  /** The `x-<site>` block the site reads. */
  namespace?: string;
  /** Public schema URL -> bundled file, relative to the plugin folder. */
  schemas?: Record<string, string>;
  /** A module, relative to the plugin folder, whose default export is a `PluginCheck`. */
  checks?: string;
  publish?: PublishConfig;
  /** Where the site serves its existing listing, for `ifw init --for`. */
  seed?: SeedConfig;
}

export interface PluginCheckContext {
  doc: InfoDocument;
  /** The resolved entry. */
  data: FieldMap;
  /** The plugin's own `x-<site>` block. */
  block: FieldMap;
  namespace: string;
  /** True when the repository around the file may be looked at. */
  local: boolean;
}

export type PluginCheck = (context: PluginCheckContext) => Diagnostic[] | Promise<Diagnostic[]>;

export interface Plugin extends PluginManifest {
  dir: string;
}

const NAMESPACE = /^x-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function checkManifest(value: unknown, origin: string): PluginManifest {
  const manifest = value as Partial<PluginManifest> | null;
  const problems: string[] = [];
  if (!manifest || typeof manifest !== 'object') throw new Error(`${origin} is not a plugin manifest`);
  if (typeof manifest.name !== 'string' || !manifest.name) problems.push('`name` is required');
  if (manifest.namespace !== undefined && !NAMESPACE.test(String(manifest.namespace))) {
    problems.push('`namespace` must look like `x-name`');
  }
  if (manifest.schemas && !manifest.namespace) problems.push('`schemas` needs a `namespace`');
  if (manifest.publish !== undefined && typeof manifest.publish?.type !== 'string') {
    problems.push('`publish.type` is required when `publish` is set');
  }
  if (manifest.seed !== undefined) problems.push(...seedProblems(manifest.seed));
  if (problems.length) throw new Error(`${origin} is not a valid plugin manifest: ${problems.join('; ')}`);
  return manifest as PluginManifest;
}

/** Plugin folders: each bundled one, then each in `IFW_PLUGIN_PATH` (a plugin folder, or a folder of them). */
function pluginDirs(): string[] {
  const expand = (dir: string): string[] => {
    const base = dir.endsWith('/') ? dir : `${dir}/`;
    if (existsSync(`${base}plugin.json`)) return [base];
    if (!existsSync(base)) return [];
    return readdirSync(base)
      .sort()
      .map((name) => `${base}${name}/`)
      .filter((child) => existsSync(`${child}plugin.json`));
  };
  const extra = (process.env.IFW_PLUGIN_PATH ?? '').split(delimiter).filter(Boolean).map((dir) => resolve(dir));
  return [...expand(PLUGINS_DIR), ...extra.flatMap(expand)];
}

let loaded: Plugin[] | undefined;

export function plugins(): Plugin[] {
  if (!loaded) {
    const seen = new Set<string>();
    loaded = [];
    for (const dir of pluginDirs()) {
      const plugin = { ...checkManifest(JSON.parse(readFileSync(`${dir}plugin.json`, 'utf8')), `${dir}plugin.json`), dir };
      // A later plugin with the same name (a site's own copy) replaces a bundled one.
      if (seen.has(plugin.name)) loaded = loaded.filter((other) => other.name !== plugin.name);
      seen.add(plugin.name);
      loaded.push(plugin);
    }
  }
  return loaded;
}

const checkModules = new Map<string, Promise<PluginCheck | undefined>>();

/** A plugin's own checks, loaded from its `checks` module. */
export function pluginChecks(plugin: Plugin): Promise<PluginCheck | undefined> {
  if (!plugin.checks) return Promise.resolve(undefined);
  let pending = checkModules.get(plugin.dir);
  if (!pending) {
    pending = import(pathToFileURL(resolve(plugin.dir, plugin.checks)).href).then(
      (module: { default?: unknown }) => (typeof module.default === 'function' ? (module.default as PluginCheck) : undefined),
    );
    checkModules.set(plugin.dir, pending);
  }
  return pending;
}

export function findPlugin(name: string): Plugin | undefined {
  return plugins().find((plugin) => plugin.name === name || plugin.namespace === name);
}

export function pluginForNamespace(namespace: string): Plugin | undefined {
  return plugins().find((plugin) => plugin.namespace === namespace);
}

/** The newest public schema URL a plugin bundles for its block. */
export function currentSchemaUrl(plugin: Plugin): string | undefined {
  return Object.keys(plugin.schemas ?? {}).sort().at(-1);
}

function assertSchema(value: unknown, origin: string): JsonSchema {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${origin} is not a JSON Schema object`);
  return value as JsonSchema;
}

const bundled = new Map<string, JsonSchema>();

/** The bundled copy of a public extension schema, by its URL. */
export function bundledSchema(url: string): JsonSchema | undefined {
  if (!bundled.has(url)) {
    for (const plugin of plugins()) {
      const file = plugin.schemas?.[url];
      if (file) bundled.set(url, assertSchema(JSON.parse(readFileSync(resolve(plugin.dir, file), 'utf8')), file));
    }
  }
  return bundled.get(url);
}

/** A schema file on disk, for a site drafting an extension (`--schema`). Keyed by its `$id`. */
export async function loadSchemaFile(path: string): Promise<{ url: string; schema: JsonSchema }> {
  const schema = assertSchema(JSON.parse(await readFile(path, 'utf8')), path);
  if (typeof schema.$id !== 'string' || !schema.$id) {
    throw new Error(`${path} has no \`$id\`. An extension schema is matched to a block by the URL in the block's \`schema\`.`);
  }
  return { url: schema.$id, schema };
}

const fetched = new Map<string, Promise<JsonSchema>>();

/** Download a public extension schema. Only used with `--online`. */
export function fetchSchema(url: string): Promise<JsonSchema> {
  let pending = fetched.get(url);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(url, {
        headers: { accept: 'application/schema+json, application/json', 'user-agent': `ifw/${VERSION}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return assertSchema(await response.json(), url);
    })();
    fetched.set(url, pending);
  }
  return pending;
}
