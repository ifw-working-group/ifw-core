import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { schemaUrl, specValidator } from '../src/lib/schema.js';
import {
  addBasedOn,
  buildLock,
  digestSha256,
  ensureHashes,
  entryRepoUrl,
  gitPinReader,
  isOffline,
  lockProblems,
  parseGitmodules,
  sameLock,
  selectReleases,
  serializeLock,
  syncPaths,
  type ForgeAsset,
  type ForgeClient,
  type ForgeRelease,
  type PinReader,
} from '../src/lib/sync.js';
import { computeId } from '../src/lib/identity.js';

const CORE = 'https://instrument-firmware.example/info/v1.json';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const HEX = (c: string) => c.repeat(64);

async function withTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'ifw-sync-')));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A local git repo with an `origin` remote and the given files, committed. */
async function makeRepo(dir: string, files: Record<string, string>, remote = 'git@github.com:example-owner/example-repo.git'): Promise<void> {
  run(dir, 'init', '-q', '-b', 'main');
  run(dir, 'config', 'user.name', 'Test');
  run(dir, 'config', 'user.email', 'test@example.com');
  run(dir, 'config', 'commit.gpgsign', 'false');
  run(dir, 'config', 'tag.gpgsign', 'false');
  if (remote) run(dir, 'remote', 'add', 'origin', remote);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  run(dir, 'add', '-A');
  run(dir, 'commit', '-q', '-m', 'init');
}

const entryYaml = (extra = '') =>
  `schema: ${CORE}\nname: Test Project\nkind: firmware\nsummary: Adds a test oscillator to the device.\nauthors:\n  - name: Jane Doe\nlicense: MIT\ntargets: [korg-nts-1]\n${extra}`;

const asset = (name: string, sha256?: string): ForgeAsset => ({ name, url: `https://dl.example/${name}`, sha256 });
const release = (tag: string, date: string, assets: ForgeAsset[] = [], draft = false): ForgeRelease => ({ tag, date, assets, draft });

function fakeClient(releases: ForgeRelease[], extra: Partial<ForgeClient> = {}) {
  const downloaded: string[] = [];
  const client: ForgeClient = {
    releases: async () => releases,
    async download(a) {
      downloaded.push(a.name);
      return (async function* () {
        yield new TextEncoder().encode(`bytes of ${a.name}`);
      })();
    },
    ...extra,
  };
  return { client, downloaded };
}

const lockOf = (entry: Record<string, unknown>, releases: ForgeRelease[], more: Record<string, unknown> = {}) =>
  buildLock({ entry, soleEntry: true, releases, synced: '2026-12-09', repo: 'https://github.com/o/r', ...more });

