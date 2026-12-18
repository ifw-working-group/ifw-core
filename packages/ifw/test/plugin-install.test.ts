/**
 * Site plugins as versioned GitHub releases of ifw-core: reading tags,
 * choosing a release, downloading and checking it, the plugin store, `pack`,
 * and the `ifw plugins` subcommands. GitHub is a fake `ReleaseClient` built
 * from strings.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { runCommand } from 'citty';
import pluginsCommand, { setReleaseClient } from '../src/commands/plugins.js';
import {
  CORE_REPO,
  availablePlugins,
  chooseRelease,
  fetchPluginRelease,
  githubPluginRelease,
  incompatibility,
  installFetched,
  installedPlugins,
  packPlugin,
  parsePluginSpec,
  parsePluginTag,
  pluginReleases,
  uninstall,
  type PluginRelease,
  type ReleaseAsset,
  type ReleaseClient,
} from '../src/lib/plugin-install.js';
import { bundledSchema, checkManifest, findPlugin, reloadPlugins } from '../src/lib/plugins.js';
import { PKG, cli, withTempDir, writeTree } from './helpers.js';

const SCHEMA_URL = 'https://site.example/schema/x-site/v1.json';
const schema = JSON.stringify({ $id: SCHEMA_URL, type: 'object', properties: { schema: { const: SCHEMA_URL } } });
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

type FakeRelease = PluginRelease & { files: Record<string, string> };

/** A release whose assets are the given files, each with its digest. */
function release(tag: string, files: Record<string, string>, extra: Partial<PluginRelease> = {}): FakeRelease {
  return {
    tag,
    draft: false,
    prerelease: false,
    assets: Object.keys(files).map((name) => ({ name, url: `${tag}/${name}`, digest: `sha256:${sha(files[name]!)}` })),
    files,
    ...extra,
  };
}

const manifest = (version: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ name: 'site', version, namespace: 'x-site', schemas: { [SCHEMA_URL]: './x-site.v1.json' }, publish: { type: 'mock' }, ...extra });

const siteRelease = (version: string, extra: Record<string, unknown> = {}, more: Record<string, string> = {}, flags: Partial<PluginRelease> = {}) =>
  release(`ifw-plugin-site@${version}`, { 'plugin.json': manifest(version, extra), 'x-site.v1.json': schema, ...more }, flags);

function fakeClient(releases: FakeRelease[], seen: string[] = []): ReleaseClient {
  return {
    async releases(repo) {
      seen.push(repo);
      return releases;
    },
    async download(asset: ReleaseAsset) {
      const text = releases.find((r) => r.assets.includes(asset))?.files[asset.name];
      if (text === undefined) throw new Error(`no such asset ${asset.url}`);
      return new TextEncoder().encode(text);
    },
  };
}

const fetchOne = (r: FakeRelease, ifwVersion = '0.5.0') => fetchPluginRelease(fakeClient([r]), CORE_REPO, pluginReleases([r])[0]!, ifwVersion);

/** Run with IFW_HOME (the store) set to `dir`, in this process. */
async function withHome<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const before = process.env.IFW_HOME;
  process.env.IFW_HOME = dir;
  reloadPlugins();
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.IFW_HOME;
    else process.env.IFW_HOME = before;
    reloadPlugins();
  }
}

