/**
 * Hand-written versions (`releases`, spec §4.3) and pre-releases (§2.6): how
 * they combine with the forge's releases or the repo's tags, which version an
 * entry resolves for by default, and what `ifw check` reports about them.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { stringify } from 'yaml';
import { fixText } from '../src/lib/fix.js';
import { forgejoRelease, githubRelease, gitlabRelease, type ForgeRelease } from '../src/lib/forge.js';
import { authoredReleases, combineReleases, defaultRelease, isPrerelease, type Release } from '../src/lib/releases.js';
import { knownReleases, loadEntry, loadRepo } from '../src/lib/repo.js';
import { checkPaths } from '../src/lib/validate.js';
import { GITHUB_REMOTE, IFW_URL, inRepo, messages, minimalText, withTempDir, writeTree } from './helpers.js';

const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';
const entry = (extra: Record<string, unknown> = {}) => minimalText({ id: ID, ...extra });
const rel = (tag: string, date: string, assets: string[] = [], prerelease = false): ForgeRelease => ({ tag, date, prerelease, assets: assets.map((name) => ({ name })) });
const online = (releases: ForgeRelease[]) => ({ online: true, forgeClient: () => ({ releases: async () => releases }) });
const authored = (version: string, date?: string): Release => ({ version, ...(date ? { date } : {}), authored: true });
const forge = (version: string, date: string, extra: Partial<Release> = {}): Release => ({ version, tag: `v${version}`, date, ...extra });
const versions = (releases: Release[] | undefined) => releases?.map((release) => release.version);

async function run(dir: string, name = 'info.yaml', options = {}) {
  const results = await checkPaths([dir], options);
  const found = results.find((r) => r.file === name || r.file.endsWith(`/${name}`));
  assert.ok(found, `no result for ${name}; got ${results.map((r) => r.file).join(', ')}`);
  return found;
}
const find = (r: { diagnostics: { severity: string; message: string; path: string }[] }, severity: string, pattern: RegExp) =>
  r.diagnostics.filter((d) => d.severity === severity && pattern.test(d.message));

describe('authoredReleases', () => {
  test('reads version and date in the order written, skipping duplicates and items with no version', () => {
    const data = { releases: [{ version: '1.2', date: '2025-03-01' }, { version: '1.1' }, { version: '1.2.0' }, { date: '2024-01-01' }, 'x'] };
    assert.deepEqual(authoredReleases(data), [authored('1.2', '2025-03-01'), authored('1.1')]);
  });
  test('an unquoted number still counts', () => assert.deepEqual(versions(authoredReleases({ releases: [{ version: 2 }] })), ['2']));
  test('an item whose date is not a real YYYY-MM-DD date is left out, as consumers drop it', () => {
    const data = { releases: [{ version: '1.2', date: 'March 2024' }, { version: '1.1', date: '2024-02-30' }, { version: '1.0', date: '2024-02-29' }] };
    assert.deepEqual(authoredReleases(data), [authored('1.0', '2024-02-29')]);
  });
  test('none without a list', () => assert.deepEqual(authoredReleases({}), []));
});

describe('combineReleases', () => {
  test('with no derived releases, the hand-written list is the release list', () => {
    const list = [authored('1.1'), authored('1.0')];
    assert.deepEqual(combineReleases([], list), { releases: list, pending: [] });
  });
  test('the forge wins for a version it has, with its date and assets', () => {
    const fromForge = forge('2.0', '2024-05-01', { assets: ['fw.bin'] });
    const { releases, pending } = combineReleases([fromForge], [authored('2.0.0', '2020-01-01')]);
    assert.deepEqual(releases, [fromForge]);
    assert.deepEqual(pending, []);
  });
  test('an older hand-written version is history, after the forge releases; a newer one is pending', () => {
    const { releases, pending } = combineReleases([forge('2.0', '2024-05-01'), forge('1.5', '2024-01-01')], [authored('3.0'), authored('2.0'), authored('1.2'), authored('1.0')]);
    assert.deepEqual(versions(releases), ['2.0', '1.5', '1.2', '1.0']);
    assert.equal(releases[2]!.authored, true);
    assert.deepEqual(versions(pending), ['3.0']);
  });
  test('versions that do not parse compare by date; with no date to compare they are pending', () => {
    const { releases, pending } = combineReleases([forge('build 20', '2024-05-01')], [authored('build 30', '2024-09-01'), authored('build 10', '2023-01-01'), authored('build 5')]);
    assert.deepEqual(versions(releases), ['build 20', 'build 10']);
    assert.deepEqual(versions(pending), ['build 30', 'build 5']);
  });
});

describe('pre-releases', () => {
  test('flagged on the forge, or a SemVer -prerelease part', () => {
    assert.equal(isPrerelease(forge('2.0', '2024-01-01', { prerelease: true })), true);
    assert.equal(isPrerelease(authored('2.0.0-beta.1')), true);
    assert.equal(isPrerelease(authored('v2.0-rc1')), true);
    assert.equal(isPrerelease(authored('2.0.0+build.5')), false);
    assert.equal(isPrerelease(authored('2.0 build 3')), false);
  });
  test('the default release is the newest that is not a pre-release, else the newest', () => {
    assert.equal(defaultRelease([forge('3.0', '2024-03-01', { prerelease: true }), authored('2.1.0-beta'), forge('2.0', '2024-01-01')]), '2.0');
    assert.equal(defaultRelease([authored('2.0-rc.2'), authored('2.0-rc.1')]), '2.0-rc.2');
    assert.equal(defaultRelease([]), undefined);
  });
  test('GitHub and Forgejo report the flag; GitLab has none', () => {
    const raw = { tag_name: 'v2.0', published_at: '2024-01-01T00:00:00Z', prerelease: true, assets: [] };
    assert.equal(githubRelease(raw)?.prerelease, true);
    assert.equal(forgejoRelease(raw)?.prerelease, true);
    assert.equal(githubRelease({ ...raw, prerelease: false })?.prerelease, false);
    assert.equal(gitlabRelease({ ...raw, released_at: raw.published_at })?.prerelease, undefined);
  });
  test('an entry resolves for the newest forge release that is not flagged as a pre-release', () =>
    inRepo({ 'info.yaml': entry() }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir, 'info.yaml', online([rel('v3.0', '2024-03-01', [], true), rel('v2.0', '2024-02-01')]));
      assert.equal(r.version, '2.0');
    }));
  test('and for the newest tag without a -prerelease part', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v1.0', 'v2.0-beta.1'] }, async (dir) => {
      assert.equal((await run(dir)).version, '1.0');
    }));
});

describe('knownReleases with hand-written versions', () => {
  test('a repo with no tags: the hand-written list, and the entry resolves for its newest', () =>
    inRepo({ 'info.yaml': entry({ releases: [{ version: '1.2-beta' }, { version: '1.1', date: '2025-01-01' }, { version: '1.0' }] }) }, {}, async (dir) => {
      const repo = await loadRepo(dir);
      const loaded = await loadEntry(repo, repo.entries[0]!, `${dir}/info.yaml`);
      assert.equal(loaded.known?.from, 'authored');
      assert.deepEqual(versions(loaded.known?.releases), ['1.2-beta', '1.1', '1.0']);
      assert.equal(loaded.resolution.version, '1.1');
    }));
  test('outside git and off any forge, the hand-written list still counts', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry({ releases: [{ version: '1.0' }] }) });
      const known = knownReleases(await loadRepo(dir), { releases: [{ version: '1.0' }] });
      assert.deepEqual(known, { releases: [authored('1.0')], from: 'authored' });
    }));
  test('a monorepo card with no release_tags gets the hand-written list', () =>
    inRepo({ 'a/info.yaml': entry(), 'b/info.yaml': entry() }, { tag: ['v1.0'] }, async (dir) => {
      const known = knownReleases(await loadRepo(dir), { releases: [{ version: '0.3' }] });
      assert.equal(known?.from, 'authored');
      assert.deepEqual(versions(known?.releases), ['0.3']);
    }));
  test('the warning about a monorepo entry with no release_tags says it keeps its hand-written versions', () =>
    inRepo({ 'a/info.yaml': entry({ releases: [{ version: '0.3' }] }), 'b/info.yaml': entry({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C' }) }, { tag: ['v1.0'] }, async (dir) => {
      const a = await run(dir, 'a/info.yaml');
      assert.equal(find(a, 'warning', /has no `release_tags`, so it gets none of them, only the versions in its `releases`/).length, 1, messages(a));
      const b = await run(dir, 'b/info.yaml');
      assert.equal(find(b, 'warning', /has no `release_tags`, so it gets no releases/).length, 1, messages(b));
    }));
  test('with tags, older hand-written versions follow them and newer ones are pending', () =>
    inRepo({ 'info.yaml': entry() }, { tag: ['v2.0'] }, async (dir) => {
      const known = knownReleases(await loadRepo(dir), { releases: [{ version: '2.1' }, { version: '2.0' }, { version: '1.0' }] });
      assert.equal(known?.from, 'tags');
      assert.deepEqual(versions(known?.releases), ['2.0', '1.0']);
      assert.equal(known?.releases[0]!.tag, 'v2.0');
      assert.deepEqual(versions(known?.pending), ['2.1']);
    }));
  test('the forge wins over a hand-written version it has', () =>
    inRepo({ 'info.yaml': entry() }, {}, async (dir) => {
      const known = knownReleases(await loadRepo(dir), { releases: [{ version: '2.0', date: '2020-01-01' }] }, [rel('v2.0', '2024-05-01', ['fw.bin'])]);
      assert.equal(known?.from, 'forge');
      assert.deepEqual(known?.releases, [{ version: '2.0', tag: 'v2.0', date: '2024-05-01', assets: ['fw.bin'] }]);
      assert.equal(known?.pending, undefined);
    }));
});

describe('ifw check: hand-written versions', () => {
  test('a pending version is a warning at its item, and the entry resolves for the forge', () =>
    inRepo({ 'info.yaml': entry({ releases: [{ version: '1.3' }, { version: '1.2' }] }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir, 'info.yaml', online([rel('v1.2', '2024-02-01')]));
      const found = find(r, 'warning', /not released yet/);
      assert.equal(found.length, 1, messages(r));
      assert.equal(found[0]!.path, 'releases[0]');
      assert.match(found[0]!.message, /`1\.3` is not released yet: the forge's releases don't have it/);
      assert.equal(r.version, '1.2');
    }));
  test('versions keys and recommended_version match the combined list', () =>
    inRepo(
      { 'info.yaml': entry({ recommended_version: '1.0', releases: [{ version: '3.0' }, { version: '1.0' }], versions: { '1.0': { deprecated: true }, '3.0': { deprecated: false }, '9.0': { deprecated: true } } }) },
      { remote: GITHUB_REMOTE },
      async (dir) => {
        const r = await run(dir, 'info.yaml', online([rel('v2.0', '2024-02-01')]));
        assert.deepEqual(
          find(r, 'warning', /matches no known version/).map((d) => d.message),
          ['`9.0` matches no known version (the releases among the forge\'s releases and the older versions in `releases`)'],
          messages(r),
        );
        assert.equal(find(r, 'warning', /not a known release/).length, 0, messages(r));
      },
    ));
  test('a recommended_version that is pending says so', () =>
    inRepo({ 'info.yaml': entry({ recommended_version: '3.0', releases: [{ version: '3.0' }] }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir, 'info.yaml', online([rel('v2.0', '2024-02-01')]));
      assert.equal(find(r, 'warning', /`3\.0` is not released yet: it is in `releases`, but not among the forge's releases/).length, 1, messages(r));
    }));
  test('with only hand-written versions, a recommended_version not among them names `releases`', () =>
    inRepo({ 'info.yaml': entry({ recommended_version: '2.0', releases: [{ version: '1.0' }] }) }, {}, async (dir) => {
      const r = await run(dir);
      assert.equal(r.releasesFrom, 'authored');
      assert.equal(find(r, 'warning', /`2\.0` is not a known release \(the releases in `releases`\)/).length, 1, messages(r));
    }));
  test('dates or versions that go backwards are warnings', () =>
    inRepo(
      {
        'info.yaml': entry({
          releases: [
            { version: '1.1', date: '2024-02-01' },
            { version: '1.2', date: '2024-03-01' },
            { version: 'build 7' },
            { version: '1.0', date: '2023-01-01' },
          ],
        }),
      },
      {},
      async (dir) => {
        const r = await run(dir);
        assert.deepEqual(
          find(r, 'warning', /lists the newest first/).map((d) => [d.path, d.message]).sort(),
          [
            ['releases[1].date', '`2024-03-01` is newer than `2024-02-01` above it; `releases` lists the newest first'],
            ['releases[1].version', '`1.2` is newer than `1.1` above it; `releases` lists the newest first'],
          ],
          messages(r),
        );
      },
    ));
  test('a newest-first list has no ordering warnings', () =>
    inRepo({ 'info.yaml': entry({ releases: [{ version: '1.2', date: '2024-03-01' }, { version: '1.1' }, { version: '1.0', date: '2023-01-01' }] }) }, {}, async (dir) => {
      assert.equal(find(await run(dir), 'warning', /newest first/).length, 0);
    }));
});

describe('ifw check: release_asset on a hand-written version', () => {
  const fw = [{ release_asset: 'fw-*.bin', format: 'bin' }];
  test('is an error when the hand-written list is the release list', () =>
    inRepo({ 'info.yaml': entry({ artifacts: fw, releases: [{ version: '1.1' }, { version: '1.0' }] }) }, {}, async (dir) => {
      const r = await run(dir);
      const found = find(r, 'error', /has no release to match/);
      assert.equal(found.length, 1, messages(r));
      assert.equal(found[0]!.path, 'artifacts[0].release_asset');
      assert.match(found[0]!.message, /^`release_asset` has no release to match: `1\.1`, `1\.0` are hand-written in `releases`, not on the forge, so consumers drop this artifact for them\. Use `file`, or `url` with `sha256`$/);
    }));
  test('is an error for the history versions a forge release list leaves to the top-level artifacts', () =>
    inRepo({ 'info.yaml': entry({ artifacts: fw, releases: [{ version: '1.0' }] }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir, 'info.yaml', online([rel('v2.0', '2024-02-01', ['fw-a.bin'])]));
      const found = find(r, 'error', /has no release to match/);
      assert.equal(found.length, 1, messages(r));
      assert.match(found[0]!.message, /`1\.0` is hand-written .* for it\. Use `file`, or `url` with `sha256`, in a `versions` key for the hand-written versions/);
    }));
  test('is fine once a versions key gives the history versions their own artifacts', () =>
    inRepo(
      { 'info.yaml': entry({ artifacts: fw, releases: [{ version: '1.0' }], versions: { '<2.0': { artifacts: [{ url: 'https://example.com/fw-1.0.bin', sha256: 'a'.repeat(64), format: 'bin' }] } } }) },
      { remote: GITHUB_REMOTE },
      async (dir) => {
        const r = await run(dir, 'info.yaml', online([rel('v2.0', '2024-02-01', ['fw-a.bin'])]));
        assert.equal(find(r, 'error', /has no release to match/).length, 0, messages(r));
      },
    ));
  test('and in a versions key for a hand-written version, it is an error there', () =>
    inRepo({ 'info.yaml': entry({ releases: [{ version: '1.0' }], versions: { '1.0': { artifacts: fw } } }) }, {}, async (dir) => {
      const found = find(await run(dir), 'error', /has no release to match/);
      assert.deepEqual(found.map((d) => d.path), ['versions."1.0".artifacts[0].release_asset']);
    }));
  test('a pending version is not one: the forge will have it', () =>
    inRepo({ 'info.yaml': entry({ artifacts: fw, releases: [{ version: '3.0' }] }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir, 'info.yaml', online([rel('v2.0', '2024-02-01', ['fw-a.bin'])]));
      assert.equal(find(r, 'error', /has no release to match/).length, 0, messages(r));
    }));
  test('inherited from .ifw.yaml, the error names the file', () =>
    inRepo(
      { '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { artifacts: fw } }), 'cards/a/info.yaml': entry({ releases: [{ version: '1.0' }] }) },
      {},
      async (dir) => {
        const r = await run(dir, 'cards/a/info.yaml');
        assert.equal(find(r, 'error', /the `release_asset` `fw-\*\.bin` inherited from .*\.ifw\.yaml has no release to match: `1\.0` is hand-written/).length, 1, messages(r));
      },
    ));
});

describe('the schema and ifw fix', () => {
  test('releases can be set neither per version nor in defaults', () =>
    inRepo(
      { '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { releases: [{ version: '1.0' }] } }), 'a/info.yaml': entry({ versions: { '1.0': { releases: [] } } }) },
      {},
      async (dir) => {
        const results = await checkPaths([dir]);
        const all = results.flatMap((r) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message));
        assert.ok(all.some((m) => /can't vary by version: set `releases` once for the entry/.test(m)), all.join('\n'));
        assert.ok(all.some((m) => /belongs to one entry: set `releases` in its `info.yaml`/.test(m)), all.join('\n'));
      },
    ));
  test('fix quotes an unquoted releases version', () =>
    withTempDir(async (dir) => {
      const r = await fixText('info.yaml', `${entry()}releases:\n  - version: 1.10\n`, { dir, offline: true });
      assert.ok(r.changes.includes('quoted a `releases` version ("1.10")'), r.changes.join('\n'));
      assert.match(r.text, /version: "1\.10"/);
    }));
});
