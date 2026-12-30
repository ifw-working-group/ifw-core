/**
 * The `features` vocabulary as versioned GitHub releases of ifw-core: `pnpm
 * vocabulary:pack`, choosing and installing a release, which copy the CLI then
 * reads, and `ifw vocabulary update`. GitHub is a fake `ReleaseClient`.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { updateVocabulary } from '../src/commands/vocabulary-update.js';
import { CORE_REPO, type PluginRelease, type ReleaseClient } from '../src/lib/plugin-install.js';
import { prune, type PruneOptions } from '../src/lib/prune.js';
import { installVocabulary, vocabularyReleases } from '../src/lib/vocabulary-install.js';
import { chooseVocabularyFile, installedVocabulary, installedVocabularyFile, vocabularyStore } from '../src/lib/vocabulary-store.js';
import { loadVocabulary } from '../src/lib/vocabulary.js';
import { PKG, REPO, cli, minimal, minimalText, withTempDir, writeTree } from './helpers.js';

const SCHEMA = 'https://schema.ifw-wg.org/vocabulary/v1.json';
const about = (version: string, extra: Record<string, unknown> = {}) => JSON.stringify({ name: 'ifw-vocabulary', version, ...extra });
const features = (version: string, terms = ['wavetable']) =>
  JSON.stringify({ $schema: SCHEMA, version, terms: terms.map((term) => ({ term, group: 'synthesis', definition: 'Does it.', aliases: [] })) });

type FakeRelease = PluginRelease & { texts: Record<string, string> };

const release = (version: string, texts: Record<string, string> = {}, extra: Partial<PluginRelease> = {}): FakeRelease => {
  const all: Record<string, string> = { 'features.json': features(version), 'manifest.json': about(version), ...texts };
  return {
    tag: `ifw-vocabulary@${version}`,
    draft: false,
    prerelease: false,
    assets: Object.entries(all).map(([name, text]) => ({ name, url: `${version}/${name}`, digest: `sha256:${createHash('sha256').update(text).digest('hex')}` })),
    texts: all,
    ...extra,
  };
};

const fakeClient = (releases: FakeRelease[], downloads: string[] = []): ReleaseClient => ({
  releases: async () => releases,
  async download(asset) {
    downloads.push(asset.url);
    return new TextEncoder().encode(releases.find((r) => r.assets.includes(asset))!.texts[asset.name]!);
  },
});

const install = (releases: FakeRelease[], ifwVersion?: string) => installVocabulary(fakeClient(releases), CORE_REPO, vocabularyReleases(releases), ifwVersion);

/** A package's own copy of the vocabulary, at a version. */
async function bundled(dir: string, version: string): Promise<string> {
  await writeTree(dir, { 'bundled/package.json': about(version), 'bundled/features.json': features(version) });
  return join(dir, 'bundled/features.json');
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

describe('pnpm vocabulary:pack', () => {
  const pack = (...args: string[]) => spawnSync(process.execPath, [`${PKG}node_modules/tsx/dist/cli.mjs`, join(REPO, 'scripts/vocabulary-pack.ts'), ...args], { encoding: 'utf8' });

  test('writes the version in, and leaves other files in the folder alone', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'vocabulary/package.json': about('1.2.0', { private: true, ifw: '>=0.1.0' }),
        'vocabulary/features.json': JSON.stringify({ ...JSON.parse(features('0.0.0')), version: undefined }),
        'out/mine.txt': 'keep',
      });
      const r = pack('--vocabulary', join(dir, 'vocabulary'), '--out', join(dir, 'out'));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual((await readdir(join(dir, 'out'))).sort(), ['features.json', 'manifest.json', 'mine.txt']);
      assert.deepEqual(JSON.parse(await readFile(join(dir, 'out/features.json'), 'utf8')), JSON.parse(features('1.2.0')));
      assert.deepEqual(JSON.parse(await readFile(join(dir, 'out/manifest.json'), 'utf8')), { name: 'ifw-vocabulary', version: '1.2.0', ifw: '>=0.1.0' });
    }));

  test('refuses a version written by hand, or no terms', () =>
    withTempDir(async (dir) => {
      const cases: [Record<string, unknown>, RegExp][] = [
        [JSON.parse(features('1.0.0')), /leave out `version`/],
        [{ $schema: SCHEMA, terms: [] }, /`terms` must be a list of terms/],
      ];
      for (const [value, message] of cases) {
        await writeTree(dir, { 'vocabulary/package.json': about('1.0.0'), 'vocabulary/features.json': JSON.stringify(value) });
        const r = pack('--vocabulary', join(dir, 'vocabulary'));
        assert.equal(r.status, 1);
        assert.match(r.stderr, message);
      }
    }));
});

