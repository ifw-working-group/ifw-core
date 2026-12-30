/**
 * Entry ids (spec §4.4) that need git or the forge: where a file's repository
 * is, its forge's numeric id, and the id to pin. The pure parts (computing the
 * fallback id, parsing a forge URL) are in `id.ts`, which the library exports.
 */
import { execFileSync } from 'node:child_process';
import { computeId, KNOWN_FORGES, mintId, normalizeDir, parseForge, type Forge, type ForgeKind } from './id.js';
import { VERSION } from './paths.js';
import { pathInRepo, remoteUrl } from './git.js';

export * from './id.js';

const probed = new Map<string, Promise<ForgeKind | undefined>>();

/**
 * Whether a host's API answers as GitLab or Forgejo/Gitea. Asks the host, so
 * `ifw` only calls this from `init`, `fix` and `check --online`.
 */
export function probeForge(host: string): Promise<ForgeKind | undefined> {
  const known = KNOWN_FORGES[host];
  if (known) return Promise.resolve(known);
  let pending = probed.get(host);
  if (!pending) {
    pending = (async () => {
      const answers = async (url: string, test: (body: unknown) => boolean) => {
        try {
          const response = await fetch(url, {
            headers: { accept: 'application/json', 'user-agent': `ifw/${VERSION}` },
            signal: AbortSignal.timeout(8_000),
          });
          return response.ok && test(await response.json());
        } catch {
          return false;
        }
      };
      if (await answers(`https://${host}/api/v1/version`, (body) => typeof (body as { version?: unknown })?.version === 'string')) {
        return 'forgejo';
      }
      if (await answers(`https://${host}/api/v4/projects?per_page=1`, (body) => Array.isArray(body))) return 'gitlab';
      return undefined;
    })();
    probed.set(host, pending);
  }
  return pending;
}

/** A forge with its kind filled in by asking the host, or undefined when it is not a recognised forge. */
export async function recogniseForge(forge: Forge | undefined): Promise<(Forge & { kind: ForgeKind }) | undefined> {
  if (!forge) return undefined;
  const kind = forge.kind ?? (await probeForge(forge.host));
  return kind ? { ...forge, kind } : undefined;
}

export interface RepoLocation {
  /** https URL of the `origin` remote. */
  remote?: string;
  forge?: Forge;
  /** Directory of the metadata file relative to the repo root, `.` at the root. */
  dir: string;
}

/** Where a metadata file's directory sits: its remote, forge and path in the repo. */
export function locateRepo(dir: string): RepoLocation {
  const inRepo = pathInRepo(dir);
  const remote = inRepo !== undefined ? remoteUrl(dir) : undefined;
  return { remote, forge: parseForge(remote), dir: normalizeDir(inRepo ?? '.') };
}

async function getJson(url: string): Promise<{ id?: unknown }> {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': `ifw/${VERSION}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return (await response.json()) as { id?: unknown };
}

/**
 * The forge's permanent numeric id for a repository. It survives renames and
 * transfers, which is why the fallback id is built on it and not on the URL.
 * Asks the forge, so `ifw` only calls this from `init`, `fix` and
 * when `publish <site>` sends a request.
 */
export async function fetchRepoId(forge: Forge & { kind: ForgeKind }): Promise<string> {
  let id: unknown;
  if (forge.kind === 'github') {
    try {
      // `gh` is signed in, so this also works for private repositories.
      id = execFileSync('gh', ['api', `repos/${forge.path}`, '--jq', '.id'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      id = (await getJson(`https://api.github.com/repos/${forge.path}`)).id;
    }
  } else if (forge.kind === 'gitlab') {
    id = (await getJson(`https://${forge.host}/api/v4/projects/${encodeURIComponent(forge.path)}`)).id;
  } else {
    id = (await getJson(`https://${forge.host}/api/v1/repos/${forge.path}`)).id;
  }
  if (!/^\d+$/.test(String(id))) throw new Error(`${forge.host} did not return a numeric id for ${forge.path}`);
  return String(id);
}

export interface PinnedId {
  id: string;
  /** `computed`: the shared fallback. `minted`: a new ULID. */
  how: 'computed' | 'minted';
  /** Why a ULID was minted, for the message. */
  reason?: string;
  /** What a computed id was computed from (spec §4.4). */
  parts?: { forge: string; repoId: string; dir: string };
}

/**
 * The id to write into a file: the computed fallback when the repository is
 * on a recognised forge and it answers, otherwise a minted ULID.
 */
export async function pinId(dir: string, options: { offline?: boolean } = {}): Promise<PinnedId> {
  const location = locateRepo(dir);
  if (!location.forge) {
    return { id: mintId(), how: 'minted', reason: location.remote ? `${location.remote} is not a forge repository URL` : 'there is no forge remote yet' };
  }
  if (options.offline) return { id: mintId(), how: 'minted', reason: 'running offline' };
  const forge = await recogniseForge(location.forge);
  if (!forge) return { id: mintId(), how: 'minted', reason: `${location.forge.host} is not a recognised forge` };
  try {
    const repoId = await fetchRepoId(forge);
    return { id: computeId(forge.host, repoId, location.dir), how: 'computed', parts: { forge: forge.host, repoId, dir: location.dir } };
  } catch (error) {
    return { id: mintId(), how: 'minted', reason: `could not read the repository id (${(error as Error).message})` };
  }
}
