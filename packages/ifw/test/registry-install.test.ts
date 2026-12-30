/**
 * The hardware lists as versioned GitHub releases of ifw-core: `pnpm
 * registry:pack`, choosing and installing a release, which copy the CLI then
 * reads, and `ifw hardware update`. GitHub is a fake `ReleaseClient`.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { updateHardware } from '../src/commands/hardware-update.js';
import { loadRegistry, resolveHardware } from '../src/lib/hardware.js';
import { CORE_REPO, type PluginRelease, type ReleaseClient } from '../src/lib/plugin-install.js';
import { checkRegistryFile, installRegistry, newestCompatible, registryReleases } from '../src/lib/registry-install.js';
import { chooseRegistryDir, installedRegistry, registryStore } from '../src/lib/registry-store.js';
import { PKG, REPO, cli, minimalText, withTempDir, writeTree } from './helpers.js';

const url = (type: string) => `https://schema.ifw-wg.org/${type}/v1.json`;
const sources = ['https://acme.example/'];
const id = (type: string, n: number) => `${type}_${String(n).padStart(26, '0')}`;

/** A release's registry.json, with one device per slug given. */
const lists = (version: string, devices = ['acme-one'], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    name: 'ifw-registry',
    version,
    manufacturers: [{ schema: url('mfr'), id: id('mfr', 1), slug: 'acme', name: 'Acme', sources }],
    devices: devices.map((slug, i) => ({ schema: url('dev'), id: id('dev', i + 1), slug, name: slug, manufacturer: 'acme', sources })),
    families: [{ schema: url('fam'), id: id('fam', 1), slug: 'acme-family', name: 'Acme family', members: devices, scope: 'firmware', description: 'One build runs on all.', sources }],
    platforms: [{ schema: url('plt'), id: id('plt', 1), slug: 'acme-chip', name: 'Acme chip', kind: 'soc', sources }],
    ...extra,
  });

type FakeRelease = PluginRelease & { files: Record<string, string> };
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const release = (version: string, text = lists(version), extra: Partial<PluginRelease> = {}, ifw?: string): FakeRelease => {
  const files: Record<string, string> = { 'registry.json': text, 'manifest.json': JSON.stringify({ name: 'ifw-registry', version, ifw }) };
  return {
    tag: `ifw-registry@${version}`,
    draft: false,
    prerelease: false,
    assets: Object.keys(files).map((name) => ({ name, url: `${version}/${name}`, digest: `sha256:${sha(files[name]!)}` })),
    files,
    ...extra,
  };
};
/** A release only some versions of ifw can read. */
const ranged = (version: string, ifw: string) => release(version, lists(version, undefined, { ifw }), {}, ifw);

const fakeClient = (releases: FakeRelease[], downloads: string[] = []): ReleaseClient => ({
  releases: async () => releases,
  async download(asset) {
    downloads.push(asset.url);
    return new TextEncoder().encode(releases.find((r) => r.assets.includes(asset))!.files[asset.name]);
  },
});

const install = (r: FakeRelease, ifwVersion?: string) => installRegistry(fakeClient([r]), CORE_REPO, registryReleases([r])[0]!, ifwVersion);

/** A package's own copy of the lists, at a version. */
async function bundled(dir: string, version: string): Promise<string> {
  await writeTree(dir, { 'bundled/package.json': JSON.stringify({ name: 'ifw-registry', version }) });
  return join(dir, 'bundled');
}

let home: string | undefined;
let repo: string | undefined;
beforeEach(() => {
  home = process.env.IFW_HOME;
  repo = process.env.IFW_PLUGIN_REPO;
  delete process.env.IFW_PLUGIN_REPO;
});
afterEach(() => {
  for (const [name, value] of [['IFW_HOME', home], ['IFW_PLUGIN_REPO', repo]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});
/** A temporary folder that is also ifw's own folder. */
const withHome = (fn: (dir: string) => Promise<void>) =>
  withTempDir((dir) => {
    process.env.IFW_HOME = join(dir, 'home');
    return fn(dir);
  });

describe('pnpm registry:pack', () => {
  test('the packed lists load the same as the files they came from', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'mine/notes.txt': 'keep' });
      const r = spawnSync(process.execPath, [`${PKG}node_modules/tsx/dist/cli.mjs`, join(REPO, 'scripts/registry-pack.ts'), '--out', dir], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      // The folder is the caller's: nothing else in it is touched.
      assert.deepEqual((await readdir(dir)).sort(), ['manifest.json', 'mine', 'registry.json']);
      assert.equal(await readFile(join(dir, 'mine/notes.txt'), 'utf8'), 'keep');
      const { name, version } = checkRegistryFile(JSON.parse(await readFile(join(dir, 'registry.json'), 'utf8')), 'packed');
      assert.deepEqual(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')), { name, version });
      const [packed, files] = [loadRegistry(dir), loadRegistry(join(REPO, 'registry'))];
      assert.deepEqual(packed.problems, files.problems);
      assert.equal(packed.version, files.version);
      const byId = (reg: typeof packed) => [...reg.records].sort((a, b) => (a.id < b.id ? -1 : 1));
      assert.deepEqual(byId(packed), byId(files));
    }));

  test('lists with errors are not packed', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'registry/package.json': '{"name":"ifw-registry","version":"1.0.0"}', 'registry/devices/a.yaml': 'name: no id\n' });
      const r = spawnSync(process.execPath, [`${PKG}node_modules/tsx/dist/cli.mjs`, join(REPO, 'scripts/registry-pack.ts'), '--registry', join(dir, 'registry')], { encoding: 'utf8' });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /^registry\/devices\/a\.yaml: /m);
      assert.equal(existsSync(join(dir, 'registry/.release')), false);
    }));
});

