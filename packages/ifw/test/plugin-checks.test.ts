/**
 * A plugin's `checks` module, loaded by dynamic import from a plugin folder
 * (here a temp dir the test writes) that `IFW_PLUGIN_PATH` points at.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { PKG, cli, minimalText, withTempDir, writeTree } from './helpers.js';

const url = 'https://temp.example/schema/x-temp/v1.json';
const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';

const CHECKS = `export default function check({ block, data, namespace, local, doc }) {
  const out = [];
  if (block.flag === true) {
    out.push({
      severity: 'warning',
      path: 'x-temp.flag',
      message: 'flag is on for ' + data.name + ' (local=' + local + ', ns=' + namespace + ', file=' + doc.file + ')',
      source: namespace,
    });
  }
  return out;
}
`;

const files = (flag: boolean): Record<string, string> => ({
  'plugin/plugin.json': JSON.stringify({ name: 'temp', namespace: 'x-temp', schemas: { [url]: './x-temp.v1.json' }, checks: './checks.mjs' }),
  'plugin/x-temp.v1.json': JSON.stringify({
    $id: url,
    type: 'object',
    properties: { schema: { const: url }, flag: { type: 'boolean' } },
  }),
  'plugin/checks.mjs': CHECKS,
  'info.yaml': minimalText({ id: ID, 'x-temp': { schema: url, flag } }),
});

describe('a plugin with a checks module', () => {
  test('its default export gets the block and the resolved entry, and its findings are reported', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, files(true));
      const r = cli(['check', '--format', 'json'], dir, { IFW_PLUGIN_PATH: `${dir}/plugin` });
      const out = JSON.parse(r.stdout);
      const d = out.files[0].diagnostics.find((x: { source: string }) => x.source === 'x-temp');
      assert.equal(d.message, 'flag is on for Test Project (local=true, ns=x-temp, file=info.yaml)');
      assert.equal(out.valid, true, 'a warning does not invalidate');
      assert.deepEqual(out.files[0].extensions, [{ namespace: 'x-temp', status: 'checked', schema: url }]);
    }));
  test('it reports nothing when the block does not trigger it', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, files(false));
      const out = JSON.parse(cli(['check', '--format', 'json'], dir, { IFW_PLUGIN_PATH: `${dir}/plugin` }).stdout);
      assert.ok(!out.files[0].diagnostics.some((x: { source: string }) => x.source === 'x-temp'));
    }));
  test('without the plugin on the path the block is public but unresolved, and no check runs', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, files(true));
      const out = JSON.parse(cli(['check', '--format', 'json'], dir).stdout);
      assert.equal(out.files[0].extensions[0].status, 'unresolved');
      assert.ok(!out.files[0].diagnostics.some((x: { message: string }) => /flag is on/.test(x.message)));
    }));
  test('its schema is available as `ifw schema <name>`', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, files(true));
      const r = cli(['schema', 'x-temp'], PKG, { IFW_PLUGIN_PATH: `${dir}/plugin` });
      assert.equal(JSON.parse(r.stdout).$id, url);
    }));
  test('`ifw init --for` adds a commented stub of its block', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, files(true));
      const r = cli(['init', `${dir}/out`, '--yes', '--for', 'temp'], dir, { IFW_PLUGIN_PATH: `${dir}/plugin` });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const text = readFileSync(`${dir}/out/info.yaml`, 'utf8');
      assert.match(text, /# x-temp:/);
      assert.match(text, /#   schema: https:\/\/temp\.example\/schema\/x-temp\/v1\.json/);
    }));
});