describe('plugin names and release tags', () => {
  test('a plugin is named, with an optional version', () => {
    assert.deepEqual(parsePluginSpec('altstrument'), { name: 'altstrument' });
    assert.deepEqual(parsePluginSpec('altstrument@1.2.0'), { name: 'altstrument', version: '1.2.0' });
    assert.deepEqual(parsePluginSpec('my-site@v2.0.0-beta.1'), { name: 'my-site', version: '2.0.0-beta.1' });
  });
  test('anything else is refused', () => {
    for (const bad of ['owner/repo', 'Site', 'site@latest', 'site@1.2', '../x', '', '@1.0.0']) assert.equal(parsePluginSpec(bad), undefined, bad);
  });
  test('a release tag is ifw-plugin-<name>@<version>, which the CLI\'s tags are not', () => {
    assert.deepEqual(parsePluginTag('ifw-plugin-altstrument@1.2.0'), { name: 'altstrument', version: '1.2.0' });
    assert.deepEqual(parsePluginTag('ifw-plugin-my-site@0.1.0-rc.1'), { name: 'my-site', version: '0.1.0-rc.1' });
    for (const other of ['instrument-firmware@0.1.1', 'altstrument@1.2.0', 'ifw-plugin-@1.0.0', 'ifw-plugin-site@v1.0.0', 'ifw-plugin-site@1.0', 'v1.0.0']) {
      assert.equal(parsePluginTag(other), undefined, other);
    }
  });
  test('the GitHub API shape is read, with digests, and the API URL only with a token', () => {
    const raw = {
      tag_name: 'ifw-plugin-site@1.0.0',
      draft: false,
      prerelease: true,
      assets: [{ name: 'plugin.json', url: 'https://api.github.com/a/1', browser_download_url: 'https://github.com/d/1', digest: 'sha256:ab' }],
    };
    assert.deepEqual(githubPluginRelease(raw), {
      tag: 'ifw-plugin-site@1.0.0',
      draft: false,
      prerelease: true,
      assets: [{ name: 'plugin.json', url: 'https://github.com/d/1', digest: 'sha256:ab' }],
    });
    assert.equal(githubPluginRelease(raw, 'token')?.assets[0]?.url, 'https://api.github.com/a/1');
    assert.equal(githubPluginRelease({ name: 'no tag' }), undefined);
  });
  test('a manifest may say which versions of ifw it works with', () => {
    assert.equal(checkManifest({ name: 'a', ifw: '>=0.2.0 <1.0.0' }, 'p').ifw, '>=0.2.0 <1.0.0');
    assert.throws(() => checkManifest({ name: 'a', ifw: 'soon' }, 'p'), /`ifw` must be a version range/);
    assert.throws(() => checkManifest({ name: 'Bad Name' }, 'p'), /`name` must be lowercase/);
    assert.equal(incompatibility({ name: 'a', version: '1.0.0', ifw: '>=0.2.0' }, '0.3.0'), undefined);
    assert.equal(incompatibility({ name: 'a', version: '1.0.0', ifw: '>=0.2.0' }, '0.1.1'), 'a 1.0.0 needs ifw >=0.2.0, and this is ifw 0.1.1.');
  });
});

describe('choosing a release', () => {
  test('only plugin releases with a plugin.json, never drafts, and never the CLI\'s', () => {
    const list = pluginReleases([
      siteRelease('1.0.0'),
      release('instrument-firmware@0.1.1', { 'plugin.json': '{}' }),
      release('ifw-plugin-site@2.0.0', { 'x-site.v1.json': schema }),
      siteRelease('9.0.0', {}, {}, { draft: true }),
    ]);
    assert.deepEqual(list.map((c) => c.version), ['1.0.0']);
  });
  test('the newest that is not a pre-release, by semver', () => {
    const list = pluginReleases([siteRelease('1.2.0'), siteRelease('1.10.0'), siteRelease('2.0.0', {}, {}, { prerelease: true }), siteRelease('3.0.0-beta.1')]);
    assert.equal(chooseRelease(list, CORE_REPO, { name: 'site' }).version, '1.10.0');
  });
  test('a named version, pre-releases included', () => {
    const list = pluginReleases([siteRelease('1.0.0'), siteRelease('3.0.0-beta.1')]);
    assert.equal(chooseRelease(list, CORE_REPO, { name: 'site', version: '3.0.0-beta.1' }).version, '3.0.0-beta.1');
    assert.throws(() => chooseRelease(list, CORE_REPO, { name: 'site', version: '2.0.0' }), /no release site@2\.0\.0\. Released: 3\.0\.0-beta\.1, 1\.0\.0/);
  });
  test('only pre-releases: name one', () =>
    assert.throws(() => chooseRelease(pluginReleases([siteRelease('1.0.0-rc.1')]), CORE_REPO, { name: 'site' }), /only pre-releases\. Name one: `ifw plugins add site@<version>`/));
  test('a plugin that was never released lists the ones that were', () => {
    assert.throws(() => chooseRelease([], CORE_REPO, { name: 'site' }), /ifw-working-group\/ifw-core has released no plugin called site\. Released: none yet/);
    assert.throws(() => chooseRelease(pluginReleases([siteRelease('1.0.0')]), CORE_REPO, { name: 'other' }), /no plugin called other\. Released: site/);
  });
  test('available: the newest stable release of each plugin', () => {
    const other = release('ifw-plugin-other@0.3.0', { 'plugin.json': '{}' });
    const newest = availablePlugins(pluginReleases([siteRelease('1.0.0'), siteRelease('1.1.0'), siteRelease('2.0.0-rc.1'), other]));
    assert.deepEqual(newest.map((c) => `${c.name}@${c.version}`), ['other@0.3.0', 'site@1.1.0']);
  });
});

