/**
 * Which copy of the `features` vocabulary the CLI reads, chosen the way
 * registry-store.ts chooses the hardware lists: the package's own copy, or a
 * newer release `ifw vocabulary update` (vocabulary-install.ts) put in
 * `vocabulary/` in ifw's own folder. A checkout always uses its own.
 *
 * `cli.ts` loads this for every command, so it stays free of the YAML parser
 * and Ajv.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PACKED, VERSION, VOCABULARY_ASSET, VOCABULARY_FILE } from './paths.js';
import { ifwHome, readInstalledFrom, type InstalledFrom } from './plugins.js';
import { registryVersion } from './registry-store.js';
import { compareVersions, worksWith } from './versions.js';

/** Where `ifw vocabulary update` installs the vocabulary. */
export const vocabularyStore = (): string => join(ifwHome(), 'vocabulary');

/** The installed `features.json`. */
export const installedVocabularyFile = (): string => join(vocabularyStore(), VOCABULARY_ASSET);

/**
 * The installed vocabulary, when there is one and it is as it was installed. A damaged one counts as not installed, so `ifw` uses its own copy
 * and `update` installs it again.
 */
export function installedVocabulary(): InstalledFrom | undefined {
  const from = readInstalledFrom(vocabularyStore());
  try {
    const bytes = readFileSync(installedVocabularyFile());
    return from?.files?.[VOCABULARY_ASSET] === createHash('sha256').update(bytes).digest('hex') ? from : undefined;
  } catch {
    return undefined;
  }
}

/** The version of the copy `file` is in, from the package.json next to it. */
export const versionBeside = (file: string): string | undefined => registryVersion(dirname(file));

/** The installed vocabulary when it is newer than `bundledFile` and this `ifw` can read it, else `bundledFile`. */
export function chooseVocabularyFile(bundledFile: string, ifwVersion = VERSION): string {
  const installed = installedVocabulary();
  if (!installed || !worksWith(installed.ifw, ifwVersion)) return bundledFile;
  const newer = (compareVersions(installed.version, versionBeside(bundledFile) ?? '0.0.0') ?? 0) > 0;
  return newer ? installedVocabularyFile() : bundledFile;
}

/** Whether an installed vocabulary can stand in for VOCABULARY_FILE: not for a checkout's, or the one `IFW_VOCABULARY` names. */
export const usesInstalledVocabulary = (): boolean => PACKED && process.env.IFW_VOCABULARY === undefined;

/** The file the CLI reads the vocabulary from. */
export const activeVocabularyFile = (): string => (usesInstalledVocabulary() ? chooseVocabularyFile(VOCABULARY_FILE) : VOCABULARY_FILE);
