/**
 * Seeds: a site's existing listing of a project, as a starting point for
 * `ifw init --for <site>`.
 *
 * Catalog sites list many projects whose authors never wrote an `info.yaml`.
 * When an author writes one, a seed lets them start from the facts the site
 * already has instead of from nothing. A seed is not the site's page: `ifw`
 * keeps only core facts, whatever the site sends, so the site's own opinions
 * (status, quality, risk, its `x-<site>` block) can never end up in the file
 * as the author's own statements. What `init` detects in the repo wins over a
 * seed, and every seeded value is marked for the author to check.
 *
 * The response a site serves:
 *
 *   { "site": "examplesite", "url": "https://…/listing",
 *     "fields": { <core fields> },
 *     "references": { "description": "the site's own prose" } }
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PinnedId } from './identity.js';
import { VERSION } from './paths.js';
import type { Plugin, SeedConfig } from './plugins.js';
import { entryFields, specValidator } from './schema.js';

type Json = Record<string, unknown>;

/** A field a seed sent that `ifw` did not keep, and why. */
export interface Dropped {
  field: string;
  why: string;
}

export interface Seed {
  /** The plugin's name: what the `# from <site>` marks say. */
  site: string;
  /** The site's listing of the project, when it said where that is. */
  url?: string;
  /** Core fields only, with nothing only the author can state. */
  fields: Json;
  dropped: Dropped[];
  /** The site's own prose about the project: shown for reference, never used as a value. */
  description?: string;
}

export type SeedResult =
  | { status: 'found'; seed: Seed }
  /** The site does not list the project (HTTP 404 or 410). */
  | { status: 'not-listed' }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; reason: string };

export interface SeedOptions {
  /** `--offline`: contact no site. */
  offline?: boolean;
  /** For tests. */
  fetch?: typeof fetch;
}

/** Fields only the author writes. A site may know them, but they are its word, not the author's. */
const ATTESTATIONS: Record<string, string> = {
  draft: 'only the author decides whether the entry is ready',
  listing: 'only the author can ask sites not to list the project',
  project_status: "the author's own word on the project",
  releases: 'consumers read releases from the forge; only the author lists versions it lacks',
  deprecated: 'only the author can declare end of life',
  superseded_by: 'goes with `deprecated`, which only the author can declare',
  version_status: "the author's own word on a version",
};

/** Fields `ifw` writes itself. */
const OWN = new Set(['schema', 'id']);

/** Fields the core schema defines at the top of the file; the rest are in `$defs/overridable`. */
const TOP_LEVEL = new Set(['schema', 'id', 'name', 'kind', 'recommended_version', 'release_tags', 'releases', 'versions']);

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function firstError(validate: ReturnType<typeof specValidator>): string {
  const error = validate.errors?.[0];
  if (!error) return 'not a valid value';
  return `not a valid value${error.instancePath ? ` at ${error.instancePath}` : ''}: ${error.message ?? 'invalid'}`;
}

/** `hosts` items without `tested`; an item left with only `device` becomes its slug. Invalid items are dropped. */
function cleanHosts(value: unknown, path: string, dropped: Dropped[]): unknown {
  if (!Array.isArray(value)) return value;
  const ref = specValidator('info', '#/$defs/hardwareRef');
  const host = specValidator('info', '#/$defs/host');
  const kept: unknown[] = [];
  value.forEach((raw, index) => {
    let item = raw;
    if (isObject(item) && 'tested' in item) {
      const { tested: _tested, ...rest } = item;
      dropped.push({ field: `${path}[${index}].tested`, why: 'what was tested is for the author to say' });
      item = rest;
    }
    if (isObject(item) && Object.keys(item).length === 1 && typeof item.device === 'string') item = item.device;
    if (typeof item === 'string' ? ref(item) : host(item)) kept.push(item);
    else dropped.push({ field: `${path}[${index}]`, why: `${JSON.stringify(item)} is ${firstError(typeof item === 'string' ? ref : host)}` });
  });
  return kept;
}

/** `works_with` items that are valid; the rest are dropped. */
function cleanWorksWith(value: unknown, path: string, dropped: Dropped[]): unknown {
  if (!Array.isArray(value)) return value;
  const item = specValidator('info', '#/$defs/worksWith');
  return value.filter((raw, index) => {
    if (item(raw)) return true;
    dropped.push({ field: `${path}[${index}]`, why: `${JSON.stringify(raw)} is ${firstError(item)}` });
    return false;
  });
}

