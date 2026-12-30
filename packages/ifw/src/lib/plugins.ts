/**
 * Site plugins. A plugin is what one site adds on top of the neutral tool: an
 * offline copy of the public schema of its `x-<site>` block, how to ask it for
 * a listing, where to read its existing listing of a project as a starting
 * point for `ifw init` (a seed, see seed.ts), and optionally a module of checks
 * a schema cannot express.
 *
 * There is no registry of namespaces (spec §3.1). A block says for itself
 * whether it is public, by carrying a `schema` URL; plugins only give `ifw` an
 * offline copy of schemas it knows, and a block works without one. A plugin
 * is what makes a site's extension public knowledge: it is added to ifw-core
 * by pull request, under `plugins/<name>/`, and released from there on its own
 * version line, apart from the CLI (see plugin-install.ts). `ifw plugins add`
 * installs a release into the plugin store. The package bundles only the
 * spec's illustrative `x-examplesite`, and `IFW_PLUGIN_PATH` points `ifw` at a
 * plugin folder being worked on.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Diagnostic } from './diagnostics.js';
import type { InfoDocument } from './document.js';
import { PLUGINS_DIR, VERSION } from './paths.js';
import type { FieldMap } from './resolve.js';
import type { JsonSchema } from './schema.js';
import { parseRange } from './versions.js';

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
  /**
   * The plugin's own version (semver), written by `ifw plugins pack` from the
   * plugin's package.json. Every release has one; a bundled plugin, or one on
   * IFW_PLUGIN_PATH, may leave it out.
   */
  version?: string;
  /** The versions of `ifw` the plugin works with, as a range (`>=0.2.0`). */
  ifw?: string;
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

/** Where `ifw plugins add` got an installed plugin (or `ifw hardware update` the hardware lists, or `ifw vocabulary update` the vocabulary), kept next to it as `installed.json`. */
export interface InstalledFrom {
  /** The `owner/repo` on github.com whose release it is: ifw-core, unless IFW_PLUGIN_REPO named another. */
  repo: string;
  tag: string;
  version: string;
  /** The range of `ifw` versions it works with. Only the hardware lists and the vocabulary record it here; a plugin's manifest says. */
  ifw?: string;
  /** When it was installed, as an ISO time. */
  installed: string;
  /** Each file of the release, by name, with its SHA-256 (hex). */
  files: Record<string, string>;
}

export type PluginSource =
  | { kind: 'bundled' }
  | { kind: 'installed'; from: InstalledFrom }
  | { kind: 'path' };

export interface Plugin extends PluginManifest {
  dir: string;
  source: PluginSource;
}

/** The provenance file `ifw plugins add` writes in an installed plugin's folder. */
export const INSTALLED_FILE = 'installed.json';

/**
 * Where `ifw` keeps its own state: `IFW_HOME`, else `$XDG_DATA_HOME/ifw`, else
 * `~/.local/share/ifw`. Installed plugins are in its `plugins/` folder, one
 * folder per plugin, installed hardware lists in `registry/`,
 * and an installed vocabulary in `vocabulary/`.
 */
export function ifwHome(): string {
  if (process.env.IFW_HOME) return resolve(process.env.IFW_HOME);
  return join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'ifw');
}

export function pluginStore(): string {
  return join(ifwHome(), 'plugins');
}

const NAMESPACE = /^x-[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A plugin name, which is also the first part of its release tags and its folder in the store. */
export const PLUGIN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** major.minor.patch, with an optional pre-release; no build metadata. */
export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** Every file a manifest names, relative to its folder: schemas, the checks module and a mock seed. */
export function manifestFiles(manifest: PluginManifest): string[] {
  return [
    ...Object.values(manifest.schemas ?? {}),
    ...(manifest.checks ? [manifest.checks] : []),
    ...(manifest.seed?.type === 'mock' && typeof manifest.seed.file === 'string' ? [manifest.seed.file] : []),
  ];
}

export function checkManifest(value: unknown, origin: string): PluginManifest {
  const manifest = value as Partial<PluginManifest> | null;
  const problems: string[] = [];
  if (!manifest || typeof manifest !== 'object') throw new Error(`${origin} is not a plugin manifest`);
  if (typeof manifest.name !== 'string' || !manifest.name) problems.push('`name` is required');
  else if (!PLUGIN_NAME.test(manifest.name)) problems.push('`name` must be lowercase letters, digits and single hyphens');
  if (manifest.version !== undefined && !SEMVER.test(String(manifest.version))) problems.push('`version` must be a semver version, such as 1.2.0');
  if (manifest.ifw !== undefined && (typeof manifest.ifw !== 'string' || !parseRange(manifest.ifw))) problems.push('`ifw` must be a version range, such as `>=0.2.0`');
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

/** The plugin folders in `dir`: `dir` itself when it is one, else each child that is. */
function expand(dir: string): string[] {
  const base = dir.endsWith('/') ? dir : `${dir}/`;
  if (existsSync(`${base}plugin.json`)) return [base];
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .sort()
    .map((name) => `${base}${name}/`)
    .filter((child) => existsSync(`${child}plugin.json`));
}

/**
 * Plugin folders, in the order they are loaded: each bundled one, each
 * installed one, then each in `IFW_PLUGIN_PATH` (a plugin folder, or a folder
 * of them).
 */
function pluginDirs(): { dir: string; kind: PluginSource['kind'] }[] {
  const extra = (process.env.IFW_PLUGIN_PATH ?? '').split(delimiter).filter(Boolean).map((dir) => resolve(dir));
  return [
    ...expand(PLUGINS_DIR).map((dir) => ({ dir, kind: 'bundled' as const })),
    ...expand(pluginStore()).map((dir) => ({ dir, kind: 'installed' as const })),
    ...extra.flatMap(expand).map((dir) => ({ dir, kind: 'path' as const })),
  ];
}

/** The provenance of an installed plugin, or undefined when its `installed.json` is missing or unreadable. */
export function readInstalledFrom(dir: string): InstalledFrom | undefined {
  try {
    const from = JSON.parse(readFileSync(join(dir, INSTALLED_FILE), 'utf8')) as Partial<InstalledFrom>;
    return typeof from.repo === 'string' && typeof from.version === 'string' && typeof from.tag === 'string' ? (from as InstalledFrom) : undefined;
  } catch {
    return undefined;
  }
}

function sourceOf(dir: string, kind: PluginSource['kind']): PluginSource | undefined {
  if (kind !== 'installed') return { kind };
  const from = readInstalledFrom(dir);
  return from ? { kind, from } : undefined;
}

let loaded: Plugin[] | undefined;

export function plugins(): Plugin[] {
  if (!loaded) {
    const seen = new Set<string>();
    loaded = [];
    for (const { dir, kind } of pluginDirs()) {
      // A folder in the store without its provenance is a half-finished install: skip it.
      const source = sourceOf(dir, kind);
      if (!source) continue;
      const plugin: Plugin = { ...checkManifest(JSON.parse(readFileSync(`${dir}plugin.json`, 'utf8')), `${dir}plugin.json`), dir, source };
      // A later plugin with the same name (an installed release, or a site's working copy) replaces an earlier one.
      if (seen.has(plugin.name)) loaded = loaded.filter((other) => other.name !== plugin.name);
      seen.add(plugin.name);
      loaded.push(plugin);
    }
  }
  return loaded;
}

/** Forget the loaded plugins, so the next call reads the folders again (after an install). */
export function reloadPlugins(): void {
  loaded = undefined;
  bundled.clear();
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
