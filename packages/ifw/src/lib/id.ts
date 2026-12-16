/**
 * Entry ids (spec §4.4), and which forge a repository URL is on. Pure: no
 * disk, no network. `identity.ts` adds asking git and the forge.
 *
 * An id is `ent_` plus 26 Crockford base32 characters. When a file has none,
 * every consumer computes the same fallback from three stable facts: the
 * forge's hostname, the repository's permanent numeric id, and the directory
 * holding the file (`computeId`). `ifw init` and `ifw fix` write that value
 * into the file so it survives a move. With no forge to ask, they mint a ULID.
 */
import { createHash, randomBytes } from 'node:crypto';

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
