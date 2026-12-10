import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';
import { stringify } from 'yaml';
import { checkPaths } from '../src/lib/validate.js';
import { spdxProblem } from '../src/lib/checks.js';
import { GITHUB_REMOTE, IFW_URL, LOCK_URL, git, inRepo, makeRepo, messages, minimal, minimalText, withTempDir, writeTree } from './helpers.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';

/** Check a directory and return the result for the file named `name` (path suffix). */
async function run(dir: string, name = 'info.yaml', options = {}) {
  const results = await checkPaths([dir], options);
  const found = results.find((r) => r.file === name || r.file.endsWith(`/${name}`));
  assert.ok(found, `no result for ${name}; got ${results.map((r) => r.file).join(', ')}`);
  return found;
}
const has = (r: { diagnostics: { severity: string; message: string }[] }, severity: string, pattern: RegExp) =>
  r.diagnostics.some((d) => d.severity === severity && pattern.test(d.message));

describe('spdxProblem', () => {
  test('accepts SPDX, proprietary, unspecified', () => {
    for (const v of ['MIT', 'GPL-3.0-or-later', 'MIT OR Apache-2.0', 'proprietary', 'unspecified']) assert.equal(spdxProblem(v), undefined, v);
  });
  test('rejects the rest', () => {
    for (const v of ['GPL v3', 'Public Domain', '']) assert.match(spdxProblem(v) ?? '', /not a valid SPDX expression/, v);
  });
});

describe('id by location', () => {
  const noId = minimalText();
  test('a directory that is not a repo: a warning, like a repo with no remote', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': noId });
      const r = await run(dir);
      assert.ok(has(r, 'warning', /no `id`, and no forge remote to compute one from/));
    }));
  test('a repo with no remote: a warning', () =>
    inRepo({ 'info.yaml': noId }, {}, async (dir) => {
      const r = await run(dir);
      assert.ok(has(r, 'warning', /no `id`, and no forge remote to compute one from/));
    }));
  test('a GitHub remote: an info, because consumers can compute one', () =>
    inRepo({ 'info.yaml': noId }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir);
      assert.ok(has(r, 'info', /consumers will compute one from this repo/));
      assert.ok(!r.diagnostics.some((d) => /no `id`/.test(d.message) && d.severity !== 'info'));
    }));
  test('a host ifw cannot tell without asking: a warning that names --online', () =>
    inRepo({ 'info.yaml': noId }, { remote: 'https://git.example.org/o/r.git' }, async (dir) => {
      const r = await run(dir);
      assert.ok(has(r, 'warning', /git\.example\.org is not a forge `ifw` knows without asking/));
    }));
  test('a remote that is not a forge repository URL: an error', () =>
    inRepo({ 'info.yaml': noId }, { remote: 'https://example.com/just-one-segment' }, async (dir) => {
      const r = await run(dir);
      assert.ok(has(r, 'error', /`id` is required: https:\/\/example\.com\/just-one-segment is not on a recognised forge/));
      assert.equal(r.valid, false);
    }));
  test('a pinned id silences all of them', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID }) }, { remote: 'https://example.com/x' }, async (dir) => {
      const r = await run(dir);
      assert.ok(!r.diagnostics.some((d) => /no `id`/.test(d.message)), messages(r));
    }));
  test('local: false skips the repository, whatever the remote', () =>
    inRepo({ 'info.yaml': noId }, { remote: 'https://example.com/x' }, async (dir) => {
      const r = await run(dir, 'info.yaml', { local: false });
      assert.ok(has(r, 'info', /no `id`: `ifw fix` pins one/));
      assert.equal(r.valid, true);
    }));
});