/** One layer of fields (the entry, or one `versions` override): the rules that apply at any depth. */
function cleanLayer(fields: Json, path: string, dropped: Dropped[], core: Set<string>): Json {
  const out: Json = {};
  for (const [key, value] of Object.entries(fields)) {
    const field = path ? `${path}.${key}` : key;
    if (value === null || value === undefined) continue;
    if (key.startsWith('x-')) {
      dropped.push({ field, why: "a site's own block: only the author writes one" });
      continue;
    }
    if (ATTESTATIONS[key]) {
      dropped.push({ field, why: ATTESTATIONS[key]! });
      continue;
    }
    if (!core.has(key)) {
      dropped.push({ field, why: path ? 'not a field a version may override' : 'not a core field' });
      continue;
    }
    if (OWN.has(key)) {
      dropped.push({ field, why: 'ifw writes this itself' });
      continue;
    }
    let kept: unknown = value;
    if (key === 'hosts') kept = cleanHosts(value, field, dropped);
    else if (key === 'works_with') kept = cleanWorksWith(value, field, dropped);
    else if (key === 'versions' && isObject(value)) {
      const versions: Json = {};
      for (const [version, override] of Object.entries(value)) {
        if (!isObject(override)) continue;
        const cleaned = cleanLayer(override, `${field}[${JSON.stringify(version)}]`, dropped, VERSION_FIELDS());
        if (Object.keys(cleaned).length) versions[version] = cleaned;
      }
      kept = versions;
    }
    if (Array.isArray(kept) && !kept.length) continue;
    if (isObject(kept) && !Object.keys(kept).length) continue;
    const fragment = path ? `#/$defs/versionOverride` : TOP_LEVEL.has(key) ? `#/properties/${key}` : `#/$defs/overridable/properties/${key}`;
    const validate = specValidator('info', fragment);
    const ok = path ? validate({ [key]: kept }) : validate(kept);
    if (!ok) {
      dropped.push({ field, why: firstError(validate) });
      continue;
    }
    out[key] = kept;
  }
  return out;
}

/** The fields a `versions` override may set: the overridable ones. */
const VERSION_FIELDS = (): Set<string> => {
  const top = new Set(TOP_LEVEL);
  return new Set(entryFields().filter((key) => !top.has(key)));
};

/**
 * Keeps what a site may seed and lists the rest. Applied to every response,
 * whatever the site sends: core fields only, never the author's attestations,
 * and values that pass the core schema.
 */
export function cleanSeed(raw: unknown, site: string): Seed {
  if (!isObject(raw) || !isObject(raw.fields)) throw new Error('the response is not a seed: it needs a `fields` object');
  const dropped: Dropped[] = [];
  const fields = cleanLayer(raw.fields, '', dropped, new Set(entryFields()));
  const references = isObject(raw.references) ? raw.references : {};
  const description = typeof references.description === 'string' && references.description.trim() ? references.description.trim() : undefined;
  const url = typeof raw.url === 'string' && /^https?:\/\//.test(raw.url) ? raw.url : undefined;
  return { site, url, fields, dropped, description };
}

export interface SeedVariables {
  id: string;
  forge?: string;
  repo_id?: string;
  dir?: string;
}

/** A seed URL with its variables filled in. `{dir}` keeps its slashes; each part is URL-encoded. */
export function seedUrl(template: string, variables: SeedVariables): string {
  return template.replace(/\{(id|forge|repo_id|dir)\}/g, (_, name: keyof SeedVariables) => {
    const value = variables[name];
    if (value === undefined) throw new Error(`\`{${name}}\` is not known for this project`);
    return name === 'dir' ? value.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(value);
  });
}

async function mockSeed(plugin: Plugin, config: SeedConfig): Promise<SeedResult> {
  const raw = JSON.parse(await readFile(resolve(plugin.dir, config.file!), 'utf8')) as unknown;
  return { status: 'found', seed: cleanSeed(raw, plugin.name) };
}

async function httpSeed(plugin: Plugin, config: SeedConfig, pinned: PinnedId, options: SeedOptions): Promise<SeedResult> {
  if (options.offline) return { status: 'skipped', reason: 'running offline' };
  if (pinned.how !== 'computed' || !pinned.parts) {
    return { status: 'skipped', reason: 'the entry id is newly minted, so no site lists it under that id yet' };
  }
  const url = seedUrl(config.url!, { id: pinned.id, forge: pinned.parts.forge, repo_id: pinned.parts.repoId, dir: pinned.parts.dir });
  const response = await (options.fetch ?? fetch)(url, {
    headers: { accept: 'application/json', 'user-agent': `ifw/${VERSION}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404 || response.status === 410) return { status: 'not-listed' };
  if (!response.ok) return { status: 'failed', reason: `${url} returned HTTP ${response.status}` };
  return { status: 'found', seed: cleanSeed(await response.json(), plugin.name) };
}

/**
 * A site's listing of the project, cleaned. Only `ifw init --for` calls this,
 * after the entry id is known. It never throws: a site that is down or sends
 * something else is a `failed` result, and `init` carries on without it.
 */
export async function fetchSeed(plugin: Plugin, pinned: PinnedId, options: SeedOptions = {}): Promise<SeedResult> {
  const config = plugin.seed;
  if (!config) return { status: 'skipped', reason: `${plugin.name} offers no seed` };
  try {
    return config.type === 'mock' ? await mockSeed(plugin, config) : await httpSeed(plugin, config, pinned, options);
  } catch (error) {
    return { status: 'failed', reason: (error as Error).message };
  }
}
