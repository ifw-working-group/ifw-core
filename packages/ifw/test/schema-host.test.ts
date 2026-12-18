/**
 * A `schema` URL on a former schema host (FORMER_SCHEMA_HOSTS) names the same
 * schema at the current host: `check` reads it that way with an info, and
 * `fix` moves it. While the schemas themselves still use the placeholder,
 * these tests run `ifw` against a copy of them moved to a test host
 * (`IFW_SCHEMAS`), with hardware lists that still name the former host
 * (`IFW_REGISTRY`), the way a file written by `ifw` 0.1.x meets a later `ifw`.
 */
import assert from 'node:assert/strict';
import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { FORMER_SCHEMA_HOSTS } from '../src/lib/schema.js';
import { CORE_URL, REPO, cli, inRepo, minimalText, withTempDir } from './helpers.js';

const CURRENT = new URL(CORE_URL).host;
const FORMER = FORMER_SCHEMA_HOSTS[0]!;
const HOST = 'schemas.ifw-test.invalid';
const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';

/** Copy a tree, with `https://<current host>/` moved to `https://<host>/` in every file. */
async function copyTo(from: string, to: string, host: string): Promise<void> {
  await cp(from, to, { recursive: true });
  for (const entry of await readdir(to, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const text = await readFile(path, 'utf8');
    if (text.includes(`https://${CURRENT}/`)) await writeFile(path, text.split(`https://${CURRENT}/`).join(`https://${host}/`));
  }
}

/** Run `fn` with env that points `ifw` at schemas on HOST and hardware lists on the former host. */
const moved = <T>(fn: (env: Record<string, string>) => Promise<T>): Promise<T> =>
  withTempDir(async (dir) => {
    await copyTo(join(REPO, 'schemas'), join(dir, 'schemas'), HOST);
    await copyTo(join(REPO, 'registry'), join(dir, 'registry'), FORMER);
    return fn({ IFW_SCHEMAS: join(dir, 'schemas'), IFW_REGISTRY: join(dir, 'registry') });
  });

const old = (name: string) => `https://${FORMER}/${name}/v1.json`;
const now = (name: string) => `https://${HOST}/${name}/v1.json`;
const entry = `# yaml-language-server: $schema=${old('info')}\n${minimalText({ id: ID }).replace(CORE_URL, old('info'))}`;

describe('a former schema host', () => {
  test('ifw check reads it as the current URL, with a fixable info', () =>
    moved((env) =>
      inRepo({ 'info.yaml': entry }, {}, async (dir) => {
        const r = cli(['check', '--format', 'json'], dir, env);
        assert.equal(r.status, 0, r.stdout + r.stderr);
        const [file] = JSON.parse(r.stdout).files;
        assert.equal(file.valid, true);
        assert.equal(file.schema, now('info'));
        const notes = file.diagnostics.filter((d: { path: string }) => d.path === 'schema');
        assert.equal(notes.length, 1, JSON.stringify(file.diagnostics));
        assert.equal(notes[0].severity, 'info');
        assert.match(notes[0].message, /former schema URL/);
        assert.equal(file.diagnostics.filter((d: { severity: string }) => d.severity !== 'info').length, 0, JSON.stringify(file.diagnostics));
      }),
    ));

  test('a directory walk still finds it as an entry', () =>
    moved((env) =>
      inRepo({ 'cards/a/info.yaml': entry }, {}, async (dir) => {
        const r = cli(['check', '--format', 'json'], dir, env);
        assert.equal(JSON.parse(r.stdout).files.length, 1, r.stdout);
      }),
    ));

  test('ifw fix moves `schema` and the yaml-language-server comment, and keeps the rest as written', () =>
    moved((env) =>
      inRepo({ 'info.yaml': entry }, {}, async (dir) => {
        const r = cli(['fix'], dir, env);
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /`schema`: .* -> /);
        assert.match(r.stdout, /`yaml-language-server` comment/);
        const text = await readFile(join(dir, 'info.yaml'), 'utf8');
        assert.equal(text, entry.split(old('info')).join(now('info')));
        assert.equal(parse(text).schema, now('info'));
      }),
    ));

  test('ifw fix moves a .ifw.yaml too', () =>
    moved((env) =>
      inRepo({ '.ifw.yaml': `schema: ${old('ifw')}\ndefaults:\n  license: MIT\n`, 'info.yaml': entry }, {}, async (dir) => {
        assert.equal(cli(['fix'], dir, env).status, 0);
        assert.equal(parse(await readFile(join(dir, '.ifw.yaml'), 'utf8')).schema, now('ifw'));
      }),
    ));

  test('ifw fix leaves flow mappings as written when it only moves the host', () => {
    const flow = 'authors: [{ name: Jane Doe, url: https://example.com }]\n';
    const info = entry.replace('authors:\n  - name: Jane Doe\n', flow);
    assert.ok(info.includes(flow), info);
    const defaults = `schema: ${old('ifw')}\ndefaults:\n  ${flow}  license: MIT\n`;
    return moved((env) =>
      inRepo({ '.ifw.yaml': defaults, 'info.yaml': info }, {}, async (dir) => {
        const r = cli(['fix'], dir, env);
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.equal(await readFile(join(dir, 'info.yaml'), 'utf8'), info.split(old('info')).join(now('info')));
        assert.equal(await readFile(join(dir, '.ifw.yaml'), 'utf8'), defaults.replace(old('ifw'), now('ifw')));
      }),
    );
  });

  test('another host is not ours', () =>
    moved((env) =>
      inRepo({ 'info.yaml': entry.split(FORMER).join('instrument-firmware.invalid') }, {}, async (dir) => {
        const r = cli(['check'], dir, env);
        assert.notEqual(r.status, 0);
        assert.match(r.stdout + r.stderr, /no entries found/);
      }),
    ));
});