describe('downloading a release', () => {
  test('plugin.json and every file it names', async () => {
    const fetched = await fetchOne(siteRelease('1.0.0', {}, { 'notes.txt': 'not named, not fetched' }));
    assert.deepEqual([...fetched.files.keys()], ['plugin.json', 'x-site.v1.json']);
    assert.equal(fetched.manifest.version, '1.0.0');
  });
  test('the manifest must match the tag', async () => {
    await assert.rejects(fetchOne(release('ifw-plugin-site@1.0.0', { 'plugin.json': manifest('1.0.1'), 'x-site.v1.json': schema })), /says version 1\.0\.1, not 1\.0\.0/);
    await assert.rejects(fetchOne(release('ifw-plugin-site@1.0.0', { 'plugin.json': JSON.stringify({ name: 'site' }) })), /says version \(none\), not 1\.0\.0/);
    await assert.rejects(fetchOne(release('ifw-plugin-site@1.0.0', { 'plugin.json': JSON.stringify({ name: 'else', version: '1.0.0' }) })), /names the plugin else, not site/);
  });
  test('a release this ifw cannot use is refused', async () => {
    await assert.rejects(fetchOne(siteRelease('2.0.0', { ifw: '>=0.9.0' }), '0.5.0'), /site 2\.0\.0 needs ifw >=0\.9\.0, and this is ifw 0\.5\.0\. Update ifw, or install an older version of the plugin: `ifw plugins add site@<version>`/);
    assert.equal((await fetchOne(siteRelease('2.0.0', { ifw: '>=0.5.0' }), '0.5.0')).manifest.ifw, '>=0.5.0');
  });
  test('a named file must be a flat asset that exists', async () => {
    await assert.rejects(fetchOne(release('ifw-plugin-site@1.0.0', { 'plugin.json': manifest('1.0.0') })), /names \.\/x-site\.v1\.json, which the release does not have/);
    await assert.rejects(fetchOne(siteRelease('1.0.0', { checks: './lib/checks.js' })), /names \.\/lib\/checks\.js\. A released plugin's files are flat assets/);
    await assert.rejects(fetchOne(siteRelease('1.0.0', { checks: '../evil.js' })), /flat assets/);
  });
  test("an asset that does not match GitHub's digest is refused", async () => {
    const r = siteRelease('1.0.0');
    r.assets[1]!.digest = `sha256:${sha('something else')}`;
    await assert.rejects(fetchOne(r), /x-site\.v1\.json does not match the SHA-256 GitHub reports/);
  });
  test('an asset with no digest is accepted', async () => {
    const r = siteRelease('1.0.0');
    for (const asset of r.assets) delete asset.digest;
    assert.equal((await fetchOne(r)).files.size, 2);
  });
  test('plugin.json that is not JSON, or not a manifest', async () => {
    await assert.rejects(fetchOne(release('ifw-plugin-site@1.0.0', { 'plugin.json': 'nope' })), /plugin\.json is not JSON/);
    await assert.rejects(fetchOne(release('ifw-plugin-site@1.0.0', { 'plugin.json': JSON.stringify({ name: 'site', version: 'one' }) })), /`version` must be a semver/);
  });
});

describe('the plugin store', () => {
  test('an installed release is loaded, with where it came from, and its schema works offline', () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        const from = await installFetched(CORE_REPO, await fetchOne(siteRelease('1.0.0')), new Date('2026-12-18T00:00:00Z'));
        assert.deepEqual(from, {
          repo: CORE_REPO,
          tag: 'ifw-plugin-site@1.0.0',
          version: '1.0.0',
          installed: '2026-12-18T00:00:00.000Z',
          files: { 'plugin.json': sha(manifest('1.0.0')), 'x-site.v1.json': sha(schema) },
        });
        assert.deepEqual((await readdir(join(dir, 'plugins', 'site'))).sort(), ['installed.json', 'plugin.json', 'x-site.v1.json']);
        reloadPlugins();
        const plugin = findPlugin('x-site');
        assert.equal(plugin?.version, '1.0.0');
        assert.deepEqual(plugin?.source, { kind: 'installed', from });
        assert.equal(bundledSchema(SCHEMA_URL)?.$id, SCHEMA_URL);
        assert.deepEqual(installedPlugins().map((p) => p.name), ['site']);
      }),
    ));
  test('a newer release replaces the old one, with nothing left behind', () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        for (const version of ['1.0.0', '1.1.0']) await installFetched(CORE_REPO, await fetchOne(siteRelease(version)));
        assert.deepEqual(await readdir(join(dir, 'plugins')), ['site']);
        reloadPlugins();
        assert.equal(findPlugin('site')?.version, '1.1.0');
      }),
    ));
  test('a folder in the store without installed.json is skipped', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'plugins/half/plugin.json': JSON.stringify({ name: 'half' }) });
      await withHome(dir, async () => assert.equal(findPlugin('half'), undefined));
    }));
  test('uninstall removes only what is in the store', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'plugins/site/plugin.json': manifest('1.0.0'),
        'plugins/site/installed.json': JSON.stringify({ repo: CORE_REPO, tag: 'ifw-plugin-site@1.0.0', version: '1.0.0' }),
      });
      await withHome(dir, async () => {
        assert.equal(await uninstall('examplesite'), false);
        assert.equal(await uninstall('../plugins'), false);
        assert.equal(await uninstall('site'), true);
        assert.equal(existsSync(join(dir, 'plugins', 'site')), false);
      });
    }));
});