describe('selectReleases and buildLock', () => {
  test('orders releases newest first by date, even when tags do not parse as versions', () => {
    const entry = { schema: schemaUrl('info'), name: 'X' };
    const releases = [release('v1.0', '2018-07-20'), release('HSv1.99Repeating', '2022-06-19'), release('HSv1.8', '2020-01-02')];
    const order = selectReleases({ entry, soleEntry: true, releases }).map((selected) => selected.version);
    assert.deepEqual(order, ['HSv1.99Repeating', 'HSv1.8', '1.0']);
  });

  test('on the same date, the higher version comes first', () => {
    const entry = { schema: schemaUrl('info'), name: 'X' };
    const releases = [release('v1.0.0', '2026-01-01'), release('v1.0.1', '2026-01-01')];
    assert.deepEqual(selectReleases({ entry, soleEntry: true, releases }).map((selected) => selected.version), ['1.0.1', '1.0.0']);
  });

  test('one entry owns every release, newest first, v prefix removed', () => {
    const { lock } = lockOf({}, [release('v1.0.0', '2026-01-01'), release('v1.10.0', '2026-03-01'), release('v1.2.0', '2026-02-01')]);
    assert.deepEqual(lock.releases?.map((r) => r.version), ['1.10.0', '1.2.0', '1.0.0']);
    assert.deepEqual(lock.releases?.[0], { version: '1.10.0', tag: 'v1.10.0', date: '2026-03-01' });
  });

  test('drafts never count', () => {
    const { lock } = lockOf({}, [release('v1.0.0', '2026-01-01'), release('v2.0.0', '2026-02-01', [], true)]);
    assert.deepEqual(lock.releases?.map((r) => r.tag), ['v1.0.0']);
  });

  test('with several entries, release_tags picks the tags and none means no releases', () => {
    const releases = [release('a-1.0', '2026-01-01'), release('b-2.0', '2026-01-02')];
    const a = buildLock({ entry: { release_tags: 'a-*' }, soleEntry: false, releases, synced: '2026-12-09', repo: 'r' });
    assert.deepEqual(a.lock.releases?.map((r) => [r.version, r.tag]), [['1.0', 'a-1.0']]);
    const none = buildLock({ entry: {}, soleEntry: false, releases, synced: '2026-12-09', repo: 'r' });
    assert.equal(none.lock.releases, undefined);
  });

  test('assets: patterns in artifacts and parts, matched per release; a versions key replaces top-level artifacts', () => {
    const entry = {
      artifacts: [{ release_asset: 'app-*.bin' }, { parts: [{ release_asset: 'boot.bin' }, { file: 'x.bin' }] }],
      versions: { '<2.0': { artifacts: [{ release_asset: 'legacy-*.zip' }] } },
    };
    const { lock } = lockOf(entry, [
      release('v2.0.0', '2026-02-01', [asset('app-2.bin', HEX('a')), asset('boot.bin', HEX('b')), asset('legacy-2.zip', HEX('c')), asset('other.txt', HEX('d'))]),
      release('v1.0.0', '2026-01-01', [asset('app-1.bin', HEX('e')), asset('legacy-1.zip', HEX('f'))]),
    ]);
    assert.deepEqual(lock.releases?.[0]?.assets, { 'app-2.bin': { sha256: HEX('a') }, 'boot.bin': { sha256: HEX('b') } });
    assert.deepEqual(lock.releases?.[1]?.assets, { 'legacy-1.zip': { sha256: HEX('f') } });
  });

  test('no release_asset patterns, no assets key', () => {
    const { lock } = lockOf({}, [release('v1', '2026-01-01', [asset('a.bin', HEX('a'))])]);
    assert.equal(lock.releases?.[0]?.assets, undefined);
  });

  test('a pattern matching several assets records them all and warns', () => {
    const { lock, warnings } = lockOf({ artifacts: [{ release_asset: 'app-*.bin' }] }, [
      release('v1', '2026-01-01', [asset('app-a.bin', HEX('a')), asset('app-b.bin', HEX('b'))]),
    ]);
    assert.equal(Object.keys(lock.releases![0]!.assets!).length, 2);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /matches 2 assets/);
  });

  test('an asset without a hash is an error', () => {
    assert.throws(() => lockOf({ artifacts: [{ release_asset: '*.bin' }] }, [release('v1', '2026-01-01', [asset('a.bin')])]), /no sha256/);
  });

  test('digest wins; otherwise the asset is downloaded and hashed', async () => {
    const entry = { artifacts: [{ release_asset: '*.bin' }] };
    const releases = [release('v1', '2026-01-01', [asset('a.bin', HEX('a')), asset('b.bin')])];
    const { client, downloaded } = fakeClient(releases);
    await ensureHashes(selectReleases({ entry, soleEntry: true, releases }), client);
    assert.deepEqual(downloaded, ['b.bin']);
    assert.equal(releases[0]!.assets[0]!.sha256, HEX('a'));
    assert.equal(releases[0]!.assets[1]!.sha256, sha('bytes of b.bin'));
  });

  test('digestSha256 reads GitHub digests only', () => {
    assert.equal(digestSha256(`sha256:${HEX('A')}`), HEX('a'));
    assert.equal(digestSha256('sha1:abc'), undefined);
    assert.equal(digestSha256(undefined), undefined);
  });

  test('pins: top level and per release, only for dependencies without a version', () => {
    const seen: [string[], string | undefined][] = [];
    const pins: PinReader = (deps, ref) => {
      seen.push([deps.map((d) => d.name), ref]);
      return Object.fromEntries(deps.map((d) => [d.name, { commit: '1234567', from: '.gitmodules' }]));
    };
    const entry = { built_with: { dependencies: ['libdaisy', { name: 'daisysp', version: '1.0.0' }, { name: 'other', source: 'https://x/y' }] } };
    const { lock } = lockOf(entry, [release('v1', '2026-01-01')], { pins });
    assert.deepEqual(lock.dependencies && Object.keys(lock.dependencies), ['libdaisy', 'other']);
    assert.deepEqual(lock.releases?.[0]?.dependencies && Object.keys(lock.releases[0].dependencies), ['libdaisy', 'other']);
    assert.deepEqual(seen[0], [['libdaisy', 'other'], 'refs/tags/v1']);
  });

  test('empty optional keys are omitted', () => {
    const { lock } = lockOf({}, []);
    assert.deepEqual(Object.keys(lock), ['schema', 'synced', 'repo']);
  });
});

