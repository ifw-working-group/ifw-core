import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { loadSchemaFile } from '../src/lib/plugins.js';
import type { JsonSchema } from '../src/lib/schema.js';
import { EXAMPLESITE_URL, IFW_URL, check, cli, errors, infos, messages, minimal, warnings, withTempDir, writeTree } from './helpers.js';

const withBlock = (block: Record<string, unknown>, name = 'x-examplesite') => ({ ...minimal(), [name]: block });

describe('a public extension block (bundled examplesite)', () => {
  test('a valid block is checked and reported', async () => {
    const r = await check(withBlock({ schema: EXAMPLESITE_URL, maturity: 'stable', slug: 'my-fw' }));
    assert.deepEqual(errors(r), []);
    assert.deepEqual(warnings(r), []);
    assert.deepEqual(r.extensions, [{ namespace: 'x-examplesite', status: 'checked', schema: EXAMPLESITE_URL }]);
  });
  test('a value outside the block\'s schema is an error with the block\'s source', async () => {
    const r = await check(withBlock({ schema: EXAMPLESITE_URL, maturity: 'finished' }));
    const d = errors(r).find((x) => x.path === 'x-examplesite.maturity');
    assert.equal(d?.source, 'x-examplesite');
    assert.match(d!.message, /must be one of: experimental, beta, stable/);
  });
  test('the schema\'s own errorMessage is used', async () => {
    const r = await check(withBlock({ schema: EXAMPLESITE_URL, slug: 'Not Kebab' }));
    assert.ok(errors(r).some((d) => d.path === 'x-examplesite.slug' && d.message === 'must be lowercase kebab-case'), messages(r));
  });
  test('an unknown key in the block is a warning', async () => {
    const r = await check(withBlock({ schema: EXAMPLESITE_URL, colour: 'red' }));
    assert.equal(r.valid, true);
    assert.ok(warnings(r).some((d) => d.path === 'x-examplesite.colour' && d.source === 'x-examplesite'), messages(r));
  });
  test('a core field repeated in the block warns', async () => {
    const r = await check(withBlock({ schema: EXAMPLESITE_URL, name: 'Better Name' }));
    assert.ok(warnings(r).some((d) => d.path === 'x-examplesite.name' && /repeats the core field `name`/.test(d.message)), messages(r));
  });
  test('a block in a versions override is checked, with a path that names the key', async () => {
    const r = await check({ ...minimal(), versions: { '1.0': { 'x-examplesite': { schema: EXAMPLESITE_URL, maturity: 'bad' } } } });
    assert.ok(errors(r).some((d) => d.path === 'versions."1.0".x-examplesite.maturity'), messages(r));
  });
  test('a block in .ifw.yaml defaults is checked', async () => {
    const r = await check({ schema: IFW_URL, defaults: { 'x-examplesite': { schema: EXAMPLESITE_URL, maturity: 'bad' } } }, {}, 'defaults');
    assert.ok(errors(r).some((d) => d.path === 'defaults.x-examplesite.maturity'), messages(r));
  });
  test('the resolved block is what the plugin\'s checks see (no plugin checks in examplesite, so only the schema applies)', async () => {
    const r = await check(withBlock({ schema: EXAMPLESITE_URL }));
    assert.equal(r.valid, true);
  });
});

describe('an unsupported extension (no schema)', () => {
  test('a site with a bundled schema is told to add `schema`, fixable', async () => {
    const r = await check(withBlock({ maturity: 'stable' }));
    const d = infos(r).find((x) => x.source === 'x-examplesite');
    assert.match(d!.message, new RegExp(`unsupported extension: the block has no \`schema\`.* add \`schema: ${EXAMPLESITE_URL.replace(/[.]/g, '\\.')}\``));
    assert.ok(d!.fixable);
    assert.deepEqual(r.extensions, [{ namespace: 'x-examplesite', status: 'unsupported' }]);
  });
  test('an unknown site\'s block is not checked at all', async () => {
    const r = await check(withBlock({ anything: 'goes', n: [1, 2] }, 'x-somesite'));
    assert.equal(r.valid, true);
    assert.deepEqual(warnings(r), []);
    assert.deepEqual(r.extensions, [{ namespace: 'x-somesite', status: 'unsupported' }]);
    assert.ok(infos(r).some((d) => /the block has no `schema` URL, so its contents were not checked/.test(d.message) && !d.fixable));
  });
  test('an extension namespace must look like x-name', async () => {
    const r = await check({ ...minimal(), 'x-Bad_Name': { a: 1 } });
    assert.ok(warnings(r).some((d) => /unknown field `x-Bad_Name`/.test(d.message)), messages(r));
  });
});