describe('packing a plugin folder for release', () => {
  const pkg = (version = '1.2.0', name = 'ifw-plugin-site') => JSON.stringify({ name, version, private: true });
  const sourceManifest = (extra: Record<string, unknown> = {}) => {
    const m = JSON.parse(manifest('0.0.0', extra));
    delete m.version;
    return JSON.stringify(m);
  };
  test("files in subfolders are laid out flat, with package.json's version written in", () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'src/package.json': pkg(),
        'src/plugin.json': sourceManifest({ schemas: { [SCHEMA_URL]: './schemas/x-site.v1.json' }, checks: './dist/checks.js', seed: { type: 'mock', file: 'fixtures/seed.json' } }),
        'src/schemas/x-site.v1.json': schema,
        'src/dist/checks.js': 'export default () => [];',
        'src/fixtures/seed.json': '{}',
      });
      const result = await packPlugin(join(dir, 'src'), join(dir, 'out'));
      assert.equal(result.tag, 'ifw-plugin-site@1.2.0');
      assert.deepEqual(result.assets, ['plugin.json', 'x-site.v1.json', 'checks.js', 'seed.json']);
      const packed = JSON.parse(await readFile(join(dir, 'out', 'plugin.json'), 'utf8'));
      assert.equal(packed.version, '1.2.0');
      assert.deepEqual(packed.schemas, { [SCHEMA_URL]: './x-site.v1.json' });
      assert.equal(packed.checks, './checks.js');
      assert.deepEqual(packed.seed, { type: 'mock', file: './seed.json' });
      assert.equal(await readFile(join(dir, 'out', 'checks.js'), 'utf8'), 'export default () => [];');
    }));
  test('the version is only in package.json, which is named for the plugin', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'both/package.json': pkg(),
        'both/plugin.json': manifest('1.2.0'),
        'both/x-site.v1.json': schema,
        'misnamed/package.json': pkg('1.0.0', 'site-plugin'),
        'misnamed/plugin.json': sourceManifest(),
        'misnamed/x-site.v1.json': schema,
        'none/plugin.json': sourceManifest(),
        'none/x-site.v1.json': schema,
      });
      await assert.rejects(packPlugin(join(dir, 'both'), join(dir, 'out')), /has its own `version`\. Leave it out: the version is package\.json's, which bumpy bumps/);
      await assert.rejects(packPlugin(join(dir, 'misnamed'), join(dir, 'out')), /is named site-plugin; a plugin's package is named ifw-plugin-site/);
      await assert.rejects(packPlugin(join(dir, 'none'), join(dir, 'out')), /has no `version`, and there is no package\.json/);
    }));
  test('without a package.json, the manifest\'s own version is used', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'plugin.json': manifest('0.4.0'), 'x-site.v1.json': schema });
      assert.equal((await packPlugin(dir, join(dir, 'out'))).tag, 'ifw-plugin-site@0.4.0');
    }));
  test('two files with the same name, a missing file, or one outside the folder are refused', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'a/plugin.json': manifest('1.0.0', { schemas: { [SCHEMA_URL]: './one/s.json' }, checks: './two/s.json' }),
        'a/one/s.json': schema,
        'a/two/s.json': 'x',
        'b/plugin.json': manifest('1.0.0'),
        'c/plugin.json': manifest('1.0.0', { checks: '../outside.js' }),
        'c/x-site.v1.json': schema,
        'outside.js': '',
      });
      await assert.rejects(packPlugin(join(dir, 'a'), join(dir, 'out')), /two files called s\.json/);
      await assert.rejects(packPlugin(join(dir, 'b'), join(dir, 'out')), /names \.\/x-site\.v1\.json, which does not exist/);
      await assert.rejects(packPlugin(join(dir, 'c'), join(dir, 'out')), /outside the plugin folder/);
    }));
  test('what pack writes is what add installs', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'src/package.json': pkg('2.0.0'), 'src/plugin.json': sourceManifest({ schemas: { [SCHEMA_URL]: './s/x-site.v1.json' } }), 'src/s/x-site.v1.json': schema });
      const { tag, assets } = await packPlugin(join(dir, 'src'), join(dir, 'out'));
      const files = Object.fromEntries(await Promise.all(assets.map(async (name) => [name, await readFile(join(dir, 'out', name), 'utf8')] as const)));
      await withHome(join(dir, 'home'), async () => {
        await installFetched(CORE_REPO, await fetchOne(release(tag, files)));
        reloadPlugins();
        assert.equal(findPlugin('site')?.version, '2.0.0');
        assert.equal(bundledSchema(SCHEMA_URL)?.$id, SCHEMA_URL);
      });
    }));
});

