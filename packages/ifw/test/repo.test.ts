import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, symlink } from 'node:fs/promises';
import { describe, test } from 'node:test';
import { stringify } from 'yaml';
import { parseInfo } from '../src/lib/document.js';
import { defaultsChain, defaultsOf, isEntryFile, knownReleases, loadEntry, loadRepo } from '../src/lib/repo.js';
import { listTags } from '../src/lib/git.js';
import { CORE_URL, IFW_URL, git, inRepo, makeRepo, minimalText, withTempDir, writeTree } from './helpers.js';

const entry = (extra: Record<string, unknown> = {}) => minimalText({ id: 'ent_5VRP0NJCM9QH9P6XS69T92HEC4', ...extra });
const rel = (root: string, path: string) => path.slice(root.length + 1);

/** Commit with a fixed date, then tag it. */
function commitOn(dir: string, date: string, tag: string): void {
  const env = { ...process.env, GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` };
  const run = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  run('commit', '-q', '--allow-empty', '-m', tag);
  run('tag', tag);
}

describe('loadRepo', () => {
  test('finds entries below the root, with their directories relative to it', () =>
    inRepo({ 'info.yaml': entry(), 'cards/a/info.yaml': entry(), 'cards/b/info.yml': entry() }, {}, async (dir) => {
      const repo = await loadRepo(dir);
      assert.equal(repo.root, dir);
      assert.equal(repo.isGit, true);
      assert.deepEqual(repo.entries.map((e) => e.relDir).sort(), ['.', 'cards/a', 'cards/b']);
      assert.ok(repo.entries.every((e) => e.duplicate === false));
    }));

  test('from a subdirectory it still finds the whole repo', () =>
    inRepo({ 'a/info.yaml': entry(), 'b/info.yaml': entry() }, {}, async (dir) => {
      const repo = await loadRepo(`${dir}/a`);
      assert.equal(repo.root, dir);
      assert.equal(repo.entries.length, 2);
    }));

  test('without git, the scanned directory is the root', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'x/info.yaml': entry() });
      const repo = await loadRepo(dir);
      assert.equal(repo.isGit, false);
      assert.equal(repo.root, dir);
      assert.equal(repo.entries.length, 1);
    }));

  test('a directory with both info.yaml and info.yml is one entry marked duplicate', () =>
    inRepo({ 'info.yaml': entry(), 'info.yml': entry() }, {}, async (dir) => {
      const repo = await loadRepo(dir);
      assert.equal(repo.entries.length, 1);
      assert.equal(repo.entries[0]!.duplicate, true);
      assert.equal(rel(dir, repo.entries[0]!.path), 'info.yaml');
    }));

  test('skips dot-directories, node_modules and submodules', () =>
    inRepo(
      {
        'ok/info.yaml': entry(),
        '.hidden/info.yaml': entry(),
        'node_modules/x/info.yaml': entry(),
        'sub/info.yaml': entry(),
        '.gitmodules': '[submodule "s"]\n\tpath = sub\n\turl = https://example.com/a/b\n',
      },
      {},
      async (dir) => {
        assert.deepEqual((await loadRepo(dir)).entries.map((e) => e.relDir), ['ok']);
      },
    ));

  test('only files whose schema is the spec\'s are entries; every info.yaml is a candidate', () =>
    inRepo(
      { 'info.yaml': entry(), 'docs/info.yaml': 'title: Docs site\n', 'vendor/info.yaml': 'schema: https://elsewhere.example/x.json\n', 'broken/info.yaml': 'a: [\n' },
      {},
      async (dir) => {
        const repo = await loadRepo(dir);
        // A file that doesn't parse stays an entry, so `check` reports its syntax error.
        assert.deepEqual(repo.entries.map((e) => e.relDir), ['.', 'broken']);
        assert.deepEqual(
          repo.candidates.map((c) => `${c.relDir}:${c.status}`),
          ['.:entry', 'broken:entry', 'docs:no-schema', 'vendor:foreign'],
        );
      },
    ));

  test('does not follow symlinked directories, so a link to a parent cannot loop or leave the repo', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'outside/info.yaml': entry() });
      await mkdir(`${dir}/repo`);
      await makeRepo(`${dir}/repo`, { files: { 'info.yaml': entry(), 'cards/a/info.yaml': entry() } });
      await symlink('..', `${dir}/repo/cards/up`);
      await symlink(`${dir}/outside`, `${dir}/repo/elsewhere`);
      const repo = await loadRepo(`${dir}/repo`);
      assert.deepEqual(repo.candidates.map((c) => c.relDir), ['.', 'cards/a']);
    }));

  test('root .ifw.yaml entries restrict discovery, and patterns that match nothing are listed', () =>
    inRepo(
      { '.ifw.yaml': stringify({ schema: IFW_URL, entries: ['cards/*', 'gone/*'] }), 'cards/a/info.yaml': entry(), 'other/info.yaml': entry() },
      {},
      async (dir) => {
        const repo = await loadRepo(dir);
        assert.deepEqual(repo.entries.map((e) => e.relDir), ['cards/a']);
        assert.deepEqual(repo.entryPatterns, ['cards/*', 'gone/*']);
        assert.deepEqual(repo.emptyPatterns, ['gone/*']);
      },
    ));

  test('a trailing slash on a pattern is ignored', () =>
    inRepo({ '.ifw.yaml': stringify({ schema: IFW_URL, entries: ['cards/a/'] }), 'cards/a/info.yaml': entry() }, {}, async (dir) => {
      assert.deepEqual((await loadRepo(dir)).entries.map((e) => e.relDir), ['cards/a']);
    }));

  test('directories holding both .ifw.yaml and .ifw.yml are recorded', () =>
    inRepo({ 'a/.ifw.yaml': 'defaults: {}\n', 'a/.ifw.yml': 'defaults: {}\n', 'a/info.yaml': entry() }, {}, async (dir) => {
      assert.deepEqual((await loadRepo(dir)).duplicateDefaults, [`${dir}/a`]);
    }));
});

describe('defaultsChain', () => {
  test('the .ifw.yaml files from the root down, root first', () =>
    inRepo(
      { '.ifw.yaml': 'defaults: {license: MIT}\n', 'cards/.ifw.yml': 'defaults: {kind: firmware}\n', 'cards/a/info.yaml': entry(), 'cards/b/.ifw.yaml': 'defaults: {}\n', 'cards/b/info.yaml': entry() },
      {},
      async (dir) => {
        const repo = await loadRepo(dir);
        assert.deepEqual(defaultsChain(repo, `${dir}/cards/a`).map((f) => rel(dir, f)), ['.ifw.yaml', 'cards/.ifw.yml']);
        assert.deepEqual(defaultsChain(repo, `${dir}/cards/b`).map((f) => rel(dir, f)), ['.ifw.yaml', 'cards/.ifw.yml', 'cards/b/.ifw.yaml']);
        assert.deepEqual(defaultsChain(repo, dir).map((f) => rel(dir, f)), ['.ifw.yaml']);
      },
    ));
  test('defaultsOf reads the defaults block, and is empty when it is not a mapping', () => {
    assert.deepEqual(defaultsOf(parseInfo('.ifw.yaml', 'defaults: {license: MIT}\n')), { license: 'MIT' });
    assert.deepEqual(defaultsOf(parseInfo('.ifw.yaml', 'defaults: [1]\n')), {});
    assert.deepEqual(defaultsOf(parseInfo('.ifw.yaml', 'a: 1\n')), {});
  });
});

describe('isEntryFile', () => {
  test('its schema is a URL of this spec, in any major version', () => {
    assert.equal(isEntryFile(parseInfo('info.yaml', `schema: ${CORE_URL}\n`)), true);
    assert.equal(isEntryFile(parseInfo('info.yaml', `schema: ${CORE_URL.replace('v1', 'v2')}\n`)), true);
    assert.equal(isEntryFile(parseInfo('info.yaml', 'schema: https://elsewhere.example/info/v1.json\n')), false);
    assert.equal(isEntryFile(parseInfo('info.yaml', 'name: x\n')), false);
  });
});

describe('knownReleases', () => {
  test('from tags: the tag minus a v is the version, newest first', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v1.0', 'v1.2', 'v1.10'] }, async (dir) => {
      const repo = await loadRepo(dir);
      const known = knownReleases(repo, {});
      assert.equal(known?.from, 'tags');
      assert.deepEqual(known?.releases.map((r) => [r.version, r.tag]), [['1.10', 'v1.10'], ['1.2', 'v1.2'], ['1.0', 'v1.0']]);
      assert.match(known!.releases[0]!.date ?? '', /^\d{4}-\d{2}-\d{2}$/);
    }));

  test('tags made on different dates are ordered by date, not by version', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { files: { 'info.yaml': entry() }, commit: false });
      git(dir, ['add', '-A']);
      commitOn(dir, '2018-03-01', 'v1.0');
      commitOn(dir, '2022-05-05', 'HSv1.99Repeating');
      commitOn(dir, '2020-01-01', 'v0.9');
      const repo = await loadRepo(dir);
      const releases = knownReleases(repo, {})!.releases;
      assert.deepEqual(releases.map((r) => r.version), ['HSv1.99Repeating', '0.9', '1.0']);
      assert.deepEqual(releases.map((r) => r.date), ['2022-05-05', '2020-01-01', '2018-03-01']);
      assert.deepEqual(listTags(dir).map((t) => t.tag), ['HSv1.99Repeating', 'v0.9', 'v1.0']);
    }));

  test('with several entries, release_tags picks an entry\'s tags and the * is the version', () =>
    inRepo({ 'a/info.yaml': entry(), 'b/info.yaml': entry() }, { tag: ['a-v1.0', 'b-v2.0', 'a-v1.1'] }, async (dir) => {
      const repo = await loadRepo(dir);
      assert.deepEqual(knownReleases(repo, { release_tags: 'a-v*' })!.releases.map((r) => r.version), ['1.1', '1.0']);
      assert.deepEqual(knownReleases(repo, { release_tags: 'b-v*' })!.releases.map((r) => r.version), ['2.0']);
    }));

  test('with several entries and no release_tags there are none', () =>
    inRepo({ 'a/info.yaml': entry(), 'b/info.yaml': entry() }, { tag: ['v1.0'] }, async (dir) => {
      assert.deepEqual(knownReleases(await loadRepo(dir), {}), { releases: [], from: 'tags' });
    }));

  test('with one entry, a release_tags that fits nothing gives no releases', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v1.0'] }, async (dir) => {
      assert.deepEqual(knownReleases(await loadRepo(dir), { release_tags: 'x-*' })!.releases, []);
    }));

  test('outside git nothing is known', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry() });
      assert.equal(knownReleases(await loadRepo(dir), {}), undefined);
    }));

  test('forge releases win over tags, with their asset names, newest first', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v1.0'] }, async (dir) => {
      const known = knownReleases(await loadRepo(dir), {}, [
        { tag: 'v2.0', date: '2024-01-01', assets: [] },
        { tag: 'v3.0', date: '2024-02-01', assets: [{ name: 'fw.bin' }] },
      ]);
      assert.equal(known?.from, 'forge');
      assert.deepEqual(known?.releases.map((r) => r.version), ['3.0', '2.0']);
      assert.deepEqual(known?.releases[0]!.assets, ['fw.bin']);
      assert.equal(known?.releases[0]!.date, '2024-02-01');
    }));

  test('an empty forge release list leaves the tags', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v1.0'] }, async (dir) => {
      assert.equal(knownReleases(await loadRepo(dir), {}, [])?.from, 'tags');
    }));

  test('loadEntry asks the forge only when online, and resolves for its newest release', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v1.0'], remote: 'git@github.com:example-owner/example-repo.git' }, async (dir) => {
      const repo = await loadRepo(dir);
      const forgeClient = () => ({ releases: async () => [{ tag: 'v3.0', date: '2024-01-01', assets: [] }] });
      const offline = await loadEntry(repo, repo.entries[0]!, `${dir}/info.yaml`, undefined, { forgeClient });
      assert.equal(offline.resolution.version, '1.0');
      const online = await loadEntry(repo, repo.entries[0]!, `${dir}/info.yaml`, undefined, { online: true, forgeClient });
      assert.equal(online.known?.from, 'forge');
      assert.equal(online.resolution.version, '3.0');
    }));
});

describe('loadEntry', () => {
  test('resolves defaults, the file and the versions key for the newest release', () =>
    inRepo(
      {
        '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { homepage: 'https://example.com' } }),
        'info.yaml': entry({ versions: { '>=2.0': { summary: 'Two.' } } }),
      },
      { tag: ['v1.0', 'v2.0'] },
      async (dir) => {
        const repo = await loadRepo(dir);
        const loaded = await loadEntry(repo, repo.entries[0]!, `${dir}/info.yaml`);
        assert.equal(loaded.resolution.version, '2.0');
        assert.equal(loaded.resolution.versionKey, '>=2.0');
        assert.equal(loaded.resolution.entry.summary, 'Two.');
        assert.equal(loaded.resolution.entry.homepage, 'https://example.com');
        assert.equal(loaded.defaults.length, 1);
      },
    ));
});
