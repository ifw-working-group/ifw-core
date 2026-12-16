/**
 * Reading the two kinds of file, an entry (`info.yaml`) and shared defaults
 * (`.ifw.yaml`), from disk. Parsing itself is in `parse.ts`, which the library
 * (`core.ts`) exports without this module's disk access.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DEFAULTS_FILENAMES, ENTRY_FILENAMES, parseInfo, type FileKind, type InfoDocument } from './parse.js';

export * from './parse.js';

export async function loadInfo(file: string, kind?: FileKind): Promise<InfoDocument> {
  return { ...parseInfo(file, await readFile(file, 'utf8'), kind), dir: dirname(resolve(file)) };
}

/** The entry file in `dir`: `info.yaml` or `info.yml`. Both is reported by the checks. */
export function findInfoFile(dir: string): string | undefined {
  for (const name of ENTRY_FILENAMES) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function findDefaultsFile(dir: string): string | undefined {
  for (const name of DEFAULTS_FILENAMES) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}