describe('ifw plugins add, update and available', () => {
  let logs: string[];
  let errors: string[];
  const { log, error } = console;
  const repoBefore = process.env.IFW_PLUGIN_REPO;
  beforeEach(() => {
    logs = [];
    errors = [];
    console.log = (...args: unknown[]) => void logs.push(args.join(' '));
    console.error = (...args: unknown[]) => void errors.push(args.join(' '));
    process.exitCode = undefined;
    delete process.env.IFW_PLUGIN_REPO;
  });
  afterEach(() => {
    console.log = log;
    console.error = error;
    process.exitCode = undefined;
    if (repoBefore === undefined) delete process.env.IFW_PLUGIN_REPO;
    else process.env.IFW_PLUGIN_REPO = repoBefore;
  });
  const run = (rawArgs: string[]) => runCommand(pluginsCommand, { rawArgs });

  test("add installs the newest release from ifw-core's releases; update moves to a newer one", () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        const seen: string[] = [];
        const releases = [siteRelease('1.0.0')];
        setReleaseClient(() => fakeClient(releases, seen));
        await run(['add', 'site']);
        assert.equal(process.exitCode, undefined, errors.join('\n'));
        assert.deepEqual(seen, [CORE_REPO]);
        assert.match(logs.join('\n'), /✔ site 1\.0\.0\n +x-site \(v1\) +publish: mock +seed: none/);
        releases.push(siteRelease('1.1.0'));
        logs = [];
        await run(['update']);
        assert.match(logs.join('\n'), /✔ site 1\.1\.0 \(was 1\.0\.0\)/);
        logs = [];
        await run(['update', 'site']);
        assert.match(logs.join('\n'), /site 1\.1\.0 is the newest release/);
      }),
    ));
  test('add pins a version, and update does not go backwards', () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        setReleaseClient(() => fakeClient([siteRelease('1.0.0'), siteRelease('1.1.0'), siteRelease('2.0.0-rc.1')]));
        await run(['add', 'site@2.0.0-rc.1']);
        reloadPlugins();
        assert.equal(findPlugin('site')?.version, '2.0.0-rc.1');
        await run(['update']);
        assert.match(logs.join('\n'), /site 2\.0\.0-rc\.1 is the newest release/);
      }),
    ));
  test('a plugin that was never released is reported, and nothing is installed', () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        setReleaseClient(() => fakeClient([siteRelease('1.0.0')]));
        await run(['add', 'nowhere']);
        assert.equal(process.exitCode, 1);
        assert.match(errors.join('\n'), /has released no plugin called nowhere\. Released: site/);
        assert.equal(existsSync(join(dir, 'plugins')), false);
      }),
    ));
  test('IFW_PLUGIN_REPO reads another repo, and its install is not replaced from ifw-core', () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        const seen: string[] = [];
        setReleaseClient(() => fakeClient([siteRelease('1.0.0')], seen));
        process.env.IFW_PLUGIN_REPO = 'me/ifw-core';
        await run(['add', 'site']);
        assert.match(logs.join('\n'), /✔ site 1\.0\.0 from me\/ifw-core/);
        delete process.env.IFW_PLUGIN_REPO;
        await run(['add', 'site']);
        assert.deepEqual(seen, ['me/ifw-core', CORE_REPO]);
        assert.match(errors.join('\n'), /site is installed from me\/ifw-core's releases\. Remove it first: `ifw plugins remove site`/);
      }),
    ));
  test('available lists the newest release of each plugin, and which are installed', () =>
    withTempDir((dir) =>
      withHome(dir, async () => {
        const releases = [siteRelease('1.0.0'), release('ifw-plugin-other@0.3.0', { 'plugin.json': '{}' })];
        setReleaseClient(() => fakeClient(releases));
        await run(['add', 'site']);
        releases.push(siteRelease('1.1.0'));
        logs = [];
        await run(['available']);
        assert.match(logs.join('\n'), /other +0\.3\.0\nsite +1\.1\.0 +installed: 1\.0\.0\n\nInstall one with `ifw plugins add <name>`/);
        logs = [];
        await run(['available', '--json']);
        assert.deepEqual(JSON.parse(logs.join('\n')), [
          { name: 'other', version: '0.3.0', tag: 'ifw-plugin-other@0.3.0' },
          { name: 'site', version: '1.1.0', tag: 'ifw-plugin-site@1.1.0' },
        ]);
      }),
    ));
  test('available with nothing released says so', async () => {
    setReleaseClient(() => fakeClient([]));
    await run(['available']);
    assert.match(logs.join('\n'), /No plugins have been released from ifw-working-group\/ifw-core yet/);
  });
});