describe('registryReleases', () => {
  test('newest first, without drafts, pre-releases, half-uploaded ones or other packages', () => {
    const releases = [
      release('0.9.0'),
      release('0.10.0'),
      release('0.11.0', undefined, { draft: true }),
      release('0.12.0', undefined, { prerelease: true }),
      release('0.13.0-rc.1'),
      release('0.14.0', undefined, { assets: [] }),
      release('0.15.0', undefined, { tag: 'instrument-firmware@0.15.0' }),
      release('0.16.0', undefined, { tag: 'ifw-plugin-registry@0.16.0' }),
    ];
    releases.push(release('0.17.0'));
    releases.at(-1)!.assets.pop();
    assert.deepEqual(registryReleases(releases).map((r) => r.version), ['0.10.0', '0.9.0']);
  });
});

describe('newestCompatible', () => {
  test('passes over releases that need a newer ifw, reading only manifests', async () => {
    const releases = [release('0.2.0'), ranged('0.3.0', '>=0.5.0'), ranged('0.4.0', '>=0.6.0')];
    const downloads: string[] = [];
    const find = (ifwVersion: string) => newestCompatible(fakeClient(releases, downloads), CORE_REPO, registryReleases(releases), ifwVersion);
    const old = await find('0.4.0');
    assert.equal(old.candidate?.version, '0.2.0');
    assert.deepEqual([old.tooNew?.version, old.tooNew?.ifw], ['0.4.0', '>=0.6.0']);
    assert.deepEqual(downloads, ['0.4.0/manifest.json', '0.3.0/manifest.json', '0.2.0/manifest.json']);
    assert.equal((await find('0.5.0')).candidate?.version, '0.3.0');
    const current = await find('0.6.0');
    assert.deepEqual([current.candidate?.version, current.tooNew], ['0.4.0', undefined]);
  });
});

describe('installRegistry', () => {
  test('installs the lists with their provenance, and they load', () =>
    withHome(async () => {
      await install(release('0.2.0', lists('0.2.0', ['acme-one', 'acme-two'])));
      assert.deepEqual((await readdir(registryStore())).sort(), ['installed.json', 'registry.json']);
      const from = installedRegistry()!;
      assert.deepEqual([from.repo, from.tag, from.version], [CORE_REPO, 'ifw-registry@0.2.0', '0.2.0']);
      const reg = loadRegistry(registryStore());
      assert.deepEqual(reg.problems, []);
      assert.equal(reg.version, '0.2.0');
      assert.equal(resolveHardware('acme-two', undefined, reg).ok, true);
    }));

  test('a release that is damaged, mislabelled or empty is refused, and the old lists stay', () =>
    withHome(async () => {
      await install(release('0.1.0'));
      const bad: [FakeRelease, RegExp][] = [
        [{ ...release('0.2.0'), files: { 'registry.json': lists('0.2.0', ['tampered']) } }, /does not match the SHA-256/],
        [release('0.2.0', lists('0.3.0')), /says version 0\.3\.0, not 0\.2\.0/],
        [release('0.2.0', 'nope'), /is not JSON/],
        [release('0.2.0', lists('0.2.0', [])), /`devices` must be a list of records/],
        [release('0.2.0', lists('0.2.0', undefined, { name: 'other' })), /`name` must be `ifw-registry`/],
      ];
      for (const [r, message] of bad) await assert.rejects(install(r), message);
      assert.equal(installedRegistry()?.version, '0.1.0');
    }));

  test('lists that need a newer ifw are refused', () =>
    withHome(async () => {
      const r = release('0.2.0', lists('0.2.0', undefined, { ifw: '>=0.5.0' }));
      await assert.rejects(install(r, '0.4.0'), /Hardware lists 0\.2\.0 need ifw >=0\.5\.0, and this is ifw 0\.4\.0/);
      assert.equal(installedRegistry(), undefined);
      await install(r, '0.5.0');
      assert.equal(installedRegistry()?.ifw, '>=0.5.0');
    }));
});