describe('a public block whose schema ifw does not have', () => {
  const url = 'https://other.example/schema/x-other/v1.json';
  test('warns that it was not checked, and says how to get the schema', async () => {
    const r = await check(withBlock({ schema: url, a: 1 }, 'x-other'));
    assert.equal(r.valid, true);
    const d = warnings(r).find((x) => x.source === 'x-other');
    assert.match(d!.message, /public extension, but `ifw` has no copy of its schema .* run with `--online` to download it/);
    assert.equal(d!.path, 'x-other.schema');
    assert.deepEqual(r.extensions, [{ namespace: 'x-other', status: 'unresolved', schema: url }]);
  });
  test('--schema (options.schemas) supplies it, matched by $id', async () => {
    const schema: JsonSchema = { $id: url, type: 'object', properties: { schema: { const: url }, a: { type: 'integer' } }, additionalProperties: false };
    const r = await check(withBlock({ schema: url, a: 'text' }, 'x-other'), { schemas: new Map([[url, schema]]) });
    assert.ok(errors(r).some((d) => d.path === 'x-other.a' && /must be an integer/.test(d.message)), messages(r));
    assert.deepEqual(r.extensions, [{ namespace: 'x-other', status: 'checked', schema: url }]);
  });
  test('a given schema wins over the bundled copy', async () => {
    const mine: JsonSchema = { $id: EXAMPLESITE_URL, type: 'object', properties: { schema: { type: 'string' }, maturity: { type: 'integer' } } };
    const r = await check(withBlock({ schema: EXAMPLESITE_URL, maturity: 'stable' }), { schemas: new Map([[EXAMPLESITE_URL, mine]]) });
    assert.ok(errors(r).some((d) => d.path === 'x-examplesite.maturity' && /must be an integer/.test(d.message)), messages(r));
  });
  test('a schema that does not compile is a warning, not a crash', async () => {
    const bad: JsonSchema = { $id: url, type: 'nonsense' };
    const r = await check(withBlock({ schema: url }, 'x-other'), { schemas: new Map([[url, bad]]) });
    assert.ok(warnings(r).some((d) => /not a usable JSON Schema/.test(d.message)), messages(r));
    assert.equal(r.extensions[0]!.status, 'unresolved');
  });
});

describe('loadSchemaFile', () => {
  test('reads a schema and keys it by $id', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 's.json'), JSON.stringify({ $id: 'https://x.example/s/v1.json', type: 'object' }));
      const { url, schema } = await loadSchemaFile(join(dir, 's.json'));
      assert.equal(url, 'https://x.example/s/v1.json');
      assert.equal(schema.type, 'object');
    }));
  test('a schema with no $id is refused', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 's.json'), '{"type":"object"}');
      await assert.rejects(loadSchemaFile(join(dir, 's.json')), /has no `\$id`/);
    }));
  test('something that is not an object is refused', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 's.json'), '[1]');
      await assert.rejects(loadSchemaFile(join(dir, 's.json')), /is not a JSON Schema object/);
    }));
});

describe('ifw check --schema', () => {
  const url = 'https://other.example/schema/x-other/v1.json';
  const entry = `${Object.entries(minimal()).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\nx-other:\n  schema: ${url}\n  a: text\n`;
  const schema = JSON.stringify({ $id: url, type: 'object', properties: { schema: { const: url }, a: { type: 'integer' } } });
  test('checks a block that names its $id', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry, 'x-other.json': schema });
      const r = cli(['check', 'info.yaml', '--schema', 'x-other.json'], dir);
      assert.equal(r.status, 1, r.stdout);
      assert.match(r.stdout, /x-other\.a: must be an integer/);
      assert.match(r.stdout, /checked against info v1, x-other v1/);
    }));
  test('without it the block is not checked, a warning, and the run still passes', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry });
      const r = cli(['check', 'info.yaml'], dir);
      assert.equal(r.status, 0, r.stdout);
      assert.match(r.stdout, /public extension, but `ifw` has no copy of its schema/);
    }));
  test('a schema file with no $id is an error', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry, 's.json': '{"type":"object"}' });
      const r = cli(['check', 'info.yaml', '--schema', 's.json'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /has no `\$id`/);
    }));
  test('--schema is repeatable', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry, 'a.json': schema, 'b.json': JSON.stringify({ $id: 'https://b.example/v1.json', type: 'object' }) });
      const r = cli(['check', 'info.yaml', '--schema', 'b.json', '--schema', 'a.json'], dir);
      assert.match(r.stdout, /x-other\.a: must be an integer/);
    }));
});
