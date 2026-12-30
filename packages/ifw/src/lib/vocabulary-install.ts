/**
 * The `features` vocabulary as versioned GitHub releases of ifw-core, so new
 * terms reach authors without a release of `ifw`. They are released the way
 * the hardware lists are (registry-install.ts): `vocabulary/` is a private
 * workspace package, `ifw-vocabulary`, and each version is one GitHub release
 * tagged `ifw-vocabulary@<version>`. It has two assets (`pnpm
 * vocabulary:pack`): `features.json`, and a `manifest.json` with the version
 * and the range of `ifw` it works with. The range is kept out of
 * `features.json`, whose schema has no place for it; that also lets `ifw` read
 * it before it downloads the terms.
 *
 * `ifw vocabulary update` installs the newest release this `ifw` can read;
 * vocabulary-store.ts says where, and when it is used.
 */
import { VERSION, VOCABULARY_ASSET, VOCABULARY_MANIFEST } from './paths.js';
import { downloadAsset, writeInstall, type PluginRelease, type ReleaseClient } from './plugin-install.js';
import { SEMVER } from './plugins.js';
import { isMap } from './resolve.js';
import { compareVersions, parseRange, worksWith } from './versions.js';
import { vocabularyStore } from './vocabulary-store.js';
import { VOCABULARY_PACKAGE, type FeatureTerm, type Vocabulary } from './vocabulary.js';

/** A release's `manifest.json`. */
export interface VocabularyManifest {
  name: typeof VOCABULARY_PACKAGE;
  version: string;
  /** The range of `ifw` versions that can read this vocabulary, when a change to it needs a newer one. */
  ifw?: string;
}

export function checkVocabularyManifest(value: unknown, origin: string): VocabularyManifest {
  if (!isMap(value)) throw new Error(`${origin} is not a JSON object.`);
  const problems: string[] = [];
  if (value.name !== VOCABULARY_PACKAGE) problems.push(`\`name\` must be \`${VOCABULARY_PACKAGE}\``);
  if (typeof value.version !== 'string' || !SEMVER.test(value.version)) problems.push('`version` must be a semver version');
  if (value.ifw !== undefined && (typeof value.ifw !== 'string' || !parseRange(value.ifw))) problems.push('`ifw` must be a version range, such as `>=0.3.0`');
  if (problems.length) throw new Error(`${origin} is not a release of the vocabulary: ${problems.join('; ')}.`);
  return value as unknown as VocabularyManifest;
}

const isStrings = (value: unknown): boolean => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Whether a term has what `ifw` reads. Fields it doesn't know are left alone: a newer vocabulary may have more. */
const isTerm = (value: unknown): value is FeatureTerm =>
  isMap(value) &&
  typeof value.term === 'string' &&
  typeof value.definition === 'string' &&
  isStrings(value.aliases) &&
  (value.requires_one_of === undefined || isStrings(value.requires_one_of));

export function checkVocabularyFile(value: unknown, version: string, origin: string): Vocabulary {
  if (!isMap(value)) throw new Error(`${origin} is not a JSON object.`);
  if (value.version !== version) throw new Error(`${origin} says version ${String(value.version)}, not ${version}.`);
  if (!Array.isArray(value.terms) || !value.terms.length || !value.terms.every(isTerm)) throw new Error(`${origin}: \`terms\` must be a list of terms.`);
  return value as unknown as Vocabulary;
}

export interface VocabularyCandidate {
  version: string;
  release: PluginRelease;
}

/** The releases of the vocabulary among a repo's releases, newest first: no drafts, no pre-releases. */
export function vocabularyReleases(releases: PluginRelease[]): VocabularyCandidate[] {
  const prefix = `${VOCABULARY_PACKAGE}@`;
  const complete = (release: PluginRelease) => [VOCABULARY_ASSET, VOCABULARY_MANIFEST].every((name) => release.assets.some((asset) => asset.name === name));
  return releases
    .filter((release) => release.tag.startsWith(prefix) && !release.draft && !release.prerelease && complete(release))
    .map((release) => ({ version: release.tag.slice(prefix.length), release }))
    .filter(({ version }) => SEMVER.test(version) && !version.includes('-'))
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0);
}

export interface VocabularyUpdate {
  installed?: { version: string; terms: number };
  /** Newer releases passed over, newest first, because this `ifw` is outside their range. */
  skipped: { version: string; ifw: string }[];
}

/** Install the first of `candidates` (newest first) that this `ifw` can read. */
export async function installVocabulary(client: ReleaseClient, repo: string, candidates: VocabularyCandidate[], ifwVersion = VERSION): Promise<VocabularyUpdate> {
  const skipped: VocabularyUpdate['skipped'] = [];
  for (const { version, release } of candidates) {
    const origin = `${repo} ${release.tag}`;
    const fetch = async (name: string): Promise<{ bytes: Uint8Array; value: unknown }> => {
      const bytes = await downloadAsset(client, release.assets.find((asset) => asset.name === name)!, origin);
      try {
        return { bytes, value: JSON.parse(new TextDecoder().decode(bytes)) };
      } catch {
        throw new Error(`${origin}: ${name} is not JSON.`);
      }
    };
    const manifest = await fetch(VOCABULARY_MANIFEST);
    const { version: said, ifw } = checkVocabularyManifest(manifest.value, `${origin} ${VOCABULARY_MANIFEST}`);
    if (said !== version) throw new Error(`${origin}: ${VOCABULARY_MANIFEST} says version ${said}, not ${version}.`);
    if (ifw && !worksWith(ifw, ifwVersion)) {
      skipped.push({ version, ifw });
      continue;
    }
    const features = await fetch(VOCABULARY_ASSET);
    const { terms } = checkVocabularyFile(features.value, version, `${origin} ${VOCABULARY_ASSET}`);
    await writeInstall(vocabularyStore(), new Map([[VOCABULARY_ASSET, features.bytes]]), { repo, tag: release.tag, version, ...(ifw ? { ifw } : {}) });
    return { installed: { version, terms: terms.length }, skipped };
  }
  return { skipped };
}