describe('loadRegistry on a release', () => {
  test('lists that need a newer ifw are reported in `problems`', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'registry.json': lists('0.2.0', ['acme-one', 'acme-two'], { ifw: '>=0.5.0' }) });
      assert.deepEqual(loadRegistry(dir, '0.5.0').problems, []);
      const [problem, ...rest] = loadRegistry(dir, '0.4.0').problems;
      assert.deepEqual(rest, []);
      assert.deepEqual([problem?.severity, problem?.file], ['error', 'registry.json']);
      assert.match(problem!.message, /need ifw >=0\.5\.0, and this is ifw 0\.4\.0/);
    }));
});

describe('chooseRegistryDir', () => {
  test("the installed lists are used only when they are newer than ifw's own", () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.2.0');
      assert.equal(chooseRegistryDir(own), own);
      for (const [version, expected] of [['0.1.0', own], ['0.2.0', own], ['0.3.0', registryStore()]] as const) {
        await install(release(version));
        assert.equal(chooseRegistryDir(own), expected, version);
      }
    }));

  test('an older ifw does not read installed lists that need a newer one', () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.1.0');
      await install(release('0.2.0', lists('0.2.0', undefined, { ifw: '>=0.5.0' })), '0.5.0');
      assert.equal(chooseRegistryDir(own, '0.5.0'), registryStore());
      assert.equal(chooseRegistryDir(own, '0.4.0'), own);
    }));

  test('damaged lists are not used, and update installs them again', () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.1.0');
      const r = release('0.2.0');
      for (const damaged of ['', lists('0.2.0').slice(0, 50), '{}']) {
        await install(r);
        await writeTree(registryStore(), { 'registry.json': damaged });
        assert.equal(chooseRegistryDir(own), own);
        const { log } = console;
        console.log = () => {};
        try {
          await updateHardware(fakeClient([r]), { bundledDir: own, replaces: true });
        } finally {
          console.log = log;
        }
        assert.equal(chooseRegistryDir(own), registryStore());
      }
    }));

  test('a half-finished install is not used', () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.1.0');
      await writeTree(join(dir, 'home'), { 'registry/registry.json': lists('9.0.0') });
      assert.equal(chooseRegistryDir(own), own);
    }));
});