describe('vocabularyReleases', () => {
  test('newest first, never a draft, a pre-release, an incomplete release or another package', () => {
    const releases = [
      release('0.9.0'),
      release('0.10.0'),
      release('0.11.0', {}, { draft: true }),
      release('0.12.0', {}, { prerelease: true }),
      release('0.13.0-rc.1'),
      release('0.14.0', {}, { assets: release('0.14.0').assets.slice(0, 1) }),
      release('0.15.0', {}, { tag: 'ifw-registry@0.15.0' }),
    ];
    assert.deepEqual(vocabularyReleases(releases).map((r) => r.version), ['0.10.0', '0.9.0']);
  });
});

describe('installVocabulary', () => {
  test('installs the files with their provenance, and they load', () =>
    withHome(async () => {
      await install([release('0.2.0', { 'features.json': features('0.2.0', ['wavetable', 'granular']) })]);
      assert.deepEqual((await readdir(vocabularyStore())).sort(), ['features.json', 'installed.json']);
      const from = installedVocabulary()!;
      assert.deepEqual([from.repo, from.tag, from.version], [CORE_REPO, 'ifw-vocabulary@0.2.0', '0.2.0']);
      const loaded = loadVocabulary(vocabularyStore());
      assert.equal(loaded.version, '0.2.0');
      assert.deepEqual(loaded.terms.map((t) => t.term), ['wavetable', 'granular']);
    }));

  test('a release that is damaged, mislabelled or empty is refused, and the old one stays', () =>
    withHome(async () => {
      await install([release('0.1.0')]);
      const tampered = release('0.2.0');
      tampered.texts['features.json'] = features('0.2.0', ['tampered']);
      const bad: [FakeRelease, RegExp][] = [
        [tampered, /does not match the SHA-256/],
        [release('0.2.0', { 'manifest.json': about('0.3.0') }), /manifest\.json says version 0\.3\.0, not 0\.2\.0/],
        [release('0.2.0', { 'features.json': features('0.3.0') }), /features\.json says version 0\.3\.0, not 0\.2\.0/],
        [release('0.2.0', { 'features.json': 'nope' }), /is not JSON/],
        [release('0.2.0', { 'features.json': features('0.2.0', []) }), /`terms` must be a list of terms/],
        [release('0.2.0', { 'manifest.json': JSON.stringify({ name: 'other', version: '0.2.0' }) }), /`name` must be `ifw-vocabulary`/],
      ];
      for (const [r, message] of bad) await assert.rejects(install([r]), message);
      assert.equal(installedVocabulary()?.version, '0.1.0');
    }));

  test('passes over releases that need a newer ifw, without downloading their terms', () =>
    withHome(async () => {
      const releases = [release('0.3.0', { 'manifest.json': about('0.3.0', { ifw: '>=0.5.0' }) }), release('0.2.0')];
      const downloads: string[] = [];
      const result = await installVocabulary(fakeClient(releases, downloads), CORE_REPO, vocabularyReleases(releases), '0.4.0');
      assert.deepEqual(result, { installed: { version: '0.2.0', terms: 1 }, skipped: [{ version: '0.3.0', ifw: '>=0.5.0' }] });
      assert.deepEqual(downloads, ['0.3.0/manifest.json', '0.2.0/manifest.json', '0.2.0/features.json']);
      await install(releases, '0.5.0');
      assert.deepEqual([installedVocabulary()?.version, installedVocabulary()?.ifw], ['0.3.0', '>=0.5.0']);
    }));
});

