import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { matchVersionKey, overlay, resolveEntry, resolveInstall } from '../src/lib/resolve.js';

describe('overlay', () => {
  test('a top-level key replaces the inherited value whole, lists and maps included', () => {
    const out = overlay({ hosts: ['a', 'b'], links: { manual: 'x', chat: 'y' } }, { hosts: ['c'], links: { manual: 'z' } });
    assert.deepEqual(out, { hosts: ['c'], links: { manual: 'z' } });
  });
  test('null removes the key', () => assert.deepEqual(overlay({ license: 'MIT', name: 'n' }, { license: null }), { name: 'n' }));
  test('install and built_with overlay one level deeper', () => {
    const out = overlay(
      { install: { mechanism: ['uf2'], writes: ['app-region'] }, built_with: { languages: ['c'], build: 'make' } },
      { install: { writes: ['user-data'] }, built_with: { build: null } },
    );
    assert.deepEqual(out, { install: { mechanism: ['uf2'], writes: ['user-data'] }, built_with: { languages: ['c'] } });
  });
  test('a null inside install removes just that key', () =>
    assert.deepEqual(overlay({ install: { mechanism: ['uf2'], writes: ['x'] } }, { install: { writes: null } }), { install: { mechanism: ['uf2'] } }));
  test('install over nothing is a copy of the layer, minus nulls', () =>
    assert.deepEqual(overlay({}, { install: { mechanism: ['uf2'], writes: null } }), { install: { mechanism: ['uf2'] } }));
  test('does not change its inputs', () => {
    const base = { install: { a: 1 } };
    overlay(base, { install: { b: 2 } });
    assert.deepEqual(base, { install: { a: 1 } });
  });
});

describe('matchVersionKey', () => {
  const versions = { '1.2': {}, '<1.0': {}, '>=1.0 <2.0': {}, '>=2.0': {} };
  test('an exact key wins over a range, and 1.2 matches 1.2.0', () => {
    assert.deepEqual(matchVersionKey(versions, '1.2.0'), { key: '1.2', exact: true });
  });
  test('otherwise the first range that matches', () => {
    assert.deepEqual(matchVersionKey(versions, '1.5'), { key: '>=1.0 <2.0', exact: false });
    assert.deepEqual(matchVersionKey(versions, '0.9'), { key: '<1.0', exact: false });
  });
  test('nothing matches a version no key covers or that does not parse', () => {
    assert.equal(matchVersionKey({ '<1.0': {} }, '3.0'), undefined);
    assert.equal(matchVersionKey({ '>=0': {} }, 'nightly'), undefined);
    assert.equal(matchVersionKey(undefined, '1.0'), undefined);
  });
  test('an exact key for a version that does not parse matches by text', () =>
    assert.deepEqual(matchVersionKey({ nightly: {} }, 'nightly'), { key: 'nightly', exact: true }));
});

describe('resolveEntry', () => {
  test('a versions key cannot set what is set once for the entry, such as listing or name', () => {
    const file = { name: 'N', listing: 'none', versions: { '1.0': { name: 'Other', listing: null, summary: 'S.' } } };
    const { entry, versionKey } = resolveEntry(file, [], { version: '1.0' });
    assert.equal(versionKey, '1.0');
    assert.deepEqual(entry, { name: 'N', listing: 'none', summary: 'S.' });
  });
  test('defaults apply root first, then each deeper one, then the file', () => {
    const { entry } = resolveEntry({ name: 'n', license: 'GPL-3.0-only' }, [{ license: 'MIT', kind: 'firmware' }, { kind: 'tool', hosts: ['a'] }]);
    assert.deepEqual(entry, { license: 'GPL-3.0-only', kind: 'tool', hosts: ['a'], name: 'n' });
  });
  test('a null in the file removes a default', () => {
    assert.equal(resolveEntry({ license: null }, [{ license: 'MIT' }]).entry.license, undefined);
  });
  test('versions is never part of the resolved entry', () => assert.ok(!('versions' in resolveEntry({ versions: { '1.0': {} } }, []).entry)));
  test('the version is the consumer\'s, else recommended_version, else the default release', () => {
    const file = { recommended_version: '1.1', versions: {} };
    assert.equal(resolveEntry(file, [], { version: '2.0', defaultRelease: '3.0' }).version, '2.0');
    assert.equal(resolveEntry(file, [], { defaultRelease: '3.0' }).version, '1.1');
    assert.equal(resolveEntry({}, [], { defaultRelease: '3.0' }).version, '3.0');
    assert.equal(resolveEntry({}, []).version, undefined);
  });
  test('the matching versions key overlays the entry and is reported', () => {
    const file = { summary: 'new', deprecated: false, versions: { '<2.0': { deprecated: true, superseded_by: '2.0' } } };
    const r = resolveEntry(file, [], { version: '1.5' });
    assert.equal(r.versionKey, '<2.0');
    assert.equal(r.entry.deprecated, true);
    assert.equal(r.entry.summary, 'new');
  });
  test('a version key that matches nothing changes nothing', () => {
    const r = resolveEntry({ deprecated: false, versions: { '<1.0': { deprecated: true } } }, [], { version: '2.0' });
    assert.equal(r.versionKey, undefined);
    assert.equal(r.entry.deprecated, false);
  });
  test('a versions layer cannot carry its own versions', () => {
    const r = resolveEntry({ versions: { '1.0': { versions: { x: 1 }, deprecated: true } } }, [], { version: '1.0' });
    assert.ok(!('versions' in r.entry));
    assert.equal(r.entry.deprecated, true);
  });
  test('a versions layer overlays install per key', () => {
    const r = resolveEntry({ install: { mechanism: ['uf2'], writes: ['a'] }, versions: { '1.0': { install: { writes: ['b'] } } } }, [], { version: '1.0' });
    assert.deepEqual(r.entry.install, { mechanism: ['uf2'], writes: ['b'] });
  });
  test('skipVersions leaves step 3 out', () => {
    const r = resolveEntry({ versions: { '1.0': { deprecated: true } } }, [], { version: '1.0', skipVersions: true });
    assert.equal(r.entry.deprecated, undefined);
  });
});

describe('resolveInstall: entry < artifact < part, per key', () => {
  const entry = { install: { mechanism: ['uf2'], writes: ['app-region'], preserves: ['user-data'] } };
  test('the entry alone', () => assert.deepEqual(resolveInstall(entry, {}), entry.install));
  test('an artifact overrides keys of the entry', () =>
    assert.deepEqual(resolveInstall(entry, { install: { mechanism: ['usb-dfu'] } }), { mechanism: ['usb-dfu'], writes: ['app-region'], preserves: ['user-data'] }));
  test('a part overrides the artifact', () =>
    assert.deepEqual(resolveInstall(entry, { install: { writes: ['a'] } }, { install: { writes: ['b'], preserves: null } }), { mechanism: ['uf2'], writes: ['b'] }));
  test('no install anywhere is empty', () => assert.deepEqual(resolveInstall({}, {}), {}));
});
