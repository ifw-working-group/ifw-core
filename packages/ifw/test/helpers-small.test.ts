import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { collectFlag } from '../src/lib/args.js';
import { normalizeRemote } from '../src/lib/git.js';
import { dottedPath } from '../src/lib/validate.js';

describe('collectFlag', () => {
  test('repeated flag', () => assert.deepEqual(collectFlag(['--for', 'a', '--for', 'b'], 'for'), ['a', 'b']));
  test('equals form', () => assert.deepEqual(collectFlag(['--for=a'], 'for'), ['a']));
  test('comma separated', () => assert.deepEqual(collectFlag(['--for', 'a,b'], 'for'), ['a', 'b']));
  test('mixed forms with spaces and blanks', () =>
    assert.deepEqual(collectFlag(['--for=a, b', '--for', 'c,,'], 'for'), ['a', 'b', 'c']));
  test('stops at --', () => assert.deepEqual(collectFlag(['--for', 'a', '--', '--for', 'b'], 'for'), ['a']));
  test('a flag with no value', () => assert.deepEqual(collectFlag(['--for'], 'for'), []));
  test('a flag followed by another flag takes no value', () =>
    assert.deepEqual(collectFlag(['--for', '--all', '--for', 'b'], 'for'), ['b']));
  test('ignores other flags and prefixes', () =>
    assert.deepEqual(collectFlag(['--format', 'json', '--forx', 'z'], 'for'), []));
});

describe('dottedPath', () => {
  test('empty pointer', () => assert.equal(dottedPath(''), ''));
  test('nested fields', () => assert.equal(dottedPath('/x-examplesite/video/url'), 'x-examplesite.video.url'));
  test('array indexes', () => assert.equal(dottedPath('/authors/0/name'), 'authors[0].name'));
  test('leading index', () => assert.equal(dottedPath('/0/a'), '[0].a'));
  test('unescapes ~1 and ~0, and quotes keys that are not plain names', () => assert.equal(dottedPath('/a~1b/c~0d'), '"a/b"."c~d"'));
});

describe('normalizeRemote', () => {
  test('scp-style', () => assert.equal(normalizeRemote('git@github.com:owner/repo.git'), 'https://github.com/owner/repo'));
  test('scp-style without .git', () => assert.equal(normalizeRemote('git@github.com:owner/repo'), 'https://github.com/owner/repo'));
  test('ssh://', () => assert.equal(normalizeRemote('ssh://git@github.com/owner/repo.git'), 'https://github.com/owner/repo'));
  test('https with .git', () => assert.equal(normalizeRemote('https://github.com/owner/repo.git'), 'https://github.com/owner/repo'));
  test('https without .git', () => assert.equal(normalizeRemote('https://github.com/owner/repo'), 'https://github.com/owner/repo'));
  test('trailing slash', () => assert.equal(normalizeRemote('https://github.com/owner/repo/'), 'https://github.com/owner/repo'));
  test('drops a user name and token', () =>
    assert.equal(normalizeRemote('https://jane:ghp_secret@github.com/owner/repo.git'), 'https://github.com/owner/repo'));
  test('drops a GitLab CI job token', () =>
    assert.equal(normalizeRemote('https://gitlab-ci-token:glcbt-secret@gitlab.example.org/group/sub/project.git'), 'https://gitlab.example.org/group/sub/project'));
  test('drops a token given as the user name alone', () =>
    assert.equal(normalizeRemote('https://ghp_secret@github.com/owner/repo'), 'https://github.com/owner/repo'));
  test('ssh:// with a port: the SSH port is dropped, not read as part of the path', () =>
    assert.equal(normalizeRemote('ssh://git@gitlab.example.org:2222/grp/proj.git'), 'https://gitlab.example.org/grp/proj'));
  test('ssh:// with a user other than git', () =>
    assert.equal(normalizeRemote('ssh://deploy@git.example.org/grp/proj.git'), 'https://git.example.org/grp/proj'));
  test('scp form with a user other than git', () =>
    assert.equal(normalizeRemote('deploy@git.example.org:grp/proj.git'), 'https://git.example.org/grp/proj'));
  test('git+ssh:// and git://', () => {
    assert.equal(normalizeRemote('git+ssh://git@github.com/owner/repo.git'), 'https://github.com/owner/repo');
    assert.equal(normalizeRemote('git://github.com/owner/repo.git'), 'https://github.com/owner/repo');
  });
  test('an https port is kept', () =>
    assert.equal(normalizeRemote('https://gitlab.example.org:8443/grp/proj.git'), 'https://gitlab.example.org:8443/grp/proj'));
  test('a local path is left alone', () => assert.equal(normalizeRemote('/srv/git/proj.git'), '/srv/git/proj'));
});

describe('dottedPath: quoting', () => {
  test('a versions range is quoted', () => assert.equal(dottedPath('/versions/>=1.5/deprecated'), 'versions.">=1.5".deprecated'));
});