describe('chooseVocabularyFile', () => {
  test("the installed vocabulary is used only when it is newer than ifw's own", () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.2.0');
      assert.equal(chooseVocabularyFile(own), own);
      for (const [version, expected] of [['0.1.0', own], ['0.2.0', own], ['0.3.0', installedVocabularyFile()]] as const) {
        await install([release(version)]);
        assert.equal(chooseVocabularyFile(own), expected, version);
      }
    }));

  test('an older ifw does not read one that needs a newer ifw', () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.1.0');
      await install([release('0.2.0', { 'manifest.json': about('0.2.0', { ifw: '>=0.5.0' }) })], '0.5.0');
      assert.equal(chooseVocabularyFile(own, '0.5.0'), installedVocabularyFile());
      assert.equal(chooseVocabularyFile(own, '0.4.0'), own);
    }));

  test('a damaged or half-finished install is not used', () =>
    withHome(async (dir) => {
      const own = await bundled(dir, '0.1.0');
      await writeTree(vocabularyStore(), { 'features.json': features('9.0.0') });
      assert.equal(chooseVocabularyFile(own), own);
      await install([release('0.2.0')]);
      assert.equal(chooseVocabularyFile(own), installedVocabularyFile());
      await writeFile(installedVocabularyFile(), '{"terms": [');
      assert.equal(chooseVocabularyFile(own), own);
    }));
});

describe('loadVocabulary, for `prune`', () => {
  test('checks features against the vocabulary given', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'features.json': features('0.2.0', ['brand-new']), 'manifest.json': about('0.2.0') });
      const entry = { ...minimal(), features: ['brand-new'] };
      const dropped = (vocabulary: PruneOptions['vocabulary']) =>
        prune(entry, { hardware: false, vocabulary }).dropped.map((d) => d.pointer);
      assert.deepEqual(dropped(loadVocabulary(dir)), []);
      assert.deepEqual(dropped({ terms: [{ term: 'other', definition: 'Other.', aliases: [] }] }), ['/features']);
      assert.deepEqual(dropped(false), []);
    }));

  test('throws for a release that needs a newer package, or a folder without one', () =>
    withTempDir(async (dir) => {
      assert.throws(() => loadVocabulary(dir), /ENOENT/);
      await writeTree(dir, { 'features.json': features('0.2.0'), 'manifest.json': about('0.2.0', { ifw: '>=0.5.0' }) });
      assert.throws(() => loadVocabulary(dir, '0.4.0'), /needs instrument-firmware >=0\.5\.0, and this is 0\.4\.0/);
      assert.equal(loadVocabulary(dir, '0.5.0').version, '0.2.0');
    }));
});

