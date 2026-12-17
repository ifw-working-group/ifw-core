/**
 * The schema-site scripts: `pnpm schema-host` (scripts/set-schema-host.ts)
 * and `pnpm site:build` (scripts/build-site.ts), run on throwaway copies.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const CURRENT = new URL(JSON.parse(await readFile(join(root, 'schemas/info/v1.json'), 'utf8')).$id).host;

function run(script: string, args: string[]) {
  const r = spawnSync(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), join(root, 'scripts', script), ...args], { encoding: 'utf8' });
  return { status: r.status ?? -1, out: r.stdout + r.stderr };
}

async function withDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'ifw-scripts-')));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function write(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), text);
  }
}

describe('pnpm schema-host', () => {
  const url = (name: string, host = CURRENT) => `https://${host}/${name}/v1.json`;
  const files = {
    'schemas/info/v1.json': JSON.stringify({ $id: url('info') }),
    'registry/devices/a.yaml': `schema: ${url('dev')}\n`,
    // Split, so `pnpm schema-host` doesn't rewrite this fixture along with the repo.
    'spec.md': `schema: https://${'<tbd>'}/info/v1.json\n`,
    'notes.md': `the host is ${CURRENT}\n`,
    'packages/ifw/CHANGELOG.md': `- writes ${url('info')}\n`,
    '.bumpy/change.md': `- writes ${url('info')}\n`,
  };
  const git = (dir: string, ...args: string[]) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  const repo = (fn: (dir: string) => Promise<void>) =>
    withDir(async (dir) => {
      await write(dir, files);
      git(dir, 'init', '-q');
      git(dir, 'add', '-A');
      await fn(dir);
    });

  test('rewrites every URL and the spec placeholder, but not history', () =>
    repo(async (dir) => {
      const r = run('set-schema-host.ts', ['schema.example.org', '--root', dir]);
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /rewrote 3 URLs in 3 files/);
      assert.equal(JSON.parse(await readFile(join(dir, 'schemas/info/v1.json'), 'utf8')).$id, url('info', 'schema.example.org'));
      assert.equal(await readFile(join(dir, 'registry/devices/a.yaml'), 'utf8'), `schema: ${url('dev', 'schema.example.org')}\n`);
      assert.equal(await readFile(join(dir, 'spec.md'), 'utf8'), `schema: ${url('info', 'schema.example.org')}\n`);
      assert.equal(await readFile(join(dir, 'packages/ifw/CHANGELOG.md'), 'utf8'), files['packages/ifw/CHANGELOG.md']);
      assert.equal(await readFile(join(dir, '.bumpy/change.md'), 'utf8'), files['.bumpy/change.md']);
      assert.match(r.out, /without https:\/\/[^]*notes\.md/);
    }));

  test('--dry-run writes nothing', () =>
    repo(async (dir) => {
      const r = run('set-schema-host.ts', ['schema.example.org', '--root', dir, '--dry-run']);
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /would rewrite 3 URLs/);
      assert.equal(await readFile(join(dir, 'registry/devices/a.yaml'), 'utf8'), files['registry/devices/a.yaml']);
    }));

  test('refuses a bad host and the current one', () =>
    repo(async (dir) => {
      assert.equal(run('set-schema-host.ts', ['https://schema.example.org/', '--root', dir]).status, 2);
      assert.equal(run('set-schema-host.ts', [CURRENT, '--root', dir]).status, 1);
    }));
});

describe('pnpm site:build', () => {
  test('puts every schema at the path of its $id, with headers and a redirect', () =>
    withDir(async (dir) => {
      const r = run('build-site.ts', ['--out', join(dir, 'site')]);
      assert.equal(r.status, 0, r.out);
      for (const name of ['info', 'ifw', 'hardware', 'mfr', 'dev', 'fam', 'plt', 'vocabulary']) {
        const schema = JSON.parse(await readFile(join(dir, 'site', name, 'v1.json'), 'utf8'));
        assert.equal(schema.$id, `https://${CURRENT}/${name}/v1.json`);
      }
      const headers = await readFile(join(dir, 'site/_headers'), 'utf8');
      assert.match(headers, /^\/info\/v1\.json\n {2}Content-Type: application\/schema\+json/m);
      assert.match(headers, /Access-Control-Allow-Origin: \*/);
      assert.match(await readFile(join(dir, 'site/_redirects'), 'utf8'), /^\/ https:\/\/github\.com\/.+ 302$/m);
    }));

  test('fails when an $id does not match where the file sits', () =>
    withDir(async (dir) => {
      await cp(join(root, 'schemas'), join(dir, 'schemas'), { recursive: true });
      const path = join(dir, 'schemas/dev/v1.json');
      const schema = JSON.parse(await readFile(path, 'utf8'));
      schema.$id = schema.$id.replace('/dev/', '/device/');
      await writeFile(path, JSON.stringify(schema));
      const r = run('build-site.ts', ['--schemas', join(dir, 'schemas'), '--out', join(dir, 'site')]);
      assert.equal(r.status, 1);
      assert.match(r.out, /doesn't match where the file sits/);
    }));

  test('fails when the schemas name two hosts', () =>
    withDir(async (dir) => {
      await cp(join(root, 'schemas'), join(dir, 'schemas'), { recursive: true });
      const path = join(dir, 'schemas/plt/v1.json');
      const schema = JSON.parse(await readFile(path, 'utf8'));
      schema.$id = schema.$id.replace(CURRENT, 'elsewhere.example.org');
      await writeFile(path, JSON.stringify(schema));
      const r = run('build-site.ts', ['--schemas', join(dir, 'schemas'), '--out', join(dir, 'site')]);
      assert.equal(r.status, 1);
      assert.match(r.out, /share one host/);
    }));
});