describe('paths in the repo', () => {
  const entry = (extra: Record<string, unknown>) => minimalText({ id: ID, ...extra });
  test('an artifact file that is missing is an error naming the path', () =>
    inRepo({ 'info.yaml': entry({ artifacts: [{ file: 'build/a.bin', format: 'bin' }] }) }, {}, async (dir) => {
      const r = await run(dir);
      assert.ok(r.diagnostics.some((d) => d.severity === 'error' && d.path === 'artifacts[0].file' && /no file at `build\/a\.bin`/.test(d.message)), messages(r));
    }));
  test('one that exists passes', () =>
    inRepo({ 'info.yaml': entry({ artifacts: [{ file: 'build/a.bin', format: 'bin' }] }), 'build/a.bin': 'x' }, {}, async (dir) => {
      assert.ok(!(await run(dir)).diagnostics.some((d) => /no file at/.test(d.message)));
    }));
  test('paths are relative to the entry, not the working directory or the repo root', () =>
    inRepo({ 'sub/info.yaml': entry({ artifacts: [{ file: 'a.bin', format: 'bin' }] }), 'a.bin': 'x' }, {}, async (dir) => {
      const r = await run(dir, 'sub/info.yaml');
      assert.ok(has(r, 'error', /no file at `a\.bin`/));
    }));
  test('a part file, a media file and a build environment are checked too', () =>
    inRepo(
      {
        'info.yaml': entry({
          artifacts: [{ parts: [{ file: 'p.bin', format: 'bin' }] }],
          media: [{ type: 'image', file: 'img.png', alt: 'x' }],
          built_with: { environment: ['Dockerfile'] },
        }),
      },
      {},
      async (dir) => {
        const r = await run(dir);
        assert.ok(has(r, 'error', /no file at `p\.bin`/), messages(r));
        assert.ok(has(r, 'error', /no file at `img\.png`/));
        assert.ok(has(r, 'error', /no file or directory at `Dockerfile`/));
      },
    ));
  test('files named in a versions override are checked', () =>
    inRepo({ 'info.yaml': entry({ versions: { '1.0': { artifacts: [{ file: 'old.bin', format: 'bin' }] } } }) }, {}, async (dir) => {
      const r = await run(dir);
      assert.ok(r.diagnostics.some((d) => d.path === 'versions."1.0".artifacts[0].file' && d.severity === 'error'), messages(r));
    }));
  test('a path inherited from .ifw.yaml defaults is checked against each entry', () =>
    inRepo(
      {
        '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { media: [{ type: 'image', file: 'shared.png', alt: 'x' }] } }),
        'info.yaml': entry({}),
      },
      {},
      async (dir) => {
        const r = await run(dir);
        assert.ok(has(r, 'error', /the media `shared\.png` inherited from .*\.ifw\.yaml is missing here/), messages(r));
      },
    ));
  test('nothing is checked on disk when local is false', () =>
    inRepo({ 'info.yaml': entry({ artifacts: [{ file: 'nope.bin', format: 'bin' }] }) }, {}, async (dir) => {
      assert.ok(!has(await run(dir, 'info.yaml', { local: false }), 'error', /no file at/));
    }));
});

describe('release assets', () => {
  test('on a remote that is not a forge repository, release_asset warns', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID, artifacts: [{ release_asset: '*.bin', format: 'bin' }] }) }, { remote: 'https://example.com/x' }, async (dir) => {
      assert.ok(has(await run(dir), 'warning', /off a recognised forge/));
    }));
  test('on GitHub it does not', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID, artifacts: [{ release_asset: '*.bin', format: 'bin' }] }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      assert.ok(!has(await run(dir), 'warning', /off a recognised forge/));
    }));
});