describe('serializeLock', () => {
  const entry = { artifacts: [{ release_asset: '*.bin' }], built_with: { dependencies: ['libdaisy'] } };
  const pins: PinReader = (deps) => Object.fromEntries(deps.map((d) => [d.name, { version: '1.2', from: 'package.json' }]));
  const { lock } = lockOf(entry, [release('v1.3', '2026-11-02', [asset('a.bin', HEX('a'))])], { files: { 'build/a.bin': HEX('1') }, pins });
  const text = serializeLock(lock);

  test('header, quoted versions, plain dates, one-line hashes', () => {
    assert.ok(text.startsWith('# info-lock.yaml. Written by `ifw sync`; do not edit.\n'));
    assert.match(text, /version: "1\.3"/);
    assert.match(text, /date: 2026-11-02/);
    assert.match(text, /a\.bin: \{ sha256: a{64} \}/);
    assert.match(text, /libdaisy: \{ version: "1\.2", from: package\.json \}/);
  });

  test('reads back as strings and validates', () => {
    const back = parse(text, { version: '1.2' });
    assert.equal(back.releases[0].version, '1.3');
    assert.equal(typeof back.synced, 'string');
    assert.deepEqual(lockProblems(text), []);
    const value: unknown = back;
    assert.ok(specValidator('info-lock')(value));
    assert.equal(back.schema, schemaUrl('info-lock'));
  });

  test('an invalid lock is reported', () => {
    assert.ok(lockProblems(text.replace('repo: https://github.com/o/r', 'repo: not a url')).length > 0);
  });

  test('sameLock ignores synced only', () => {
    assert.ok(sameLock(lock, { ...lock, synced: '2030-01-01' }));
    assert.ok(!sameLock(lock, { ...lock, repo: 'https://x.example/y' }));
  });
});

describe('entryRepoUrl', () => {
  test('root entry is the repo itself', () => assert.equal(entryRepoUrl('https://github.com/o/r', 'github', '.', 'main'), 'https://github.com/o/r'));
  test('GitHub uses /tree/ and Forgejo /src/branch/', () => {
    assert.equal(entryRepoUrl('https://github.com/o/r', 'github', 'fw/one', 'main'), 'https://github.com/o/r/tree/main/fw/one');
    assert.equal(entryRepoUrl('https://codeberg.org/o/r', 'forgejo', 'fw/one', 'dev'), 'https://codeberg.org/o/r/src/branch/dev/fw/one');
  });
  test('GitLab uses /-/tree/', () =>
    assert.equal(entryRepoUrl('https://gitlab.com/g/s/r', 'gitlab', 'fw/one', 'main'), 'https://gitlab.com/g/s/r/-/tree/main/fw/one'));
  test('odd folder names are encoded', () =>
    assert.equal(entryRepoUrl('https://github.com/o/r', 'github', '03 Turing', 'main'), 'https://github.com/o/r/tree/main/03%20Turing'));
});

describe('addBasedOn', () => {
  test('goes after same_as and keeps comments', () => {
    const text = '# top\nname: X # name\nsame_as: [https://a.example/x]\n# versions below\nversions:\n  "1.0": { license: MIT }\n';
    const out = addBasedOn(text, 'ent_ABC');
    assert.ok(out.includes('# top') && out.includes('# name') && out.includes('# versions below'));
    assert.ok(out.indexOf('based_on') > out.indexOf('same_as') && out.indexOf('based_on') < out.indexOf('versions:'));
  });
  test('without same_as it lands before versions and x- blocks', () => {
    const out = addBasedOn('name: X\nversions: {}\nx-site: {}\n', 'ent_ABC');
    assert.ok(out.indexOf('based_on') < out.indexOf('versions'));
  });
  test('leaves an existing based_on alone', () => {
    const text = 'name: X\nbased_on: ent_OLD\n';
    assert.equal(addBasedOn(text, 'ent_NEW'), text);
  });
});

