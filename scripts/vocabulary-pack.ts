/**
 * Lays the `features` vocabulary out as the assets of its release:
 *
 *   pnpm vocabulary:pack [--vocabulary <dir>] [--out <dir>]   (default: vocabulary/.release/)
 *
 * Writes `features.json`, with the version from vocabulary/package.json
 * written in, and a `manifest.json` with only the package's `name`, `version`
 * and `ifw` range. `ifw vocabulary update` reads both
 * (vocabulary-install.ts in packages/ifw). The schema site serves the same
 * `features.json` (build-site.ts). Bumpy's publish step runs this and uploads
 * the result (`ifw-vocabulary` in .bumpy/_config.json).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VOCABULARY_ASSET, VOCABULARY_MANIFEST } from '../packages/ifw/src/lib/paths.js';
import { checkVocabularyManifest, checkVocabularyFile } from '../packages/ifw/src/lib/vocabulary-install.js';

/** The files of a release of the vocabulary in `dir`, by name. Throws when it isn't fit to release. */
export function releaseFiles(dir: string): Record<string, string> {
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
  const { name, version, ifw } = read('package.json');
  const manifest = checkVocabularyManifest({ name, version, ifw }, join(dir, 'package.json'));
  const source = read(VOCABULARY_ASSET);
  if (source.version !== undefined) throw new Error(`${join(dir, VOCABULARY_ASSET)}: leave out \`version\`; it is in package.json, and a release writes it in.`);
  if (typeof source.$schema !== 'string') throw new Error(`${join(dir, VOCABULARY_ASSET)}: \`$schema\` must name the vocabulary's schema.`);
  const { terms } = checkVocabularyFile({ ...source, version: manifest.version }, manifest.version, join(dir, VOCABULARY_ASSET));
  // One term per line, as in the source.
  const lines = terms.map((term) => `    ${JSON.stringify(term)}`).join(',\n');
  return {
    [VOCABULARY_ASSET]: `{\n  "$schema": ${JSON.stringify(source.$schema)},\n  "version": ${JSON.stringify(manifest.version)},\n  "terms": [\n${lines}\n  ]\n}\n`,
    [VOCABULARY_MANIFEST]: `${JSON.stringify(manifest)}\n`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string): string => {
    const at = args.indexOf(name);
    return at === -1 ? fallback : resolve(args[at + 1]!);
  };
  const dir = option('--vocabulary', fileURLToPath(new URL('../vocabulary/', import.meta.url)));
  const out = option('--out', join(dir, '.release'));
  try {
    const files = releaseFiles(dir);
    // Only these files are written: `--out` may name a folder that holds others.
    mkdirSync(out, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
    const { name, version } = JSON.parse(files[VOCABULARY_MANIFEST]!) as { name: string; version: string };
    console.log(`packed ${name}@${version} in ${out}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