describe('ifw hardware update', () => {
  const { log, error } = console;
  let logs: string[];
  let errors: string[];
  beforeEach(() => {
    logs = [];
    errors = [];
    console.log = (...args: unknown[]) => void logs.push(args.join(' '));
    console.error = (...args: unknown[]) => void errors.push(args.join(' '));
    process.exitCode = undefined;
  });
  afterEach(() => {
    console.log = log;
    console.error = error;
    process.exitCode = undefined;
  });
  const run = async (client: ReleaseClient, options: Parameters<typeof updateHardware>[1]) => {
    logs = [];
    await updateHardware(client, options);
    return logs.join('\n');
  };

  test('installs a newer release, then has nothing to do', () =>
    withHome(async (dir) => {
      const options = { bundledDir: await bundled(dir, '0.1.0'), replaces: true };
      const downloads: string[] = [];
      const releases = [release('0.1.0')];
      const client = fakeClient(releases, downloads);
      assert.match(await run(client, options), /hardware lists 0\.1\.0 are the newest release/);
      assert.deepEqual(downloads, []);
      releases.push(release('0.2.0'));
      assert.match(await run(client, options), /✔ hardware lists 0\.2\.0 \(was 0\.1\.0\)\n +1 manufacturers, 1 devices, 1 families, 1 platforms/);
      assert.match(await run(client, options), /hardware lists 0\.2\.0 are the newest release/);
      assert.deepEqual(downloads, ['0.2.0/manifest.json', '0.2.0/registry.json']);
    }));

  test('an ifw outside the newest range gets the newest lists it can read, and never fails for it', () =>
    withHome(async (dir) => {
      const options = { bundledDir: await bundled(dir, '0.1.0'), replaces: true, ifwVersion: '0.4.0' };
      const client = fakeClient([release('0.1.0'), release('0.2.0'), ranged('0.3.0', '>=0.5.0')]);
      const first = await run(client, options);
      assert.match(first, /✔ hardware lists 0\.2\.0 \(was 0\.1\.0\)/);
      assert.match(first, /Newer hardware lists 0\.3\.0 need ifw >=0\.5\.0, and this is ifw 0\.4\.0\. Update ifw/);
      assert.match(await run(client, options), /nothing newer for this version: hardware lists 0\.3\.0 need ifw >=0\.5\.0/);
      assert.equal(installedRegistry()?.version, '0.2.0');
      assert.deepEqual([errors, process.exitCode], [[], undefined]);
      assert.match(await run(client, { ...options, ifwVersion: '0.5.0' }), /✔ hardware lists 0\.3\.0 \(was 0\.2\.0\)/);
    }));

  test('lists installed from another repo are replaced, whatever their version', () =>
    withHome(async (dir) => {
      const options = { bundledDir: await bundled(dir, '0.1.0'), replaces: true };
      process.env.IFW_PLUGIN_REPO = 'me/ifw-core';
      assert.match(await run(fakeClient([release('9.0.0')]), options), /9\.0\.0 \(was 0\.1\.0\) from me\/ifw-core/);
      delete process.env.IFW_PLUGIN_REPO;
      await run(fakeClient([release('0.1.0')]), options);
      assert.equal(installedRegistry()?.repo, CORE_REPO);
      assert.match(logs.join('\n'), /ifw's own copy \(0\.1\.0\) is as new, so it is the one used/);
    }));

  test('a checkout says it reads its own lists', () =>
    withHome(async (dir) => {
      const text = await run(fakeClient([release('0.2.0')]), { bundledDir: await bundled(dir, '0.1.0'), replaces: false });
      assert.match(text, /This ifw reads the lists in .*bundled, not the installed ones/);
    }));

  test('nothing released yet, and a failure', () =>
    withHome(async () => {
      assert.match(await run(fakeClient([]), {}), /No hardware lists have been released from ifw-working-group\/ifw-core yet/);
      assert.equal(process.exitCode, undefined);
      await run({ releases: () => Promise.reject(new Error('HTTP 503')), download: () => Promise.reject(new Error('unused')) }, {});
      assert.match(errors.join('\n'), /could not update the hardware lists: HTTP 503/);
      assert.equal(process.exitCode, 1);
    }));
});

describe('the CLI', () => {
  test('a checkout ignores installed lists', () =>
    withHome(async (dir) => {
      await install(release('99.0.0'));
      assert.match(cli(['hardware', 'acme-one'], PKG, { IFW_HOME: join(dir, 'home') }).stdout, /Nothing in the shared hardware lists matches/);
    }));

  test('a packed copy reads newer installed lists, in `hardware` and `check`', () =>
    withHome(async (dir) => {
      // The package as `pnpm pack` lays it out, but run from source: its own registry/ is what makes it packed.
      const pkg = join(dir, 'pkg');
      await mkdir(pkg);
      for (const name of ['src', 'data', 'plugins', 'package.json']) await cp(join(PKG, name), join(pkg, name), { recursive: true });
      await cp(join(REPO, 'schemas'), join(pkg, 'schemas'), { recursive: true });
      await cp(join(REPO, 'registry'), join(pkg, 'registry'), { recursive: true });
      await writeTree(pkg, { 'registry/package.json': '{"name":"ifw-registry","version":"0.1.0"}' });
      await symlink(join(PKG, 'node_modules'), join(pkg, 'node_modules'));
      await writeTree(dir, { 'entry/info.yaml': minimalText({ hosts: ['acme-one'] }) });
      const run = (...args: string[]) => {
        const env = { ...process.env, IFW_HOME: join(dir, 'home'), IFW_VOCABULARY: '', IFW_OFFLINE: '1', NO_COLOR: '1' };
        const r = spawnSync(process.execPath, [`${PKG}node_modules/tsx/dist/cli.mjs`, join(pkg, 'src/cli.ts'), ...args], { cwd: dir, env, encoding: 'utf8' });
        return { status: r.status, text: r.stdout + r.stderr };
      };
      const before = run('check', 'entry');
      assert.equal(before.status, 1, before.text);
      assert.match(before.text, /`acme-one` is not in the shared hardware lists\. .*`ifw hardware update` gets the newest lists/);
      await install(release('0.2.0'));
      const after = run('check', 'entry');
      assert.equal(after.status, 0, after.text);
      assert.match(run('hardware', 'acme-one').text, /acme-one +acme-one +dev_/);
      assert.match(run('hardware', 'nothing-like-it').text, /matches `nothing-like-it` \(version 0\.2\.0\)/);
    }));
});
