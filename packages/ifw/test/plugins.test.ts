import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkExtensionSchema } from '../src/commands/plugins.js';
import { bundledSchema, checkManifest, currentSchemaUrl, findPlugin, pluginForNamespace, plugins } from '../src/lib/plugins.js';
import { EXAMPLESITE_URL, PKG, cli, withTempDir, writeTree } from './helpers.js';

describe('bundled plugins', () => {
  test('examplesite is bundled with its namespace, schema and a mock publisher', () => {
    const plugin = findPlugin('examplesite');
    assert.ok(plugin);
    assert.equal(plugin.namespace, 'x-examplesite');
    assert.equal(plugin.illustrative, true);
    assert.deepEqual(plugin.publish, { type: 'mock' });
    assert.equal(currentSchemaUrl(plugin), EXAMPLESITE_URL);
  });
  test('found by plugin name or namespace', () => {
    assert.equal(findPlugin('x-examplesite')?.name, 'examplesite');
    assert.equal(pluginForNamespace('x-examplesite')?.name, 'examplesite');
    assert.equal(pluginForNamespace('x-nothing'), undefined);
    assert.equal(findPlugin('nothing'), undefined);
  });
  test('its schema is bundled for offline use', () => {
    assert.equal(bundledSchema(EXAMPLESITE_URL)?.$id, EXAMPLESITE_URL);
    assert.equal(bundledSchema('https://nowhere.example/v1.json'), undefined);
    assert.ok(plugins().length >= 1);
  });
  test('the bundled schema passes the extension-schema check', () => {
    const findings = checkExtensionSchema(bundledSchema(EXAMPLESITE_URL)!);
    assert.deepEqual(findings.filter((f) => !f.ok), []);
  });
});

describe('checkManifest', () => {
  test('a name is enough', () => assert.equal(checkManifest({ name: 'x' }, 'p').name, 'x'));
  test('name is required', () => assert.throws(() => checkManifest({}, 'p.json'), /p\.json is not a valid plugin manifest: `name` is required/));
  test('not an object', () => assert.throws(() => checkManifest(null, 'p.json'), /is not a plugin manifest/));
  test('a namespace must look like x-name', () => {
    assert.throws(() => checkManifest({ name: 'a', namespace: 'Foo' }, 'p'), /`namespace` must look like `x-name`/);
    assert.throws(() => checkManifest({ name: 'a', namespace: 'x_foo' }, 'p'), /namespace/);
    assert.equal(checkManifest({ name: 'a', namespace: 'x-foo-bar' }, 'p').namespace, 'x-foo-bar');
  });
  test('schemas need a namespace', () => assert.throws(() => checkManifest({ name: 'a', schemas: { u: './s.json' } }, 'p'), /`schemas` needs a `namespace`/));
  test('publish needs a type', () => {
    assert.throws(() => checkManifest({ name: 'a', publish: {} }, 'p'), /`publish\.type` is required/);
    assert.equal(checkManifest({ name: 'a', publish: { type: 'mock' } }, 'p').publish?.type, 'mock');
  });
  test('every problem is listed', () => assert.throws(() => checkManifest({ namespace: 'bad', schemas: {} }, 'p'), /`name` is required; `namespace` must look like/));
});

