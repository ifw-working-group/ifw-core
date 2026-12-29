/**
 * The library entry point (`instrument-firmware/core`): what it reaches, and
 * the functions that are new with it. Resolution, versions and ids have their
 * own tests; the conformance fixtures cover `ingest` end to end.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  claimReleases,
  comparePointers,
  computeId,
  defaultRelease,
  FORBIDDEN_DEFAULTS,
  FORBIDDEN_OVERRIDES,
  ingest,
  matchReleaseAsset,
  parseInfo,
  prune,
  resolveFiles,
  unitOf,
} from '../src/core.js';
import { CORE_URL, IFW_URL, minimal } from './helpers.js';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

describe('the core entry point', () => {
  /** Every module `core.ts` loads at runtime (type-only imports are erased), and the packages they import. */
  function graph(): { modules: string[]; packages: string[] } {
    const modules = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string) => {
      if (modules.has(file)) return;
      modules.add(file);
      const text = readFileSync(file, 'utf8');
      for (const [, spec] of text.matchAll(/^(?:import|export)(?!\s+type\b)[^;]*?from '([^']+)'/gms)) {
        if (spec!.startsWith('.')) visit(normalize(join(dirname(file), spec!.replace(/\.js$/, '.ts'))));
        else packages.add(spec!);
      }
    };
    visit(join(SRC, 'core.ts'));
    return { modules: [...modules].map((file) => file.slice(SRC.length)).sort(), packages: [...packages].sort() };
  }

  test('loads no CLI, git, forge or repo-scanning code', () => {
    const { modules, packages } = graph();
    for (const banned of ['cli.ts', 'commands/', 'publishers/', 'lib/git.ts', 'lib/forge.ts', 'lib/repo.ts', 'lib/document.ts', 'lib/identity.ts', 'lib/validate.ts', 'lib/checks.ts', 'lib/plugins.ts']) {
      assert.ok(!modules.some((module) => module.startsWith(banned)), `${banned} is reachable: ${modules.join(', ')}`);
    }
    for (const banned of ['citty', '@clack/prompts', 'node:child_process', 'node:fs/promises']) {
      assert.ok(!packages.includes(banned), `${banned} is imported`);
    }
  });
});

describe('fields a layer may not set', () => {
  /** The keys a schema definition refuses outright (`"not": {}`). */
  const refused = (path: string, def: string) => {
    const schema = JSON.parse(readFileSync(new URL(`../../../schemas/${path}`, import.meta.url), 'utf8'));
    const properties = schema.$defs[def].properties as Record<string, { not?: unknown }>;
    return Object.keys(properties).filter((key) => properties[key]!.not !== undefined).sort();
  };
  test('match the schemas: versions keys, and .ifw.yaml defaults', () => {
    assert.deepEqual([...FORBIDDEN_OVERRIDES].sort(), refused('info/v1.json', 'versionOverride'));
    assert.deepEqual([...FORBIDDEN_DEFAULTS].sort(), refused('ifw/v1.json', 'defaults'));
  });
});

describe('claimReleases', () => {
  const releases = [
    { tag: 'v1.0', date: '2024-01-01', assets: [{ name: 'a.bin' }] },
    { tag: 'v1.1', date: '2024-02-01', draft: true },
    { tag: 'cards-v2.0', date: '2024-03-01' },
    { tag: 'v0.9', date: '2023-01-01', prerelease: true },
  ];
  test('newest first, drafts left out, a leading v removed, asset objects as names', () =>
    assert.deepEqual(claimReleases(releases), [
      { version: 'cards-v2.0', tag: 'cards-v2.0', date: '2024-03-01' },
      { version: '1.0', tag: 'v1.0', date: '2024-01-01', assets: ['a.bin'] },
      { version: '0.9', tag: 'v0.9', date: '2023-01-01', prerelease: true },
    ]));
  test('release_tags picks the tags and its `*` is the version', () =>
    assert.deepEqual(claimReleases(releases, { releaseTags: 'cards-v*', entries: 3 }).map((r) => r.version), ['2.0']));
  test('with several entries and no release_tags, none', () => assert.deepEqual(claimReleases(releases, { entries: 2 }), []));
  test('the first release of a version wins', () =>
    assert.deepEqual(claimReleases([{ tag: 'v1.0' }, { tag: '1.0' }]).map((r) => r.tag), ['v1.0']));
  test('the default version is the newest release that is not a pre-release', () => {
    assert.equal(defaultRelease(claimReleases(releases, { releaseTags: 'v*' })), '1.0');
    assert.equal(defaultRelease(claimReleases([{ tag: 'v2.0.0-beta.1' }, { tag: 'v1.0.0' }])), '1.0.0');
    assert.equal(defaultRelease([]), undefined);
  });
});

describe('matchReleaseAsset', () => {
  const release = { assets: ['fw-1.0.bin', 'fw-1.0-mk2.bin', 'fw-1.0.uf2'] };
  test('exactly one', () => assert.deepEqual(matchReleaseAsset('fw-*.uf2', release), { ok: true, asset: 'fw-1.0.uf2' }));
  test('several', () => assert.deepEqual(matchReleaseAsset('fw-*.bin', release), { ok: false, reason: 'several', matches: ['fw-1.0.bin', 'fw-1.0-mk2.bin'] }));
  test('none, and a release with no assets', () => {
    assert.deepEqual(matchReleaseAsset('x-*', release), { ok: false, reason: 'none', matches: [] });
    assert.deepEqual(matchReleaseAsset('x-*', {}), { ok: false, reason: 'none', matches: [] });
  });
});

