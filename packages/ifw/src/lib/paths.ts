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

/**
 * The shared hardware lists (manufacturers, devices, families, platforms), one
 * YAML file per record. They live at the root of this repo; a packed copy of
 * the package carries its own `registry/` (copied in by `prepack`).
 */
export const REGISTRY_DIR =
  process.env.IFW_REGISTRY ??
  (existsSync(`${PKG_ROOT}registry/`) ? `${PKG_ROOT}registry/` : fileURLToPath(new URL('../../../../registry/', import.meta.url)));

export const DATA_DIR = `${PKG_ROOT}data/`;
export const PLUGINS_DIR = `${PKG_ROOT}plugins/`;
export const SKILLS_DIR = `${PKG_ROOT}skills/`;
export const GUIDE_FILE = `${PKG_ROOT}guide/author-guide.md`;

/** The GitHub topic crawlers search for (spec §4.5). */
export const DISCOVERY_TOPIC = 'instrument-firmware';

export const VERSION: string = (
  JSON.parse(readFileSync(`${PKG_ROOT}package.json`, 'utf8')) as { version: string }
).version;
