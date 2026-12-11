import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  compareVersions,
  globMatch,
  globToRegExp,
  isRangeKey,
  parseRange,
  parseVersion,
  rangesOverlap,
  sameVersion,
  satisfies,
  sortNewestFirst,
  sortReleasesNewestFirst,
  versionFromTag,
} from '../src/lib/versions.js';

const range = (text: string) => {
  const parsed = parseRange(text);
  assert.ok(parsed, `${text} should parse`);
  return parsed;
};

describe('parseVersion', () => {
  test('numbers, a leading v, a prerelease and build metadata', () => {
    assert.deepEqual(parseVersion('1.2.3'), { numbers: [1, 2, 3], prerelease: [] });
    assert.deepEqual(parseVersion('v2.0'), { numbers: [2, 0], prerelease: [] });
    assert.deepEqual(parseVersion('1.0.0-rc.1+build.5'), { numbers: [1, 0, 0], prerelease: ['rc', '1'] });
  });
  test('text that is not a version does not parse', () => {
    for (const text of ['', 'latest', '1.x', '1..2', 'HSv1.99', '1.2.3.']) assert.equal(parseVersion(text), undefined, text);
  });
});

describe('compareVersions', () => {
  test('missing numbers count as 0', () => assert.equal(compareVersions('1.2', '1.2.0'), 0));
  test('numeric, not textual', () => assert.equal(compareVersions('1.10', '1.9'), 1));
  test('a prerelease is older than its release', () => assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1));
  test('prerelease identifiers compare numerically then textually', () => {
    assert.equal(compareVersions('1.0.0-rc.2', '1.0.0-rc.10'), -1);
    assert.equal(compareVersions('1.0.0-alpha', '1.0.0-beta'), -1);
  });
  test('undefined when either does not parse', () => assert.equal(compareVersions('1.0', 'nightly'), undefined));
  test('sameVersion: equal text, or equal when both parse', () => {
    assert.ok(sameVersion('1.2', '1.2.0'));
    assert.ok(sameVersion('v1.2', '1.2'));
    assert.ok(sameVersion('nightly', 'nightly'));
    assert.ok(!sameVersion('nightly', 'weekly'));
  });
});

describe('ranges', () => {
  test('parseRange: comparators separated by spaces', () => {
    assert.equal(range('>=1.0 <2.0').length, 2);
    assert.equal(range('<1.2')[0]!.op, '<');
    assert.equal(range('1.2')[0]!.op, '=');
  });
  test('parseRange: undefined for what is not a range of parsing versions', () => {
    for (const text of ['>=x', '>=1.0 ???', '', '>=']) assert.equal(parseRange(text), undefined, text);
  });
  test('isRangeKey: an operator or more than one part', () => {
    assert.ok(isRangeKey('>=1.5'));
    assert.ok(isRangeKey('1.0 2.0'));
    assert.ok(!isRangeKey('1.2'));
    assert.ok(!isRangeKey('nightly'));
  });
  test('satisfies every comparator', () => {
    assert.ok(satisfies('1.5', range('>=1.0 <2.0')));
    assert.ok(!satisfies('2.0', range('>=1.0 <2.0')));
    assert.ok(satisfies('2.0.0', range('<=2.0')));
    assert.ok(!satisfies('1.0', range('>1.0')));
    assert.ok(satisfies('1.2.0', range('=1.2')));
  });
  test('no range matches a version that does not parse', () => assert.ok(!satisfies('nightly', range('>=0'))));
  test('rangesOverlap', () => {
    assert.ok(rangesOverlap(range('>=1.0 <2.0'), range('>=1.5')));
    assert.ok(!rangesOverlap(range('<1.5'), range('>=1.5')));
    assert.ok(rangesOverlap(range('<=1.5'), range('>=1.5')));
    assert.ok(!rangesOverlap(range('<1.5'), range('>1.5')));
    assert.ok(rangesOverlap(range('<3'), range('>1')), 'two open-ended ranges meet');
  });
});

describe('ordering', () => {
  test('sortNewestFirst puts versions that do not parse last, in given order', () => {
    assert.deepEqual(sortNewestFirst(['1.0', 'zzz', '2.0', 'aaa', '1.10']), ['2.0', '1.10', '1.0', 'zzz', 'aaa']);
  });
  test('sortReleasesNewestFirst orders by date, then by version', () => {
    const sorted = sortReleasesNewestFirst([
      { version: '1.0', date: '2018-01-01' },
      { version: 'HSv1.99Repeating', date: '2022-05-05' },
      { version: '1.1', date: '2020-01-01' },
      { version: '1.2', date: '2020-01-01' },
    ]);
    assert.deepEqual(sorted.map((r) => r.version), ['HSv1.99Repeating', '1.2', '1.1', '1.0']);
  });
  test('sortReleasesNewestFirst keeps given order for equal dates when versions do not parse', () => {
    const sorted = sortReleasesNewestFirst([{ version: 'b', date: '2020-01-01' }, { version: 'a', date: '2020-01-01' }]);
    assert.deepEqual(sorted.map((r) => r.version), ['b', 'a']);
  });
});

describe('minimal globs', () => {
  test('* is any run of characters except /', () => {
    assert.ok(globMatch('example-*.bin', 'example-1.3.0.bin'));
    assert.ok(!globMatch('example-*.bin', 'example-1.3.0.bin.sig'));
    assert.ok(!globMatch('*.bin', 'dir/a.bin'));
  });
  test('? is one character', () => {
    assert.ok(globMatch('fw-?.bin', 'fw-1.bin'));
    assert.ok(!globMatch('fw-?.bin', 'fw-10.bin'));
  });
  test('regex characters are literal', () => {
    assert.ok(globMatch('a+b(1).bin', 'a+b(1).bin'));
    assert.ok(!globMatch('a.bin', 'axbin'));
  });
  test('** matches whole path segments in `entries`', () => {
    const re = globToRegExp('cards/**/looper', { segments: true });
    assert.ok(re.test('cards/looper'));
    assert.ok(re.test('cards/a/b/looper'));
    assert.ok(!re.test('cards/xlooper'));
    assert.ok(globToRegExp('**', { segments: true }).test('any/depth/at/all'));
  });
  test('* does not cross / in `entries`', () => {
    const re = globToRegExp('cards/*', { segments: true });
    assert.ok(re.test('cards/looper'));
    assert.ok(!re.test('cards/a/looper'));
  });
});

describe('versionFromTag', () => {
  test('with no release_tags, the tag minus one leading v', () => {
    assert.equal(versionFromTag('v1.2.0'), '1.2.0');
    assert.equal(versionFromTag('V1.2'), '1.2');
    assert.equal(versionFromTag('1.2'), '1.2');
    assert.equal(versionFromTag('vv1'), 'v1');
    assert.equal(versionFromTag('v'), 'v');
  });
  test('with release_tags, what the * matches', () => {
    assert.equal(versionFromTag('looper-v1.2', 'looper-v*'), '1.2');
    assert.equal(versionFromTag('app-1.0-fw', 'app-*-fw'), '1.0');
  });
  test('another entry\'s tag is not ours', () => {
    assert.equal(versionFromTag('reverb-v1.0', 'looper-v*'), undefined);
    assert.equal(versionFromTag('looper-v', 'looper-v*'), undefined, 'the * must match something');
    assert.equal(versionFromTag('looper-v1/2', 'looper-v*'), undefined, 'the * does not cross /');
  });
  test('a pattern with no * claims nothing', () => assert.equal(versionFromTag('v1.0', 'v1.0'), undefined));
});