describe('known releases: tags and the lock', () => {
  const entry = (extra: Record<string, unknown> = {}) => minimalText({ id: ID, ...extra });
  test('recommended_version that is no tag warns; one that is, does not', () =>
    inRepo({ 'info.yaml': entry({ recommended_version: '2.0' }) }, { tag: ['v1.0', 'v1.1'] }, async (dir) => {
      const r = await run(dir);
      assert.ok(has(r, 'warning', /`2\.0` is not a known release \(the releases among the repo's tags\)/), messages(r));
      assert.equal(r.releasesFrom, 'tags');
    }));
  test('recommended_version v-less matches a v tag', () =>
    inRepo({ 'info.yaml': entry({ recommended_version: '1.1' }) }, { tag: ['v1.0', 'v1.1'] }, async (dir) => {
      assert.ok(!has(await run(dir), 'warning', /not a known release/));
    }));
  test('the newest tag is the version resolved for', () =>
    inRepo({ 'info.yaml': entry({ versions: { '>=1.1': { summary: 'Newer.' } } }) }, { tag: ['v1.0', 'v1.1'] }, async (dir) => {
      const r = await run(dir);
      assert.equal(r.version, '1.1');
      assert.equal(r.versionKey, '>=1.1');
      assert.equal(r.resolved?.summary, 'Newer.');
    }));
  test('--at (version option) overrides it', () =>
    inRepo({ 'info.yaml': entry({ versions: { '<1.1': { summary: 'Older.' } } }) }, { tag: ['v1.0', 'v1.1'] }, async (dir) => {
      const r = await run(dir, 'info.yaml', { version: '1.0' });
      assert.equal(r.version, '1.0');
      assert.equal(r.resolved?.summary, 'Older.');
    }));
  test('a versions key that matches no known version warns', () =>
    inRepo({ 'info.yaml': entry({ versions: { '9.0': { deprecated: true }, '>=5.0': { deprecated: true } } }) }, { tag: ['v1.0'] }, async (dir) => {
      const r = await run(dir);
      assert.ok(has(r, 'warning', /`9\.0` matches no known version/));
      assert.ok(has(r, 'warning', /`>=5\.0` matches no known version/));
    }));
  test('a tag that does not parse as a version is named when ranges are used', () =>
    inRepo({ 'info.yaml': entry({ versions: { '<2.0': { deprecated: true } } }) }, { tag: ['v1.0', 'nightly'] }, async (dir) => {
      assert.ok(has(await run(dir), 'warning', /`nightly` doesn't parse as a version, so no range matches it/));
    }));
  test('with several entries and no release_tags an entry gets no releases from tags', () =>
    inRepo({ 'a/info.yaml': entry({ recommended_version: '1.0' }), 'b/info.yaml': entry({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C' }) }, { tag: ['v1.0'] }, async (dir) => {
      const r = await run(dir, 'a/info.yaml');
      assert.deepEqual(r.releasesFrom, 'tags');
      assert.ok(!has(r, 'warning', /not a known release/), 'no known releases, so nothing to compare');
      assert.ok(has(r, 'warning', /this repo has releases and more than one entry, but this entry has no `release_tags`/));
    }));
  test('release_tags picks an entry\'s own tags', () =>
    inRepo(
      {
        'a/info.yaml': entry({ release_tags: 'a-v*', recommended_version: '1.0' }),
        'b/info.yaml': entry({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C', release_tags: 'b-v*' }),
      },
      { tag: ['a-v1.0', 'b-v2.0'] },
      async (dir) => {
        const r = await run(dir, 'a/info.yaml');
        assert.equal(r.version, '1.0');
        assert.ok(!has(r, 'warning', /not a known release/));
        assert.equal((await run(dir, 'b/info.yaml')).version, '2.0');
      },
    ));
  test('two entries claiming one tag is an error on each', () =>
    inRepo(
      {
        'a/info.yaml': entry({ release_tags: 'v*' }),
        'b/info.yaml': entry({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C', release_tags: 'v*' }),
      },
      { tag: ['v1.0'] },
      async (dir) => {
        for (const name of ['a/info.yaml', 'b/info.yaml']) {
          const r = await run(dir, name);
          assert.ok(r.diagnostics.some((d) => d.severity === 'error' && d.path === 'release_tags' && /claims the tag `v1\.0`/.test(d.message)), `${name}: ${messages(r)}`);
        }
      },
    ));
  test('releases come from the lock when there is one, not from tags', () =>
    inRepo(
      {
        'info.yaml': entry({ recommended_version: '3.0' }),
        'info-lock.yaml': stringify({ schema: LOCK_URL, repo: 'https://github.com/example-owner/example-repo', releases: [{ version: '3.0', tag: 'v3.0', date: '2024-01-01' }] }),
      },
      { remote: GITHUB_REMOTE, tag: ['v1.0'] },
      async (dir) => {
        const r = await run(dir);
        assert.equal(r.releasesFrom, 'lock');
        assert.ok(!has(r, 'warning', /not a known release/));
      },
    ));
  test('a repo with no git has no known releases', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': entry({ recommended_version: '9.9' }) });
      const r = await run(dir);
      assert.equal(r.releasesFrom, undefined);
      assert.ok(!has(r, 'warning', /not a known release/));
    }));
  test('source that is this repo is redundant', () =>
    inRepo({ 'info.yaml': entry({ source: 'https://github.com/example-owner/example-repo.git' }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      assert.ok(has(await run(dir), 'info', /`source` is only for code that lives somewhere else/));
    }));
  test('source elsewhere is fine', () =>
    inRepo({ 'info.yaml': entry({ source: 'https://github.com/someone/else' }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      assert.ok(!has(await run(dir), 'info', /`source` is only/));
    }));
});

describe('the lock', () => {
  const lockText = (extra: Record<string, unknown> = {}) =>
    stringify({ schema: LOCK_URL, repo: 'https://github.com/example-owner/example-repo', releases: [], ...extra });
  const entry = (extra: Record<string, unknown> = {}) => minimalText({ id: ID, ...extra });
  test('a lock beside an entry is checked with it', () =>
    inRepo({ 'info.yaml': entry(), 'info-lock.yaml': lockText() }, { remote: GITHUB_REMOTE }, async (dir) => {
      const results = await checkPaths([dir]);
      assert.deepEqual(results.map((r) => r.kind).sort(), ['entry', 'lock']);
    }));
  test('a lock copied from another repo is an error', () =>
    inRepo({ 'info.yaml': entry(), 'info-lock.yaml': lockText({ repo: 'https://github.com/someone/else' }) }, { remote: GITHUB_REMOTE }, async (dir) => {
      const r = await run(dir, 'info-lock.yaml');
      assert.ok(has(r, 'error', /is https:\/\/github\.com\/someone\/else, but this lock sits in https:\/\/github\.com\/example-owner\/example-repo/), messages(r));
    }));
  test('a repo file the lock does not list, or lists with another hash, means it is behind', () =>
    inRepo(
      { 'info.yaml': entry({ artifacts: [{ file: 'a.bin', format: 'bin' }, { file: 'b.bin', format: 'bin' }] }), 'a.bin': 'A', 'b.bin': 'B', 'info-lock.yaml': lockText({ files: { 'b.bin': { sha256: sha('old') } } }) },
      { remote: GITHUB_REMOTE },
      async (dir) => {
        const r = await run(dir, 'info-lock.yaml');
        assert.ok(has(r, 'warning', /doesn't list `a\.bin`, so it is behind/), messages(r));
        assert.ok(has(r, 'warning', /different hash for `b\.bin`/));
      },
    ));
  test('a matching hash is not behind', () =>
    inRepo(
      { 'info.yaml': entry({ artifacts: [{ file: 'a.bin', format: 'bin' }] }), 'a.bin': 'A', 'info-lock.yaml': lockText({ files: { 'a.bin': { sha256: sha('A') } } }) },
      { remote: GITHUB_REMOTE },
      async (dir) => {
        assert.ok(!has(await run(dir, 'info-lock.yaml'), 'warning', /behind/));
      },
    ));
  test('a tag the lock does not list means it is behind', () =>
    inRepo({ 'info.yaml': entry(), 'info-lock.yaml': lockText({ releases: [{ version: '1.0', tag: 'v1.0' }] }) }, { remote: GITHUB_REMOTE, tag: ['v1.0', 'v1.1', 'v1.2', 'v1.3', 'v1.4'] }, async (dir) => {
      const r = await run(dir, 'info-lock.yaml');
      assert.ok(has(r, 'warning', /doesn't list `v1\.1`, `v1\.2`, `v1\.3` and 1 more, so it is behind/), messages(r));
    }));
  test('a release_asset pattern that matches several assets is an error', () =>
    inRepo(
      {
        'info.yaml': entry({ artifacts: [{ release_asset: 'fw-*.bin', format: 'bin' }] }),
        'info-lock.yaml': lockText({
          releases: [{ version: '1.0', tag: 'v1.0', assets: { 'fw-a.bin': { sha256: sha('a') }, 'fw-b.bin': { sha256: sha('b') }, 'notes.txt': { sha256: sha('n') } } }],
        }),
      },
      { remote: GITHUB_REMOTE, tag: ['v1.0'] },
      async (dir) => {
        const r = await run(dir, 'info-lock.yaml');
        assert.ok(has(r, 'error', /the pattern `fw-\*\.bin` matches 2 assets in v1\.0 \(fw-a\.bin, fw-b\.bin\)/), messages(r));
      },
    ));
  test('a pattern for another version range does not apply', () =>
    inRepo(
      {
        'info.yaml': entry({ versions: { '>=2.0': { artifacts: [{ release_asset: 'fw-*.bin', format: 'bin' }] } } }),
        'info-lock.yaml': lockText({ releases: [{ version: '1.0', tag: 'v1.0', assets: { 'fw-a.bin': { sha256: sha('a') }, 'fw-b.bin': { sha256: sha('b') } } }] }),
      },
      { remote: GITHUB_REMOTE, tag: ['v1.0'] },
      async (dir) => {
        assert.ok(!has(await run(dir, 'info-lock.yaml'), 'error', /matches 2 assets/));
      },
    ));
});

describe('.ifw.yaml', () => {
  test('entries only belongs at the repo root', () =>
    inRepo(
      {
        '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { license: 'MIT' } }),
        'sub/.ifw.yaml': stringify({ schema: IFW_URL, entries: ['x'] }),
        'sub/info.yaml': minimalText({ id: ID, license: 'MIT' }),
      },
      {},
      async (dir) => {
        const r = await run(dir, 'sub/.ifw.yaml');
        assert.ok(has(r, 'error', /`entries` only belongs in the `\.ifw\.yaml` at the repo root/), messages(r));
      },
    ));
  test('both .ifw.yaml and .ifw.yml in one directory is an error', () =>
    inRepo(
      { '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { license: 'MIT' } }), '.ifw.yml': stringify({ schema: IFW_URL, defaults: {} }), 'info.yaml': minimalText({ id: ID }) },
      {},
      async (dir) => {
        const results = await checkPaths([dir]);
        assert.ok(results.some((r) => r.kind === 'defaults' && has(r, 'error', /both `\.ifw\.yaml` and `\.ifw\.yml`/)), results.map(messages).join('\n'));
      },
    ));
  test('defaults fill in required fields, and the error message says where to look', () =>
    inRepo(
      { '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { license: 'MIT', authors: [{ name: 'J' }] } }), 'info.yaml': stringify({ schema: IFW_URL.replace('ifw', 'info'), name: 'n', kind: 'tool', summary: 's', runtime: ['browser'], tool_role: ['editor'], id: ID }) },
      {},
      async (dir) => {
        const r = await run(dir);
        assert.ok(has(r, 'error', /a tool needs `hosts`/));
        assert.ok(!has(r, 'error', /missing required field `(license|authors)`/), 'inherited');
        assert.equal(r.resolved?.license, 'MIT');
      },
    ));
  test('a missing required field mentions the defaults when there are some', () =>
    inRepo(
      { '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { license: 'MIT' } }), 'info.yaml': stringify({ schema: IFW_URL.replace('ifw', 'info'), name: 'n', id: ID }) },
      {},
      async (dir) => {
        assert.ok(has(await run(dir), 'error', /missing required field `kind`, here or in a `\.ifw\.yaml` above it/));
      },
    ));
  test('a default every entry overrides does nothing', () =>
    inRepo(
      {
        '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { license: 'MIT', kind: 'firmware' } }),
        'a/info.yaml': minimalText({ id: ID, license: 'GPL-3.0-only' }),
        'b/info.yaml': minimalText({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C', license: 'MIT' }),
      },
      {},
      async (dir) => {
        const r = await run(dir, '.ifw.yaml');
        assert.ok(has(r, 'warning', /every entry below sets `license` itself/), messages(r));
      },
    ));
  test('a default that one entry uses is fine', () =>
    inRepo(
      {
        '.ifw.yaml': stringify({ schema: IFW_URL, defaults: { license: 'MIT' } }),
        'a/info.yaml': minimalText({ id: ID, license: 'GPL-3.0-only' }),
        'b/info.yaml': minimalText({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C', license: undefined }),
      },
      {},
      async (dir) => {
        assert.ok(!has(await run(dir, '.ifw.yaml'), 'warning', /never used/));
      },
    ));
});

describe('entries discovery', () => {
  const defaults = (extra: Record<string, unknown>) => stringify({ schema: IFW_URL, ...extra });
  test('both info.yaml and info.yml in one directory is an error, and neither is used', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID }), 'info.yml': minimalText({ id: ID }) }, {}, async (dir) => {
      const results = await checkPaths([dir]);
      assert.ok(results.some((r) => has(r, 'error', /both `info\.yaml` and `info\.yml`/)), results.map(messages).join('\n'));
    }));
  test('a walk finds nested entries and skips dot-directories, node_modules and submodules', () =>
    inRepo(
      {
        'info.yaml': minimalText({ id: ID }),
        'cards/x/info.yaml': minimalText({ id: ID }),
        '.hidden/info.yaml': minimalText({ id: ID }),
        'node_modules/dep/info.yaml': minimalText({ id: ID }),
        'vendor/sub/info.yaml': minimalText({ id: ID }),
        '.gitmodules': '[submodule "sub"]\n\tpath = vendor/sub\n\turl = https://example.com/a/b\n',
      },
      {},
      async (dir) => {
        const files = (await checkPaths([dir])).filter((r) => r.kind === 'entry').map((r) => r.file);
        assert.equal(files.length, 2);
        assert.ok(files.every((f) => !/hidden|node_modules|vendor/.test(f)), files.join(','));
      },
    ));
  test('an info.yaml with no schema is skipped in a walk, with a fixable info', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID }), 'docs/info.yaml': 'title: just a doc\n' }, {}, async (dir) => {
      const r = (await checkPaths([dir])).find((x) => x.file.endsWith('docs/info.yaml'));
      assert.equal(r?.skipped, true);
      assert.ok(r!.diagnostics[0]!.fixable);
      assert.equal(r!.valid, true);
    }));
  test('an unrelated info.yaml does not count as a second entry for release_tags', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID }), 'docs/info.yaml': 'title: Docs site\n' }, { tag: 'v1.0' }, async (dir) => {
      const results = await checkPaths([dir]);
      assert.ok(results.every((r) => !has(r, 'warning', /more than one entry/)), results.map(messages).join('\n'));
    }));
  test('an info.yaml whose schema is someone else\'s is left out of a walk', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID }), 'other/info.yaml': 'schema: https://elsewhere.example/x.json\nname: z\n' }, {}, async (dir) => {
      assert.ok(!(await checkPaths([dir])).some((r) => r.file.includes('other/')));
    }));
  test('named outright, a file with no schema is checked (and its missing schema is an error)', () =>
    inRepo({ 'docs/info.yaml': 'name: a doc\n' }, {}, async (dir) => {
      const [r] = await checkPaths([`${dir}/docs/info.yaml`]);
      assert.equal(r!.skipped, undefined);
      assert.ok(has(r!, 'error', /missing required field `schema`/));
    }));
  test('root .ifw.yaml `entries` globs choose which entries exist', () =>
    inRepo(
      {
        '.ifw.yaml': defaults({ entries: ['cards/*'] }),
        'cards/a/info.yaml': minimalText({ id: ID }),
        'cards/b/info.yaml': minimalText({ id: ID }),
        'other/info.yaml': minimalText({ id: ID }),
      },
      {},
      async (dir) => {
        const files = (await checkPaths([dir])).filter((r) => r.kind === 'entry').map((r) => r.file);
        assert.deepEqual(files.map((f) => f.replace(dir + '/', '')).sort(), ['cards/a/info.yaml', 'cards/b/info.yaml']);
      },
    ));
  test('`**` in entries matches any depth', () =>
    inRepo({ '.ifw.yaml': defaults({ entries: ['**/deep'] }), 'a/b/deep/info.yaml': minimalText({ id: ID }), 'a/other/info.yaml': minimalText({ id: ID }) }, {}, async (dir) => {
      const files = (await checkPaths([dir])).filter((r) => r.kind === 'entry').map((r) => r.file);
      assert.equal(files.length, 1);
      assert.match(files[0]!, /a\/b\/deep\/info\.yaml$/);
    }));
  test('an `entries` pattern that matches nothing warns on the .ifw.yaml', () =>
    inRepo({ '.ifw.yaml': defaults({ entries: ['cards/*', 'nothing/*'] }), 'cards/a/info.yaml': minimalText({ id: ID }) }, {}, async (dir) => {
      const r = await run(dir, '.ifw.yaml');
      assert.ok(r.diagnostics.some((d) => d.severity === 'warning' && d.path === 'entries[1]' && /`nothing\/\*` matches no directory with an `info\.yaml`/.test(d.message)), messages(r));
      assert.ok(!r.diagnostics.some((d) => /`cards\/\*`/.test(d.message)));
    }));
  test('a nested .ifw.yaml chain applies root first', () =>
    inRepo(
      {
        '.ifw.yaml': defaults({ defaults: { license: 'MIT', homepage: 'https://root.example' } }),
        'cards/.ifw.yaml': defaults({ defaults: { license: 'GPL-3.0-only' } }),
        'cards/a/info.yaml': stringify({ schema: IFW_URL.replace('ifw', 'info'), id: ID, name: 'A', kind: 'firmware', summary: 's', authors: [{ name: 'J' }], hosts: ['korg-nts-1'], firmware_type: 'app' }),
      },
      {},
      async (dir) => {
        const r = await run(dir, 'cards/a/info.yaml');
        assert.equal(r.resolved?.license, 'GPL-3.0-only');
        assert.equal(r.resolved?.homepage, 'https://root.example');
      },
    ));
  test('a null in the entry removes a default, so a required field can go missing', () =>
    inRepo(
      { '.ifw.yaml': defaults({ defaults: { license: 'MIT' } }), 'info.yaml': minimalText({ id: ID, license: null }) },
      {},
      async (dir) => {
        assert.ok(has(await run(dir), 'error', /missing required field `license`/));
      },
    ));
  test('checking one entry file does not report its siblings', () =>
    inRepo({ 'a/info.yaml': minimalText({ id: ID }), 'b/info.yaml': minimalText({ id: ID }) }, {}, async (dir) => {
      const results = await checkPaths([`${dir}/a/info.yaml`]);
      assert.deepEqual(results.map((r) => r.kind), ['entry']);
    }));
  test('the same file named twice is reported once', () =>
    inRepo({ 'info.yaml': minimalText({ id: ID }) }, {}, async (dir) => {
      assert.equal((await checkPaths([dir, `${dir}/info.yaml`])).filter((r) => r.kind === 'entry').length, 1);
    }));
});

describe('git state does not leak between temp repos', () => {
  test('a repo made by makeRepo has signing off and a commit', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { files: { 'a.txt': 'x' }, tag: 'v1.0' });
      assert.equal(git(dir, ['config', 'commit.gpgsign']), 'false');
      assert.equal(git(dir, ['config', 'tag.gpgsign']), 'false');
      assert.equal(git(dir, ['tag', '--list']), 'v1.0');
    }));
});
