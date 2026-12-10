import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  MAX_ALIAS_COUNT,
  findDefaultsFile,
  findInfoFile,
  kindFromName,
  loadInfo,
  mergeKeys,
  numericKeys,
  parseInfo,
  pointerOf,
  pointerSegments,
} from '../src/lib/document.js';
import { writeTree, withTempDir } from './helpers.js';

describe('kindFromName', () => {
  test('entries, defaults and locks by file name', () => {
    assert.equal(kindFromName('info.yaml'), 'entry');
    assert.equal(kindFromName('x/info.yml'), 'entry');
    assert.equal(kindFromName('.ifw.yaml'), 'defaults');
    assert.equal(kindFromName('a/.ifw.yml'), 'defaults');
    assert.equal(kindFromName('shared.ifw.yaml'), 'defaults');
    assert.equal(kindFromName('info-lock.yaml'), 'lock');
    assert.equal(kindFromName('x.lock.yaml'), 'lock');
  });
});

describe('parseInfo: YAML 1.2', () => {
  test('a mapping parses to data with no problems', () => {
    const doc = parseInfo('info.yaml', 'name: A\nhosts: [x]\n');
    assert.deepEqual(doc.data, { name: 'A', hosts: ['x'] });
    assert.deepEqual(doc.problems, []);
    assert.equal(doc.kind, 'entry');
  });
  test('yes, no and on are strings, not booleans', () => {
    assert.deepEqual(parseInfo('info.yaml', 'a: yes\nb: no\nc: on\n').data, { a: 'yes', b: 'no', c: 'on' });
  });
  test('a date stays a string', () => assert.deepEqual(parseInfo('info.yaml', 'd: 2024-01-02\n').data, { d: '2024-01-02' }));
  test('a duplicate key is a syntax problem with a position', () => {
    const doc = parseInfo('info.yaml', 'a: 1\na: 2\n');
    assert.equal(doc.data, undefined);
    assert.equal(doc.problems.length, 1);
    assert.equal(doc.problems[0]!.line, 2);
  });
  test('broken YAML is a problem and has no data', () => {
    const doc = parseInfo('info.yaml', 'a: [1, 2\n');
    assert.equal(doc.data, undefined);
    assert.ok(doc.problems.length > 0);
    assert.equal(doc.ast, undefined);
  });
  test('the kind can be given instead of read from the name', () => assert.equal(parseInfo('x.yaml', 'a: 1', 'lock').kind, 'lock'));
  test('<< is an ordinary key, not a merge', () => {
    const doc = parseInfo('info.yaml', 'base: &b {a: 1}\nother:\n  <<: *b\n  c: 2\n');
    assert.deepEqual(doc.data, { base: { a: 1 }, other: { '<<': { a: 1 }, c: 2 } });
  });
  test('aliases work up to a cap', () => {
    const ok = `a: &a [1]\n${Array.from({ length: 10 }, (_, i) => `k${i}: *a`).join('\n')}\n`;
    assert.equal(parseInfo('info.yaml', ok).problems.length, 0);
    const many = `a: &a [1]\n${Array.from({ length: MAX_ALIAS_COUNT + 20 }, (_, i) => `k${i}: *a`).join('\n')}\n`;
    const doc = parseInfo('info.yaml', many);
    assert.equal(doc.data, undefined);
    assert.match(doc.problems[0]!.message, /aliases expand to more than 100 nodes/);
  });
  test('a billion-laughs file is stopped by the cap', () => {
    const text = ['a: &a ["x","x","x","x","x","x","x","x","x"]']
      .concat(['b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]', 'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]', 'd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]', 'e: [*d,*d,*d,*d,*d,*d,*d,*d,*d]'])
      .join('\n');
    assert.ok(parseInfo('info.yaml', text).problems.length > 0);
  });
});

describe('locate', () => {
  const doc = parseInfo('info.yaml', 'name: A\nauthors:\n  - name: J\n    url: u\nlinks:\n  manual: m\n');
  test('a top-level key', () => assert.deepEqual(doc.locate('/name'), { line: 1, col: 1 }));
  test('an item of a list, and a key inside it', () => {
    assert.deepEqual(doc.locate('/authors/0/url'), { line: 4, col: 5 });
    assert.equal(doc.locate('/authors/0')?.line, 3);
  });
  test('with a key, the position of that key in the mapping', () => assert.deepEqual(doc.locate('/links', 'manual'), { line: 6, col: 3 }));
  test('a pointer that is not there falls back to the nearest parent', () => assert.equal(doc.locate('/links/nothing/deeper')?.line, 5));
  test('the document itself is line 1', () => assert.equal(doc.locate('')?.line, 1));
});

describe('pointers', () => {
  test('pointerSegments unescapes', () => assert.deepEqual(pointerSegments('/a~1b/c~0d/0'), ['a/b', 'c~d', '0']));
  test('pointerOf escapes', () => assert.equal(pointerOf(['a/b', 'c~d', 0]), '/a~1b/c~0d/0'));
  test('the empty pointer is no segments', () => assert.deepEqual(pointerSegments(''), []));
});

describe('mergeKeys and numericKeys', () => {
  test('mergeKeys lists the mappings that hold a << key', () => {
    const doc = parseInfo('info.yaml', 'a:\n  <<: {x: 1}\nlist:\n  - <<: {y: 2}\n');
    assert.deepEqual(mergeKeys(doc), ['/a', '/list/0']);
  });
  test('numericKeys lists unquoted numeric keys as written', () => {
    const doc = parseInfo('info.yaml', 'versions:\n  1.50: {}\n  "1.2": {}\n  2: {}\n  ">=1.0": {}\n');
    assert.deepEqual(numericKeys(doc, '/versions'), ['1.50', '2']);
  });
  test('numericKeys of something that is not a mapping is empty', () => {
    const doc = parseInfo('info.yaml', 'versions: [1]\n');
    assert.deepEqual(numericKeys(doc, '/versions'), []);
    assert.deepEqual(numericKeys(doc, '/nothing'), []);
  });
});

describe('files on disk', () => {
  test('loadInfo records the directory', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': 'name: A\n' });
      const doc = await loadInfo(`${dir}/info.yaml`);
      assert.equal(doc.dir, dir);
      assert.deepEqual(doc.data, { name: 'A' });
    }));
  test('findInfoFile finds info.yaml, then info.yml', () =>
    withTempDir(async (dir) => {
      assert.equal(findInfoFile(dir), undefined);
      await writeTree(dir, { 'info.yml': 'a: 1\n' });
      assert.equal(findInfoFile(dir), `${dir}/info.yml`);
      await writeTree(dir, { 'info.yaml': 'a: 1\n' });
      assert.equal(findInfoFile(dir), `${dir}/info.yaml`);
    }));
  test('findDefaultsFile finds .ifw.yaml or .ifw.yml', () =>
    withTempDir(async (dir) => {
      assert.equal(findDefaultsFile(dir), undefined);
      await writeTree(dir, { '.ifw.yml': 'a: 1\n' });
      assert.equal(findDefaultsFile(dir), `${dir}/.ifw.yml`);
    }));
});