describe('ifw plugins (CLI)', () => {
  const installed = (dir: string, repo = CORE_REPO) =>
    writeTree(dir, {
      'plugins/site/plugin.json': manifest('1.4.0'),
      'plugins/site/x-site.v1.json': schema,
      'plugins/site/installed.json': JSON.stringify({ repo, tag: 'ifw-plugin-site@1.4.0', version: '1.4.0', installed: '', files: {} }),
    });
  test('the list says where each plugin came from', () =>
    withTempDir(async (dir) => {
      await installed(dir);
      await writeTree(dir, { 'dev/plugin.json': JSON.stringify({ name: 'dev', version: '0.1.0' }) });
      const r = cli(['plugins'], PKG, { IFW_HOME: dir, IFW_PLUGIN_PATH: join(dir, 'dev') });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /examplesite .*\n +bundled with ifw/);
      assert.match(r.stdout, /site +x-site \(public, v1\) +publish: mock .*\n +installed 1\.4\.0\n/);
      assert.match(r.stdout, /dev .*\n +0\.1\.0 from IFW_PLUGIN_PATH/);
      assert.match(r.stdout, /`ifw plugins available` lists the plugins released from ifw-core/);
      const json = JSON.parse(cli(['plugins', '--json'], PKG, { IFW_HOME: dir }).stdout);
      assert.deepEqual(json.map((p: { name: string; source: { kind: string } }) => [p.name, p.source.kind]), [['examplesite', 'bundled'], ['site', 'installed']]);
    }));
  test('one installed from another repo says so', () =>
    withTempDir(async (dir) => {
      await installed(dir, 'me/ifw-core');
      assert.match(cli(['plugins'], PKG, { IFW_HOME: dir }).stdout, /installed 1\.4\.0 from me\/ifw-core/);
    }));
  test('an installed plugin is used like any other', () =>
    withTempDir(async (dir) => {
      await installed(dir);
      const r = cli(['schema', 'x-site'], PKG, { IFW_HOME: dir });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(JSON.parse(r.stdout).$id, SCHEMA_URL);
    }));
  test('remove takes an installed plugin out, and refuses others', () =>
    withTempDir(async (dir) => {
      await installed(dir);
      const r = cli(['plugins', 'remove', 'site'], PKG, { IFW_HOME: dir });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /✔ removed site/);
      assert.equal(existsSync(join(dir, 'plugins', 'site')), false);
      const bundled = cli(['plugins', 'remove', 'examplesite'], PKG, { IFW_HOME: dir });
      assert.equal(bundled.status, 1);
      assert.match(bundled.stderr, /examplesite is bundled with ifw, not installed with `ifw plugins add`/);
      assert.match(cli(['plugins', 'remove', 'nope'], PKG, { IFW_HOME: dir }).stderr, /no plugin named nope is installed/);
    }));
  test('add refuses something that is not a plugin name, without asking GitHub', () => {
    const r = cli(['plugins', 'add', 'philmillman/altstrument']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /`philmillman\/altstrument` is not a plugin name, or `<name>@<version>`\. See `ifw plugins available`/);
  });
  test('update with nothing installed says so', () => assert.match(cli(['plugins', 'update']).stdout, /No plugins are installed/));
  test('pack writes the assets into .release/', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, {
        'p/package.json': JSON.stringify({ name: 'ifw-plugin-site', version: '1.0.0', private: true }),
        'p/plugin.json': JSON.stringify({ name: 'site', namespace: 'x-site', schemas: { [SCHEMA_URL]: './schemas/x-site.v1.json' } }),
        'p/schemas/x-site.v1.json': schema,
      });
      const r = cli(['plugins', 'pack', 'p'], dir);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /✔ ifw-plugin-site@1\.0\.0: 2 assets in p\/\.release\/\n +plugin\.json\n +x-site\.v1\.json/);
      assert.ok(existsSync(join(dir, 'p', '.release', 'x-site.v1.json')));
    }));
  test('pack fails on a schema that is not a valid public extension', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'plugin.json': manifest('1.0.0'), 'x-site.v1.json': JSON.stringify({ $id: SCHEMA_URL, type: 'array' }) });
      const r = cli(['plugins', 'pack', '--out', 'out'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /✖ \.\/x-site\.v1\.json: must describe the block itself/);
    }));
  test('pack fails when a schema file is listed under another URL', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'plugin.json': manifest('1.0.0'), 'x-site.v1.json': schema.replaceAll(SCHEMA_URL, 'https://other.example/v1.json') });
      assert.match(cli(['plugins', 'pack', '--out', 'out'], dir).stderr, /its `\$id` is https:\/\/other\.example\/v1\.json, but plugin\.json lists it as/);
    }));
  test('an unknown site points at ifw plugins available', () => {
    assert.match(cli(['schema', 'x-nowhere']).stderr, /`ifw plugins available` lists the plugins you can install/);
    assert.match(cli(['publish', 'nowhere', '--dry-run']).stderr, /`ifw plugins available` lists the plugins you can install/);
  });
});

/** Every plugin in ifw-core's plugins/ folder must be releasable as it stands. */
describe("ifw-core's own plugins", () => {
  const root = join(PKG, '..', '..', 'plugins');
  const folders = existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : [];
  for (const name of folders) {
    test(`plugins/${name} packs cleanly`, () =>
      withTempDir(async (dir) => {
        const r = cli(['plugins', 'pack', join(root, name), '--out', join(dir, 'out')]);
        assert.equal(r.status, 0, r.stderr);
        const packed = JSON.parse(await readFile(join(dir, 'out', 'plugin.json'), 'utf8'));
        assert.equal(packed.name, name, 'the folder is named for the plugin');
        if (packed.namespace !== undefined) assert.equal(packed.namespace, `x-${name}`, 'the namespace is x-<name> (GOVERNANCE.md, Site plugins)');
        assert.ok(packed.schemas && Object.keys(packed.schemas).length, 'every plugin has its extension schema');
        const pkg = JSON.parse(await readFile(join(root, name, 'package.json'), 'utf8'));
        assert.equal(pkg.private, true, 'a plugin package is private: it is released on GitHub, not npm');
      }));
  }
  test('plugins/ is a workspace folder with a README', () => assert.ok(existsSync(join(root, 'README.md'))));
});
