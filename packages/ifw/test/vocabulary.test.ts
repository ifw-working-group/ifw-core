import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kebab, featureTerms, findEvaluative, vocabularySeeded, canonicalFeature } from '../src/lib/vocabulary.js';
import { cli } from './helpers.js';

// This file runs with no vocabulary: the test script sets IFW_VOCABULARY to an empty path, so the
// repo's vocabulary/features.json is not read (the root test/vocabulary.test.ts covers that file).
describe('unseeded vocabulary', () => {
  test('is empty and says so', () => {
    assert.equal(vocabularySeeded(), false);
    assert.deepEqual(featureTerms(), []);
    assert.equal(canonicalFeature('wavetable'), undefined);
  });
});

describe('kebab', () => {
  test('spaces and underscores become dashes, case is dropped', () => {
    assert.equal(kebab('Wave Tables'), 'wave-tables');
    assert.equal(kebab('wave_tables'), 'wave-tables');
    assert.equal(kebab('  MIDI  Clock '), 'midi-clock');
  });
  test('other characters go, and dashes collapse and trim', () => {
    assert.equal(kebab('--a!!b--'), 'ab');
    assert.equal(kebab('a - b'), 'a-b');
  });
});

describe('findEvaluative', () => {
  test('finds whole words, case-insensitively, in list order', () => assert.deepEqual(findEvaluative('The BEST, most Powerful thing.'), ['best', 'powerful']));
  test('does not match inside other words', () => assert.deepEqual(findEvaluative('A bestiary of greatness'), []));
  test('hyphenated words count as one word', () => assert.deepEqual(findEvaluative('A beginner-friendly editor'), ['beginner-friendly']));
  test('plain description is clean', () => assert.deepEqual(findEvaluative('Adds a four-voice wavetable engine.'), []));
});

describe('ifw vocabulary, unseeded', () => {
  test('says no vocabulary was found and where it looks', () => {
    const r = cli(['vocabulary']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /No `features` vocabulary was found/);
    assert.match(r.stdout, /IFW_VOCABULARY/);
  });
  test('--json gives seeded: false and no terms', () => {
    const r = cli(['vocabulary', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { seeded: false, terms: [] });
  });
});
