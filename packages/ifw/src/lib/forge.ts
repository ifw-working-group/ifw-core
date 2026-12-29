/**
 * Reading a recognised forge's releases (spec §2.6): tags, publish dates and
 * the names of uploaded assets. `ifw check --online` uses them as the entry's
 * known releases, and to find a `release_asset` pattern that matches more than
 * one asset in a release. Nothing is written to the repo (spec §2.4).
 *
 * The forge is reached through a `ForgeClient`, so tests inject a fake.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Forge, ForgeKind } from './identity.js';
import { VERSION } from './paths.js';
import { isMap, type FieldMap } from './resolve.js';

const execFileP = promisify(execFile);

/** One file uploaded to a release. Forge-generated source archives are never listed. */
export interface ForgeAsset {
  name: string;
}

export interface ForgeRelease {
  tag: string;
  /** Publish date, `YYYY-MM-DD`, UTC. */
  date: string;
  draft?: boolean;
  /** Flagged as a pre-release on the forge (GitHub and Forgejo/Gitea; GitLab has no such flag). */
  prerelease?: boolean;
  assets: ForgeAsset[];
}

/** What `ifw check` needs from a forge. */
export interface ForgeClient {
  /** Every release, drafts included (callers filter them out). */
  releases(): Promise<ForgeRelease[]>;
}

const maps = (value: unknown): FieldMap[] => (Array.isArray(value) ? value.filter(isMap) : []);
const str = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const compact = <T>(items: (T | undefined)[]): T[] => items.filter((item): item is T => item !== undefined);

const toDate = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString().slice(0, 10);
};

const assetNames = (items: FieldMap[]): ForgeAsset[] => items.flatMap((asset) => (str(asset.name) ? [{ name: str(asset.name)! }] : []));

async function httpGet(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(url, {
    headers: { 'user-agent': `ifw/${VERSION}`, ...headers },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response;
}

/** Every page of a list endpoint, until a page comes back empty. */
async function pagedJson(url: string, pageParam: string, sizeParam: string, size: number, headers: Record<string, string> = {}): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 1; page <= 100; page++) {
    const sep = url.includes('?') ? '&' : '?';
    const body = (await (await httpGet(`${url}${sep}${sizeParam}=${size}&${pageParam}=${page}`, { accept: 'application/json', ...headers })).json()) as unknown;
    if (!Array.isArray(body) || body.length === 0) break;
    out.push(...body);
  }
  return out;
}

async function gh(args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await execFileP('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
    return stdout;
  } catch {
    return undefined;
  }
}

export function githubRelease(raw: unknown): ForgeRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const date = toDate(raw.published_at) ?? toDate(raw.created_at);
  if (!date) return undefined;
  return { tag: raw.tag_name, date, draft: raw.draft === true, prerelease: raw.prerelease === true, assets: assetNames(maps(raw.assets)) };
}

export function gitlabRelease(raw: unknown): ForgeRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const date = toDate(raw.released_at) ?? toDate(raw.created_at);
  if (!date) return undefined;
  return { tag: raw.tag_name, date, assets: assetNames(isMap(raw.assets) ? maps(raw.assets.links) : []) };
}

export function forgejoRelease(raw: unknown): ForgeRelease | undefined {
  if (!isMap(raw) || typeof raw.tag_name !== 'string') return undefined;
  const date = toDate(raw.published_at) ?? toDate(raw.created_at);
  if (!date) return undefined;
  return { tag: raw.tag_name, date, draft: raw.draft === true, prerelease: raw.prerelease === true, assets: assetNames(maps(raw.assets)) };
}

/** The real client for a recognised forge. */
export function createForgeClient(forge: Forge & { kind: ForgeKind }): ForgeClient {
  if (forge.kind === 'github') {
    const token = process.env.GITHUB_TOKEN;
    const headers: Record<string, string> = { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
    return {
      async releases() {
        // `gh` first (it is signed in, so private repos work), else unauthenticated.
        const out = await gh(['api', '--paginate', '--slurp', `repos/${forge.path}/releases?per_page=100`]);
        const raw = out ? (JSON.parse(out) as unknown[]).flat() : await pagedJson(`https://api.github.com/repos/${forge.path}/releases`, 'page', 'per_page', 100, headers);
        return compact(raw.map(githubRelease));
      },
    };
  }
  if (forge.kind === 'gitlab') {
    const api = `https://${forge.host}/api/v4/projects/${encodeURIComponent(forge.path)}`;
    return { releases: async () => compact((await pagedJson(`${api}/releases`, 'page', 'per_page', 100)).map(gitlabRelease)) };
  }
  const api = `https://${forge.host}/api/v1/repos/${forge.path}`;
  return { releases: async () => compact((await pagedJson(`${api}/releases`, 'page', 'limit', 50)).map(forgejoRelease)) };
}