describe('ifw vocabulary update', () => {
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
  const run = async (client: ReleaseClient, options: Parameters<typeof updateVocabulary>[1]) => {
    logs = [];
    await updateVocabulary(client, options);
    return logs.join('\n');
  };

  test('installs a newer release, then has nothing to do', () =>
    withHome(async (dir) => {
      const options = { bundledFile: await bundled(dir, '0.1.0'), replaces: true };
      const downloads: string[] = [];
      const releases = [release('0.1.0')];
      const client = fakeClient(releases, downloads);
      assert.match(await run(client, options), /vocabulary 0\.1\.0 is the newest release/);
      assert.deepEqual(downloads, []);
      releases.push(release('0.2.0'));
      assert.match(await run(client, options), /✔ vocabulary 0\.2\.0 \(was 0\.1\.0\): 1 terms/);
      assert.match(await run(client, options), /vocabulary 0\.2\.0 is the newest release/);
      assert.equal(downloads.length, 2);
    }));

  test('a damaged install is repaired', () =>
    withHome(async (dir) => {
      const options = { bundledFile: await bundled(dir, '0.1.0'), replaces: true };
      const client = fakeClient([release('0.2.0')]);
      await run(client, options);
      await writeFile(installedVocabularyFile(), '');
      assert.match(await run(client, options), /✔ vocabulary 0\.2\.0/);
      assert.equal(installedVocabulary()?.version, '0.2.0');
    }));

  test('a release that needs a newer ifw is not a failure', () =>
    withHome(async (dir) => {
      const options = { bundledFile: await bundled(dir, '0.1.0'), replaces: true, ifwVersion: '0.4.0' };
      const text = await run(fakeClient([release('0.2.0', { 'manifest.json': about('0.2.0', { ifw: '>=0.5.0' }) })]), options);
      assert.match(text, /vocabulary 0\.1\.0 is the newest this ifw can read\n +Vocabulary 0\.2\.0 needs ifw >=0\.5\.0, and this is ifw 0\.4\.0/);
      assert.equal(process.exitCode, undefined);
    }));

  test('one installed from another repo is replaced, whatever its version', () =>
    withHome(async (dir) => {
      const options = { bundledFile: await bundled(dir, '0.1.0'), replaces: true };
      process.env.IFW_PLUGIN_REPO = 'me/ifw-core';
      assert.match(await run(fakeClient([release('9.0.0')]), options), /9\.0\.0 \(was 0\.1\.0\) from me\/ifw-core/);
      delete process.env.IFW_PLUGIN_REPO;
      assert.match(await run(fakeClient([release('0.1.0')]), options), /ifw's own copy \(0\.1\.0\) is as new, so it is the one used/);
      assert.equal(installedVocabulary()?.repo, CORE_REPO);
    }));

  test('a checkout says it reads its own', () =>
    withHome(async (dir) => {
      const text = await run(fakeClient([release('0.2.0')]), { bundledFile: await bundled(dir, '0.1.0'), replaces: false });
      assert.match(text, /This ifw reads .*features\.json, not the installed one/);
    }));

  test('nothing released yet, and a failure', () =>
    withHome(async () => {
      assert.match(await run(fakeClient([]), {}), /No `features` vocabulary has been released from ifw-working-group\/ifw-core yet/);
      assert.equal(process.exitCode, undefined);
      await run({ releases: () => Promise.reject(new Error('HTTP 503')), download: () => Promise.reject(new Error('unused')) }, {});
      assert.match(errors.join('\n'), /could not update the vocabulary: HTTP 503/);
      assert.equal(process.exitCode, 1);
    }));
});

describe('the CLI', () => {
  test('a checkout ignores an installed vocabulary', () =>
    withHome(async (dir) => {
      await install([release('99.0.0')]);
      const env = { IFW_HOME: join(dir, 'home'), IFW_VOCABULARY: join(REPO, 'vocabulary/features.json') };
      assert.notEqual(JSON.parse(cli(['vocabulary', '--json'], PKG, env).stdout).version, '99.0.0');
    }));

  test('a packed copy reads a newer installed vocabulary, in `vocabulary` and `check`', () =>
    withHome(async (dir) => {
      // The package as `pnpm pack` lays it out, but run from source: its own registry/ is what makes it packed.
      const pkg = join(dir, 'pkg');
      await mkdir(pkg);
      for (const name of ['src', 'data', 'plugins', 'package.json']) await cp(join(PKG, name), join(pkg, name), { recursive: true });
      await cp(join(REPO, 'schemas'), join(pkg, 'schemas'), { recursive: true });
      await writeTree(pkg, { 'registry/package.json': '{"name":"ifw-registry","version":"0.1.0"}', 'vocabulary/package.json': about('0.1.0') });
      await cp(join(REPO, 'vocabulary/features.json'), join(pkg, 'vocabulary/features.json'));
      await symlink(join(PKG, 'node_modules'), join(pkg, 'node_modules'));
      await writeTree(dir, { 'entry/info.yaml': minimalText({ features: ['brand-new'] }) });
      const run = (...args: string[]) => {
        const env: NodeJS.ProcessEnv = { ...process.env, IFW_HOME: join(dir, 'home'), IFW_OFFLINE: '1', NO_COLOR: '1' };
        delete env.IFW_VOCABULARY;
        const r = spawnSync(process.execPath, [`${PKG}node_modules/tsx/dist/cli.mjs`, join(pkg, 'src/cli.ts'), ...args], { cwd: dir, env, encoding: 'utf8' });
        return { status: r.status, text: r.stdout + r.stderr };
      };
      const before = run('check', 'entry');
      assert.equal(before.status, 1, before.text);
      assert.match(before.text, /`brand-new` is not in the `features` vocabulary .*`ifw vocabulary update` gets the newest terms/);
      assert.match(run('vocabulary').text, /Version 0\.1\.0\. Anything/);
      await install([release('0.2.0', { 'features.json': features('0.2.0', ['brand-new']) })]);
      const after = run('check', 'entry');
      assert.equal(after.status, 0, after.text);
      assert.equal(JSON.parse(run('vocabulary', '--json').text).version, '0.2.0');
    }));
});
