import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Package root. This file sits at src/lib/ under tsx and dist/lib/ once built,
 * so two levels up is the package root either way.
 */
export const PKG_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The spec's JSON Schemas live at the root of this repo, and `ifw` reads them
 * from there so there is one copy. A packed copy of the package carries its
 * own `schemas/` (copied in by `prepack`), which wins when present.
 */
const BUNDLED_SCHEMAS = existsSync(`${PKG_ROOT}schemas/info/v1.json`)
  ? `${PKG_ROOT}schemas/`
  : fileURLToPath(new URL('../../../../schemas/', import.meta.url));

/** The schemas `ifw` checks against; `IFW_SCHEMAS` names another directory laid out the same way. */
export const SCHEMAS_DIR = process.env.IFW_SCHEMAS ? `${process.env.IFW_SCHEMAS.replace(/\/$/, '')}/` : BUNDLED_SCHEMAS;

/** The governed `features` vocabulary; `IFW_VOCABULARY` names another file (an empty value: none). */
export const VOCABULARY_FILE = process.env.IFW_VOCABULARY ?? `${BUNDLED_SCHEMAS}../vocabulary/features.json`;

/** The files a release of the vocabulary is: its terms, and its version and `ifw` range. */
export const VOCABULARY_ASSET = 'features.json';
export const VOCABULARY_MANIFEST = 'manifest.json';

let vocabularyFile = VOCABULARY_FILE;

/** Where the vocabulary is read from: VOCABULARY_FILE, unless `useVocabularyFile` named another. */
export const currentVocabularyFile = (): string => vocabularyFile;

/** Read the vocabulary from another file; call it before it is first read. For the CLI only, like `useRegistryDir`. */
export function useVocabularyFile(file: string): void {
  vocabularyFile = file;
}

/** Whether this is a packed copy of the package, which carries its own `registry/` (copied in by `prepack`), or a checkout. */
export const PACKED = existsSync(`${PKG_ROOT}registry/`);

/**
 * The shared hardware lists (manufacturers, devices, families, platforms), one
 * YAML file per record: a packed copy's own, or those at the root of this
 * repo. `IFW_REGISTRY` names another directory.
 */
export const REGISTRY_DIR =
  process.env.IFW_REGISTRY ?? (PACKED ? `${PKG_ROOT}registry/` : fileURLToPath(new URL('../../../../registry/', import.meta.url)));

/** The file a release of the hardware lists is: their version, and every record. */
export const REGISTRY_ASSET = 'registry.json';

/** The small file next to it: the version and `ifw` range alone, so finding a release this `ifw` can read is cheap. */
export const REGISTRY_MANIFEST = 'manifest.json';

let registryDir = REGISTRY_DIR;

/** Where the hardware lists are read from: REGISTRY_DIR, unless `useRegistryDir` named another. */
export const currentRegistryDir = (): string => registryDir;

/**
 * Read the hardware lists from another directory; call it before they are
 * first read. The CLI does at startup, with an installed release that is newer
 * than its own copy (registry-store.ts). The library never does, so what it
 * returns doesn't depend on the machine it runs on.
 */
export function useRegistryDir(dir: string): void {
  registryDir = dir;
}

export const DATA_DIR = `${PKG_ROOT}data/`;
export const PLUGINS_DIR = `${PKG_ROOT}plugins/`;
export const SKILLS_DIR = `${PKG_ROOT}skills/`;
export const GUIDE_FILE = `${PKG_ROOT}guide/author-guide.md`;

/** The GitHub topic crawlers search for (spec §4.5). */
export const DISCOVERY_TOPIC = 'instrument-firmware';

export const VERSION: string = (
  JSON.parse(readFileSync(`${PKG_ROOT}package.json`, 'utf8')) as { version: string }
).version;