describe('pins', () => {
  test('parseGitmodules', () => {
    const mods = parseGitmodules('[submodule "libDaisy"]\n\tpath = lib/libDaisy\n\turl = https://github.com/electro-smith/libDaisy.git\n');
    assert.deepEqual(mods, [{ name: 'libDaisy', path: 'lib/libDaisy', url: 'https://github.com/electro-smith/libDaisy.git' }]);
  });

  test('.gitmodules by name, by source URL, and package.json; per tag', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, {
        '.gitmodules':
          '[submodule "libDaisy"]\n\tpath = lib/libDaisy\n\turl = https://github.com/electro-smith/libDaisy.git\n[submodule "dsp"]\n\tpath = third_party/dsp\n\turl = git@github.com:electro-smith/DaisySP.git\n',
        'package.json': JSON.stringify({ dependencies: { '@scope/ui-kit': '^2.1.0' }, devDependencies: { tonal: '~1.0.0' } }),
      });
      const first = 'a'.repeat(40);
      const second = 'b'.repeat(40);
      run(dir, 'update-index', '--add', '--cacheinfo', `160000,${first},lib/libDaisy`);
      run(dir, 'update-index', '--add', '--cacheinfo', `160000,${first},third_party/dsp`);
      run(dir, 'commit', '-q', '-m', 'add submodules');
      run(dir, 'tag', 'v1.0.0');
      run(dir, 'update-index', '--cacheinfo', `160000,${second},lib/libDaisy`);
      run(dir, 'commit', '-q', '-m', 'bump');

      const notes: string[] = [];
      const read = gitPinReader(dir, '.', notes);
      const deps = [{ name: 'libdaisy' }, { name: 'daisysp', source: 'https://github.com/electro-smith/DaisySP' }, { name: 'ui-kit' }, { name: 'tonal' }, { name: 'missing' }];
      assert.deepEqual(read(deps), {
        libdaisy: { commit: 'bbbbbbb', from: '.gitmodules' },
        daisysp: { commit: 'aaaaaaa', from: '.gitmodules' },
        'ui-kit': { version: '^2.1.0', from: 'package.json' },
        tonal: { version: '~1.0.0', from: 'package.json' },
      });
      assert.equal(read([{ name: 'libdaisy' }], 'refs/tags/v1.0.0').libdaisy?.commit, 'aaaaaaa');
      assert.deepEqual(read([{ name: 'libdaisy' }], 'refs/tags/v9'), {});
      assert.match(notes.join('\n'), /v9 is not in this clone/);
    }));

  test('a monorepo entry cannot point at the root .gitmodules', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { '.gitmodules': '[submodule "libdaisy"]\n\tpath = libdaisy\n\turl = https://x.example/libdaisy\n', 'fw/package.json': '{"dependencies":{"libdaisy":"1.0.0"}}' });
      run(dir, 'update-index', '--add', '--cacheinfo', `160000,${'c'.repeat(40)},libdaisy`);
      run(dir, 'commit', '-q', '-m', 'sub');
      const notes: string[] = [];
      assert.deepEqual(gitPinReader(dir, 'fw', notes)([{ name: 'libdaisy' }]), { libdaisy: { version: '1.0.0', from: 'package.json' } });
      assert.match(notes.join('\n'), /outside this entry's folder/);
    }));
});

