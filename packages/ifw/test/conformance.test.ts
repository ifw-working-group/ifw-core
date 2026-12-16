/**
 * The conformance fixtures (conformance/ at the repo root): each case is a
 * repo of files, maybe a release list, and what every consumer must make of
 * the entry. This runs the library (`instrument-firmware/core`) against them.
 *
 * `UPDATE_CONFORMANCE=1 pnpm test` rewrites the expected files: review the
 * diff before committing it, since it changes what every consumer must do.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../conformance/', import.meta.url));

// The cases are pinned to the repo's own vocabulary and hardware lists, whatever the test script sets.
process.env.IFW_VOCABULARY = fileURLToPath(new URL('../../../vocabulary/features.json', import.meta.url));
delete process.env.IFW_REGISTRY;
const { ingest, parseInfo, DEFAULTS_FILENAMES, ENTRY_FILENAMES } = await import('../src/core.js');

interface Case {
  description: string;
  /** The entry's directory in `repo/`, posix, `.` for the root. Default `.`. */
  entry?: string;
  /** How many entries the repo has. Default 1. */
  entries?: number;
  /** Resolve for this version. */
  version?: string;
}

const read = (path: string): string | undefined => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);

/** The first of `names` in `dir`, as a path relative to `repo` and its text. */
function find(repo: string, dir: string, names: readonly string[]): { file: string; text: string } | undefined {
  for (const name of names) {
    const text = read(join(repo, dir, name));
    if (text !== undefined) return { file: posix.join(dir, name), text };
  }
  return undefined;
}

function runCase(dir: string) {
  const spec = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8')) as Case;
  const repo = join(dir, 'repo');
  const entryDir = spec.entry ?? '.';
  const parts = entryDir === '.' ? [] : entryDir.split('/');
  const defaults = [];
  for (let i = 0; i <= parts.length; i++) {
    const found = find(repo, posix.join('.', ...parts.slice(0, i)), DEFAULTS_FILENAMES);
    if (found) defaults.push(parseInfo(found.file, found.text, 'defaults'));
  }
  const entryFile = find(repo, entryDir, ENTRY_FILENAMES);
  if (!entryFile) throw new Error(`${dir}: no info.yaml in repo/${entryDir}`);
  const releases = read(join(dir, 'releases.json'));
  const result = ingest(
    {
      entry: parseInfo(entryFile.file, entryFile.text, 'entry'),
      defaults,
      ...(releases ? { releases: JSON.parse(releases) } : {}),
      ...(spec.entries ? { entries: spec.entries } : {}),
      ...(spec.version ? { version: spec.version } : {}),
    },
    { files: (path) => existsSync(join(repo, entryDir, path)) },
  );
  return { description: spec.description, result };
}

const cases = readdirSync(join(ROOT, 'cases'))
  .filter((name) => statSync(join(ROOT, 'cases', name)).isDirectory())
  .sort();

describe('conformance fixtures', () => {
  test('there are cases', () => assert.ok(cases.length >= 10));
  for (const name of cases) {
    const dir = join(ROOT, 'cases', name);
    test(name, () => {
      const { result } = runCase(dir);
      // JSON round trip: the expected files are JSON, so compare what JSON can say.
      const actual = JSON.parse(JSON.stringify(result)) as unknown;
      const expectedPath = join(dir, 'expected.json');
      if (process.env.UPDATE_CONFORMANCE) writeFileSync(expectedPath, `${JSON.stringify(actual, null, 2)}\n`);
      assert.deepEqual(actual, JSON.parse(readFileSync(expectedPath, 'utf8')));
    });
  }
});
