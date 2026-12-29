/**
 * Entry ids (spec section 6.2).
 *
 * An id is `ent_` plus 26 Crockford base32 characters. When a file has none,
 * every consumer computes the same fallback from three stable facts: the
 * forge's hostname, the repository's permanent numeric id, and the directory
 * holding the file. `ifw init` and `ifw fix` write that value into the file so
 * it survives a move. With no forge to ask, they mint a ULID instead.
 */
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { VERSION } from './paths.js';
import { pathInRepo, remoteUrl } from './git.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Crockford base32 of `bytes`, read left to right in 5-bit groups. */
function base32(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

/** `releases\\03_Turing_Machine\\` -> `releases/03_Turing_Machine`; the root is `.`. */
export function normalizeDir(dir: string): string {
  const cleaned = dir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').normalize('NFC');
  return cleaned === '' ? '.' : cleaned;
}

export function idKey(host: string, repoId: string | number, dir: string): string {
  return `${host.toLowerCase().replace(/^www\./, '')}:${String(repoId)}:${normalizeDir(dir)}`;
}

/** The fallback id every consumer computes for a file with no `id`. */
export function computeId(host: string, repoId: string | number, dir: string): string {
  const digest = createHash('sha256').update(idKey(host, repoId, dir), 'utf8').digest();
  return `ent_${base32(digest.subarray(0, 16)).slice(0, 26)}`;
}

/**
 * A new ULID-based id, for a file with no forge repository behind it. The
 * shared hardware lists mint theirs the same way, with their own prefix
 * (`mfr`, `dev`, `fam`, `plt`).
 */
export function mintId(now = Date.now(), prefix = 'ent'): string {
  let time = '';
  let rest = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[rest % 32] + time;
    rest = Math.floor(rest / 32);
  }
  return `${prefix}_${time}${base32(randomBytes(10))}`;
}

/** `<prefix>_` and 26 Crockford base32 characters. */
export const idPattern = (prefix: string): RegExp => new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`);

export const ID_PATTERN = idPattern('ent');

export type ForgeKind = 'github' | 'gitlab' | 'forgejo';

export interface Forge {
  host: string;
  /** Undefined for a host that may be a self-hosted forge; `probeForge` finds out. */
  kind?: ForgeKind;
  /** `owner/repo`, or a longer group path on GitLab. */
  path: string;
}

/**
 * Hosts known without asking. Self-hosted GitLab and Forgejo/Gitea instances
 * also count when their API answers as one of the three (spec §4.4).
 */
export const KNOWN_FORGES: Record<string, ForgeKind> = {
  'github.com': 'github',
  'gitlab.com': 'gitlab',
  'codeberg.org': 'forgejo',
};

/** The forge a remote URL points at. `kind` is unset for a host that is not one of the known ones. */
export function parseForge(remote: string | undefined): Forge | undefined {
  if (!remote) return undefined;
  let url: URL;
  try {
    url = new URL(remote);
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(url.protocol)) return undefined;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.replace(/^\/+|\/+$/g, '');
  if (path.split('/').length < 2) return undefined;
  return { host, kind: KNOWN_FORGES[host], path };
}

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
 * Asks the forge, so `ifw` only calls this from `init` and `fix`.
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