describe('syncPaths', () => {
  const TODAY = '2026-12-09';
  const releases = [
    release('v1.1.0', '2026-02-01', [asset('fw-1.1.0.bin', HEX('a')), asset('notes.txt', HEX('b'))]),
    release('v1.0.0', '2026-01-01', [asset('fw-1.0.0.bin')]),
    release('v2.0.0-rc', '2026-03-01', [], true),
  ];
  const entry = entryYaml('artifacts:\n  - release_asset: "fw-*.bin"\n  - file: build/fw.bin\n  - parts:\n      - file: build/missing.bin\n');
  const setup = (dir: string, extra: Record<string, string> = {}) => makeRepo(dir, { 'info.yaml': entry, 'build/fw.bin': 'firmware', ...extra });
  const lockFile = (dir: string) => join(dir, 'info-lock.yaml');
  const readLock = async (dir: string) => parse(await readFile(lockFile(dir), 'utf8'), { version: '1.2' });

  test('writes a lock from the forge: releases, hashed assets, files', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      const { client, downloaded } = fakeClient(structuredClone(releases));
      const [result] = await syncPaths([dir], { today: TODAY, forgeClient: () => client });
      assert.equal(result?.status, 'written', result?.message);
      assert.deepEqual([result?.releases, result?.assets, result?.files], [2, 2, 1]);
      assert.deepEqual(downloaded, ['fw-1.0.0.bin']);
      const lock = await readLock(dir);
      assert.equal(lock.repo, 'https://github.com/example-owner/example-repo');
      assert.equal(lock.synced, TODAY);
      assert.deepEqual(lock.releases[0], { version: '1.1.0', tag: 'v1.1.0', date: '2026-02-01', assets: { 'fw-1.1.0.bin': { sha256: HEX('a') } } });
      assert.equal(lock.releases[1].assets['fw-1.0.0.bin'].sha256, sha('bytes of fw-1.0.0.bin'));
      assert.deepEqual(lock.files, { 'build/fw.bin': { sha256: sha('firmware') } });
      assert.ok(specValidator('info-lock')(lock));
      assert.match(await readFile(lockFile(dir), 'utf8'), /version: "1\.1\.0"/);
    }));

  test('unchanged apart from synced leaves the file alone', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      const options = { forgeClient: () => fakeClient(structuredClone(releases)).client };
      await syncPaths([dir], { ...options, today: TODAY });
      const before = await readFile(lockFile(dir), 'utf8');
      const [again] = await syncPaths([dir], { ...options, today: '2027-01-01' });
      assert.equal(again?.status, 'unchanged');
      assert.equal(await readFile(lockFile(dir), 'utf8'), before);
      await writeFile(join(dir, 'build/fw.bin'), 'changed');
      const [changed] = await syncPaths([dir], { ...options, today: '2027-01-01' });
      assert.equal(changed?.status, 'written');
      assert.match(await readFile(lockFile(dir), 'utf8'), /synced: 2027-01-01/);
    }));

  test('--dry-run writes nothing and returns the text', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      const [result] = await syncPaths([dir], { dryRun: true, today: TODAY, forgeClient: () => fakeClient(structuredClone(releases)).client });
      assert.equal(result?.status, 'written');
      assert.equal(result?.dryRun, true);
      assert.ok(result?.text?.includes('releases:'));
      assert.ok(!existsSync(lockFile(dir)));
    }));

  test('--offline uses tags, no assets, and never builds a client', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      run(dir, 'tag', 'v1.0.0');
      run(dir, 'tag', 'v1.2.0');
      const [result] = await syncPaths([dir], {
        offline: true,
        today: TODAY,
        forgeClient: () => {
          throw new Error('no network');
        },
      });
      assert.equal(result?.status, 'written', result?.message);
      assert.match(result?.source ?? '', /offline/);
      const lock = await readLock(dir);
      assert.deepEqual(lock.releases.map((r: { tag: string }) => r.tag), ['v1.2.0', 'v1.0.0']);
      assert.ok(lock.releases.every((r: Record<string, unknown>) => r.assets === undefined && /^\d{4}-\d{2}-\d{2}$/.test(r.date as string)));
      assert.deepEqual(lock.files, { 'build/fw.bin': { sha256: sha('firmware') } });
    }));

  test('a repo with no forge releases falls back to tags', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      run(dir, 'tag', 'v0.9.0');
      const [result] = await syncPaths([dir], { today: TODAY, forgeClient: () => fakeClient([]).client });
      assert.equal(result?.status, 'written', result?.message);
      assert.match(result?.source ?? '', /no forge releases/);
      assert.deepEqual((await readLock(dir)).releases.map((r: { tag: string }) => r.tag), ['v0.9.0']);
    }));

  test('releases only drafts: still the tags', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      run(dir, 'tag', 'v0.9.0');
      const [result] = await syncPaths([dir], { today: TODAY, forgeClient: () => fakeClient([release('v5', '2026-05-05', [], true)]).client });
      assert.deepEqual((await readLock(dir)).releases.map((r: { tag: string }) => r.tag), ['v0.9.0']);
      assert.equal(result?.status, 'written');
    }));

  test('a forge failure fails the entry and writes nothing; exit data says failed', async () =>
    withTemp(async (dir) => {
      await setup(dir);
      const { client } = fakeClient([], { releases: async () => Promise.reject(new Error('HTTP 500')) });
      const [result] = await syncPaths([dir], { today: TODAY, forgeClient: () => client });
      assert.equal(result?.status, 'failed');
      assert.match(result?.message ?? '', /HTTP 500/);
      assert.ok(!existsSync(lockFile(dir)));
    }));

  test('no origin remote fails', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'info.yaml': entry }, '');
      const [result] = await syncPaths([dir], { offline: true, today: TODAY });
      assert.equal(result?.status, 'failed');
      assert.match(result?.message ?? '', /origin/);
    }));

  test('a monorepo: one lock per entry, folder repo URL, releases claimed by release_tags', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, {
        'one/info.yaml': entryYaml('release_tags: "one-*"\nartifacts:\n  - release_asset: "one-*.bin"\n'),
        'two/info.yaml': entryYaml('release_tags: "two-*"\n'),
        'three/info.yaml': entryYaml(),
      });
      const rels = [release('one-1.0', '2026-01-01', [asset('one-1.0.bin', HEX('a'))]), release('two-3.0', '2026-01-02', [asset('two.bin', HEX('b'))])];
      const results = await syncPaths([dir], { today: TODAY, forgeClient: () => fakeClient(rels).client });
      assert.deepEqual(results.map((r) => r.status), ['written', 'written', 'written']);
      const one = parse(await readFile(join(dir, 'one/info-lock.yaml'), 'utf8'), { version: '1.2' });
      const two = parse(await readFile(join(dir, 'two/info-lock.yaml'), 'utf8'), { version: '1.2' });
      const three = parse(await readFile(join(dir, 'three/info-lock.yaml'), 'utf8'), { version: '1.2' });
      assert.equal(one.repo, 'https://github.com/example-owner/example-repo/tree/main/one');
      assert.deepEqual(one.releases.map((r: { tag: string }) => r.tag), ['one-1.0']);
      assert.deepEqual(one.releases[0].assets, { 'one-1.0.bin': { sha256: HEX('a') } });
      assert.deepEqual(two.releases.map((r: { version: string }) => r.version), ['3.0']);
      assert.equal(two.releases[0].assets, undefined);
      assert.equal(three.releases, undefined);
      assert.ok(!existsSync(join(dir, 'info-lock.yaml')));
    }));

  test('a GitLab remote gets /-/tree/ in a monorepo', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'a/info.yaml': entryYaml(), 'b/info.yaml': entryYaml() }, 'https://gitlab.com/group/sub/repo.git');
      await syncPaths([dir], { offline: true, today: TODAY });
      assert.equal((await readLock(join(dir, 'a'))).repo, 'https://gitlab.com/group/sub/repo/-/tree/main/a');
    }));

  test('a fork gets based_on in info.yaml (parent id from its info.yaml, else computed); offline never does', async () =>
    withTemp(async (dir) => {
      await setup(dir, {});
      const parent = { host: 'github.com', path: 'up/stream', id: 4242 };
      const original = await readFile(join(dir, 'info.yaml'), 'utf8');
      const plain = fakeClient([], { forkParent: async () => parent });
      await syncPaths([dir], { offline: true, today: TODAY, forgeClient: () => plain.client });
      assert.equal(await readFile(join(dir, 'info.yaml'), 'utf8'), original);

      const [dry] = await syncPaths([dir], { dryRun: true, today: TODAY, forgeClient: () => plain.client });
      assert.equal(dry?.basedOn, computeId('github.com', 4242, '.'));
      assert.equal(await readFile(join(dir, 'info.yaml'), 'utf8'), original);

      await syncPaths([dir], { today: TODAY, forgeClient: () => plain.client });
      assert.equal(parse(await readFile(join(dir, 'info.yaml'), 'utf8'), { version: '1.2' }).based_on, computeId('github.com', 4242, '.'));

      await writeFile(join(dir, 'info.yaml'), original);
      const withId = fakeClient([], { forkParent: async () => parent, parentEntryId: async () => 'ent_PARENT' });
      await syncPaths([dir], { today: TODAY, forgeClient: () => withId.client });
      assert.equal(parse(await readFile(join(dir, 'info.yaml'), 'utf8'), { version: '1.2' }).based_on, 'ent_PARENT');
    }));

  test('an entry that already has based_on is left alone', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'info.yaml': entryYaml('based_on: ent_MINE\n') });
      const client = fakeClient([], { forkParent: async () => ({ host: 'github.com', path: 'a/b', id: 1 }) }).client;
      const [result] = await syncPaths([dir], { today: TODAY, forgeClient: () => client });
      assert.equal(result?.basedOn, undefined);
    }));

  test('every lock written validates, and a walk leaves non-entries out', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'info.yaml': entryYaml(), 'other/info.yaml': 'name: not ours\n' });
      const results = await syncPaths([dir], { offline: true, today: TODAY });
      assert.deepEqual(results.map((r) => r.status), ['written']);
      assert.deepEqual(lockProblems(await readFile(lockFile(dir), 'utf8')), []);
    }));

  test('a non-entry named outright says it was skipped', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'info.yaml': entryYaml(), 'other/info.yaml': 'name: not ours\n' });
      const [result] = await syncPaths([join(dir, 'other/info.yaml')], { offline: true, today: TODAY });
      assert.equal(result?.status, 'skipped');
      assert.match(result?.message ?? '', /not an entry/);
    }));

  test('an unrelated info.yaml does not make the repo a monorepo: the entry keeps its releases', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'info.yaml': entryYaml(), 'docs/info.yaml': 'title: Docs site\nversion: 3\n' });
      run(dir, 'tag', 'v1.0.0');
      const results = await syncPaths([dir], { offline: true, today: TODAY });
      assert.deepEqual(results.map((r) => r.status), ['written'], results.map((r) => r.message).join('\n'));
      assert.deepEqual((await readLock(dir)).releases.map((r: { tag: string }) => r.tag), ['v1.0.0']);
    }));

  test('credentials in the remote never reach the lock', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, { 'info.yaml': entryYaml() }, 'https://gitlab-ci-token:SECRET-TOKEN@gitlab.com/group/project.git');
      const [result] = await syncPaths([dir], { offline: true, today: TODAY });
      assert.equal(result?.status, 'written', result?.message);
      const text = await readFile(lockFile(dir), 'utf8');
      assert.doesNotMatch(text, /SECRET-TOKEN|gitlab-ci-token/);
      assert.equal(parse(text).repo, 'https://gitlab.com/group/project');
    }));

  test('dependency pins land in the lock', async () =>
    withTemp(async (dir) => {
      await makeRepo(dir, {
        'info.yaml': entryYaml('built_with:\n  dependencies:\n    - libdaisy\n    - name: tonal\n      version: "1.0"\n'),
        '.gitmodules': '[submodule "libDaisy"]\n\tpath = libDaisy\n\turl = https://github.com/electro-smith/libDaisy\n',
      });
      run(dir, 'update-index', '--add', '--cacheinfo', `160000,${'d'.repeat(40)},libDaisy`);
      run(dir, 'commit', '-q', '-m', 'sub');
      run(dir, 'tag', 'v1.0.0');
      await syncPaths([dir], { offline: true, today: TODAY });
      const lock = await readLock(dir);
      assert.deepEqual(lock.dependencies, { libdaisy: { commit: 'ddddddd', from: '.gitmodules' } });
      assert.deepEqual(lock.releases[0].dependencies, { libdaisy: { commit: 'ddddddd', from: '.gitmodules' } });
    }));
});

describe('isOffline', () => {
  test('the flag or IFW_OFFLINE=1', () => {
    const saved = process.env.IFW_OFFLINE;
    try {
      delete process.env.IFW_OFFLINE;
      assert.equal(isOffline(false), false);
      assert.equal(isOffline(true), true);
      process.env.IFW_OFFLINE = '1';
      assert.equal(isOffline(undefined), true);
    } finally {
      if (saved === undefined) delete process.env.IFW_OFFLINE;
      else process.env.IFW_OFFLINE = saved;
    }
  });
});