describe('checkExtensionSchema', () => {
  const good = { $id: 'https://x.example/s/v1.json', type: 'object', properties: { schema: { const: 'https://x.example/s/v1.json' } } };
  const failures = (schema: Record<string, unknown>) => checkExtensionSchema(schema).filter((f) => !f.ok).map((f) => f.message);
  test('a good schema has no failures', () => assert.deepEqual(failures(good), []));
  test('does not compile', () => assert.match(failures({ ...good, type: 'nonsense' })[0]!, /does not compile/));
  test('an unknown keyword is reported (strict)', () => assert.match(failures({ ...good, bogus: 1 })[0]!, /does not compile/));
  test('the ifw keywords are allowed', () => assert.deepEqual(failures({ ...good, severity: 'warning', errorMessage: 'x' }), []));
  test('$id must be https', () => assert.match(failures({ ...good, $id: 'http://x.example/v1.json' })[0]!, /must be the https URL/));
  test('$id must end in /vN.json', () => assert.match(failures({ ...good, $id: 'https://x.example/s.json' }).join(), /end in `\/v<N>\.json`/));
  test('type must be object', () => assert.ok(failures({ ...good, type: 'array' }).some((m) => /`type` should be `object`/.test(m))));
  test('it must allow the schema key', () => assert.ok(failures({ ...good, properties: {} }).some((m) => /must allow the `schema` key/.test(m))));
  test('a schema const pinned to another URL is refused', () =>
    assert.ok(failures({ ...good, properties: { schema: { const: 'https://other.example/v1.json' } } }).some((m) => /pinned to/.test(m))));
  test('it may not name other namespaces', () =>
    assert.ok(failures({ ...good, properties: { ...good.properties, 'x-other': {} } }).some((m) => /names other namespaces \(x-other\)/.test(m))));
});

describe('ifw plugins', () => {
  test('lists the bundled plugin, its extension and publish method', () => {
    const r = cli(['plugins']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /examplesite +x-examplesite \(public, v1\) +publish: mock/);
    assert.match(r.stdout, /The spec's illustrative site/);
    assert.match(r.stdout, /ifw publish <name>/);
  });
  test('`plugins list` is the same', () => assert.equal(cli(['plugins', 'list']).stdout, cli(['plugins']).stdout));
  test('--json prints the manifests, without the folder', () => {
    const r = cli(['plugins', '--json']);
    const list = JSON.parse(r.stdout);
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'examplesite');
    assert.equal(list[0].namespace, 'x-examplesite');
    assert.equal(list[0].dir, undefined);
    assert.deepEqual(list[0].publish, { type: 'mock' });
  });
  test('IFW_PLUGIN_PATH adds a plugin folder, or a folder of them', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'one/plugin.json': JSON.stringify({ name: 'one', namespace: 'x-one' }),
        'many/a/plugin.json': JSON.stringify({ name: 'a' }),
        'many/b/plugin.json': JSON.stringify({ name: 'b', publish: { type: 'mock' } }),
      });
      const single = JSON.parse(cli(['plugins', '--json'], PKG, { IFW_PLUGIN_PATH: `${dir}/one` }).stdout);
      assert.deepEqual(single.map((p: { name: string }) => p.name), ['examplesite', 'one']);
      const folder = JSON.parse(cli(['plugins', '--json'], PKG, { IFW_PLUGIN_PATH: `${dir}/many` }).stdout);
      assert.deepEqual(folder.map((p: { name: string }) => p.name), ['examplesite', 'a', 'b']);
    }));
  test('a plugin with no extension says so', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'p/plugin.json': JSON.stringify({ name: 'plain' }) });
      assert.match(cli(['plugins'], PKG, { IFW_PLUGIN_PATH: `${dir}/p` }).stdout, /plain +no extension +publish: none/);
    }));
  test('a later plugin with the same name replaces the bundled one', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'p/plugin.json': JSON.stringify({ name: 'examplesite', title: 'Mine' }) });
      const list = JSON.parse(cli(['plugins', '--json'], PKG, { IFW_PLUGIN_PATH: `${dir}/p` }).stdout);
      assert.equal(list.length, 1);
      assert.equal(list[0].title, 'Mine');
    }));
});

describe('ifw plugins check', () => {
  test('a good schema passes', () => {
    const r = cli(['plugins', 'check', 'plugins/examplesite/x-examplesite.v1.json']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /✔ compiles as JSON Schema 2020-12/);
    assert.match(r.stdout, /✔ allows the `schema` key/);
  });
  test('a bad one fails with a cross', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 's.json': JSON.stringify({ $id: 'https://x.example/s.json', type: 'array' }) });
      const r = cli(['plugins', 'check', 's.json'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /✖ .*\/v<N>\.json/);
      assert.match(r.stdout, /✖ must describe the block itself/);
    }));
  test('a file without $id is an error', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 's.json': '{}' });
      const r = cli(['plugins', 'check', 's.json'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /has no `\$id`/);
    }));
});