describe('prune', () => {
  test('units: an item of the four lists, a key of install or built_with, otherwise the top-level field', () => {
    assert.equal(unitOf('/artifacts/2/parts/0/format'), '/artifacts/2');
    assert.equal(unitOf('/hosts/1/device'), '/hosts/1');
    assert.equal(unitOf('/install/writes/0'), '/install/writes');
    assert.equal(unitOf('/features/3'), '/features');
    assert.equal(unitOf('/links/manual'), '/links');
    assert.equal(unitOf(''), '');
  });
  test('pointers sort with indices as numbers', () =>
    assert.deepEqual(['/hosts/10', '/hosts/2', '/artifacts/1', ''].sort(comparePointers), ['', '/artifacts/1', '/hosts/2', '/hosts/10']));
  test('never changes its input', () => {
    const entry = { ...minimal(), hosts: ['korg-nts-1', 'not-a-real-device'] };
    const before = structuredClone(entry);
    prune(entry);
    assert.deepEqual(entry, before);
  });
  test('pointers stay in the terms of the entry given, across passes', () => {
    const entry = {
      ...minimal(),
      hosts: ['not-a-real-device', 'korg-nts-1', 'korg-nts-1', 'also-not-real'],
    };
    const result = prune(entry);
    assert.deepEqual(result.dropped.map((d) => d.pointer), ['/hosts/0', '/hosts/2', '/hosts/3']);
    assert.deepEqual(result.entry?.hosts, ['korg-nts-1']);
  });
  test('listing: none is optedOut, never an entry or a rejection, whatever else the entry says', () => {
    const id = 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C';
    const nothingElse = { rejected: [], dropped: [], warnings: [] };
    assert.deepEqual(prune({ schema: CORE_URL, listing: 'none' }), { optedOut: {}, ...nothingElse });
    assert.deepEqual(prune({ ...minimal(), id, license: 'not a licence', listing: 'none' }), { optedOut: { id }, ...nothingElse });
    assert.deepEqual(prune({ schema: CORE_URL, id: 'mine', listing: 'none' }), { optedOut: {}, ...nothingElse });
  });
  test('a schema on a former host is the current one', () =>
    assert.equal(prune({ ...minimal(), schema: 'https://instrument-firmware.example/info/v1.json' }).entry?.schema, CORE_URL));
  test('a release_asset, in an artifact or a part, has nothing to match for a hand-written release', () => {
    const artifacts = [{ release_asset: 'a-*' }, { parts: [{ role: 'app', release_asset: 'b-*' }] }, { file: 'c.bin' }];
    const result = prune({ ...minimal(), artifacts }, { release: { version: '1.0', authored: true } });
    assert.deepEqual(result.dropped.map((d) => d.at), ['/artifacts/0/release_asset', '/artifacts/1/parts/0/release_asset']);
    assert.deepEqual(result.entry?.artifacts, [{ file: 'c.bin' }]);
  });
  test('hardware: false leaves references alone', () => {
    const result = prune({ ...minimal(), hosts: ['not-a-real-device'] }, { hardware: false });
    assert.deepEqual(result.dropped, []);
    assert.deepEqual(result.entry?.hosts, ['not-a-real-device']);
  });
  test('a valid entry comes back equal', () => {
    const result = prune(minimal());
    assert.deepEqual(result, { entry: minimal(), rejected: [], dropped: [], warnings: [] });
  });
});

describe('resolveFiles and ingest', () => {
  const entry = parseInfo('info.yaml', `schema: ${CORE_URL}\nname: N\nkind: firmware\nsummary: S.\nhosts: [korg-nts-1]\n`);
  const defaults = parseInfo('.ifw.yaml', `schema: ${IFW_URL}\ndefaults:\n  license: MIT\n  authors: [{ name: A }]\n  id: ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C\n`);
  test('defaults apply, and one a .ifw.yaml may not set is dropped and reported', () => {
    const result = resolveFiles({ entry, defaults: [defaults] });
    assert.equal(result.entry?.license, 'MIT');
    assert.equal(result.entry?.id, undefined);
    assert.deepEqual(result.dropped, [{ file: '.ifw.yaml', pointer: '/defaults/id', reason: "`id` can't be a default; each entry sets its own" }]);
  });
  test('without the defaults, the same file is rejected', () => {
    const result = ingest({ entry });
    assert.equal(result.entry, undefined);
    assert.deepEqual(result.rejected.map((r) => r.reason).sort(), ['missing required field `authors`', 'missing required field `license`']);
  });
  test('the release resolved for is the one release_asset is matched against', () => {
    const file = parseInfo(
      'info.yaml',
      `schema: ${CORE_URL}\nname: N\nkind: firmware\nsummary: S.\nauthors: [{ name: A }]\nlicense: MIT\nhosts: [korg-nts-1]\nartifacts:\n  - release_asset: "fw-*.bin"\n`,
    );
    const releases = [
      { tag: 'v2.0', date: '2025-01-01', assets: ['fw-2.0.bin'] },
      { tag: 'v1.0', date: '2024-01-01', assets: ['fw-1.0.bin', 'fw-1.0-b.bin'] },
    ];
    assert.equal(ingest({ entry: file, releases }).dropped.length, 0);
    assert.deepEqual(ingest({ entry: file, releases, version: '1.0' }).dropped.map((d) => d.pointer), ['/artifacts/0']);
  });
  test('an opted-out entry carries nothing else about the project', () => {
    const file = parseInfo('info.yaml', `schema: ${CORE_URL}\nlisting: none\nreleases: [{ version: "1.0" }]\n`);
    assert.deepEqual(ingest({ entry: file, releases: [{ tag: 'v2.0' }] }), { optedOut: {}, rejected: [], dropped: [], releases: [], warnings: [] });
  });
  test('computeId is exported for files with no id', () => assert.match(computeId('github.com', 123, '.'), /^ent_[0-9A-HJKMNP-TV-Z]{26}$/));
});
