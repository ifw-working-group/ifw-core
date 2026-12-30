/**
 * Checks the `features` vocabulary (vocabulary/features.json) against its schema
 * (schemas/vocabulary/v1.json) and the rules the schema can't say: every term
 * and former name (`aliases`) names one term only, and none repeats a value a
 * spec-defined list already has (a `kind`, `tool_role`, `runtime`,
 * language…), because those are fields of their own, not features.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { parse } from 'yaml';
import { readVocabulary, renderTerms, TERMS_MD } from '../scripts/vocabulary-md.js';
import { releaseFiles } from '../scripts/vocabulary-pack.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(join(root, path), 'utf8'));

const addFormats = ((addFormatsModule as unknown as { default?: unknown }).default ??
  addFormatsModule) as (ajv: Ajv2020) => void;
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
for (const keyword of ['errorMessage', 'severity', 'vocabulary', 'formerFields']) ajv.addKeyword(keyword);

interface Term {
  term: string;
  group: string;
  definition: string;
  aliases: string[];
  requires_one_of?: string[];
}
const vocabulary = read('vocabulary/features.json') as { version?: string; terms: Term[] };

/** Every string in an `enum` anywhere in a schema. */
function enumValues(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) node.forEach((item) => enumValues(item, out));
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'enum' && Array.isArray(value)) value.forEach((v) => typeof v === 'string' && out.add(v));
      else enumValues(value, out);
    }
  }
  return out;
}

describe('features vocabulary', () => {
  test('as released, with the version from package.json, matches its schema', () => {
    const validate = ajv.compile(read('schemas/vocabulary/v1.json') as object);
    const released = JSON.parse(releaseFiles(join(root, 'vocabulary'))['features.json']!) as typeof vocabulary;
    assert.ok(validate(released), JSON.stringify(validate.errors, null, 2));
    assert.equal(released.version, (read('vocabulary/package.json') as { version: string }).version);
    assert.deepEqual(released.terms, vocabulary.terms);
  });

  test('leaves its version to package.json, which bumpy bumps', () => assert.equal(vocabulary.version, undefined));

  test('each term and former name names one term', () => {
    const owner = new Map<string, string>();
    const claim = (name: string, term: string) => {
      assert.ok(!owner.has(name), `\`${name}\` is used by \`${owner.get(name)}\` and \`${term}\``);
      owner.set(name, term);
    };
    for (const { term, aliases } of vocabulary.terms) [term, ...aliases].forEach((name) => claim(name, term));
  });

  test('requires_one_of names other terms', () => {
    const known = new Set(vocabulary.terms.map((t) => t.term));
    for (const { term, requires_one_of = [] } of vocabulary.terms) {
      for (const other of requires_one_of) {
        assert.ok(known.has(other), `\`${term}\` requires \`${other}\`, which is not a term`);
        assert.notEqual(other, term, `\`${term}\` requires itself`);
      }
    }
  });

  test('repeats no value of a spec-defined list', () => {
    const spec = enumValues(read('schemas/info/v1.json'));
    const names: [string, string][] = vocabulary.terms.flatMap(({ term, aliases }) => [term, ...aliases].map((n): [string, string] => [n, term]));
    for (const [name, term] of names) {
      assert.ok(!spec.has(name), `\`${name}\` (${term}) is already a value of a spec-defined list`);
    }
  });

  test('covers the features the spec examples use', () => {
    const known = new Set(vocabulary.terms.map((t) => t.term));
    for (const file of ['test/fixtures/warning/all-fields.info.yaml', 'packages/ifw/examples/firmware/info.yaml']) {
      const features = (parse(readFileSync(join(root, file), 'utf8')) as { features?: string[] }).features ?? [];
      for (const feature of features) assert.ok(known.has(feature), `${file}: \`${feature}\` is not a term`);
    }
  });
});

describe('vocabulary/TERMS.md', () => {
  test('is up to date with features.json (run `pnpm vocabulary:md`)', () => {
    assert.equal(readFileSync(TERMS_MD, 'utf8'), renderTerms(readVocabulary()));
  });
  test('lists every term once', () => {
    const md = readFileSync(TERMS_MD, 'utf8');
    for (const { term } of vocabulary.terms) assert.equal(md.split(`| \`${term}\` |`).length - 1, 1, term);
  });
});

describe('ifw and the vocabulary', () => {
  test('ifw reads vocabulary/features.json by default', () => {
    const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
    delete env.IFW_VOCABULARY;
    const cli = join(root, 'packages/ifw/src/cli.ts');
    const r = spawnSync(process.execPath, ['--import', 'tsx', cli, 'vocabulary', '--json'], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout) as { seeded: boolean; terms: Term[] };
    assert.equal(out.seeded, true);
    assert.equal(out.terms.length, vocabulary.terms.length);
  });
});
