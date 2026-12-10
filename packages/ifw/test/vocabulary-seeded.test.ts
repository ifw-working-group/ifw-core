/**
 * The seeded behaviour: IFW_VOCABULARY names a fixture vocabulary. It is read
 * when the library first loads, so it is set here before anything is imported.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { rmSync } from 'node:fs';
import { parse } from 'yaml';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ifw-vocab-')));
const file = join(dir, 'features.json');
writeFileSync(
  file,
  JSON.stringify({
    terms: [
      { term: 'wavetable', definition: 'Plays wavetables.', aliases: ['wave-table', 'wavetables'] },
      { term: 'midi-clock', definition: 'Follows MIDI clock.', aliases: [] },
    ],
  }),
);
process.env.IFW_VOCABULARY = file;
after(() => rmSync(dir, { recursive: true, force: true }));

// helpers.ts loads the library too, so it comes after the variable is set as well.
const { CORE_URL, cli, messages, minimal } = await import('./helpers.js');
const vocabulary = await import('../src/lib/vocabulary.js');
const { fixText } = await import('../src/lib/fix.js');
const { validateDocument } = await import('../src/lib/validate.js');
const { parseInfo } = await import('../src/lib/document.js');
const { stringify } = await import('yaml');

const check = (data: unknown) => validateDocument(parseInfo('info.yaml', stringify(data)));
const fix = (text: string) => fixText('info.yaml', text, { dir, offline: true });

describe('the vocabulary file', () => {
  test('is read from IFW_VOCABULARY', () => {
    assert.equal(vocabulary.vocabularySeeded(), true);
    assert.deepEqual(vocabulary.featureTerms().map((t) => t.term), ['wavetable', 'midi-clock']);
  });
  test('canonicalFeature: a term, its aliases and respellings; otherwise nothing', () => {
    assert.equal(vocabulary.canonicalFeature('wavetable'), 'wavetable');
    assert.equal(vocabulary.canonicalFeature('Wave Table'), 'wavetable');
    assert.equal(vocabulary.canonicalFeature('wavetables'), 'wavetable');
    assert.equal(vocabulary.canonicalFeature('MIDI_Clock'), 'midi-clock');
    assert.equal(vocabulary.canonicalFeature('granular'), undefined);
  });
});

describe('checks with a seeded vocabulary', () => {
  test('a term in features is fine', async () => {
    const r = await check({ ...minimal(), features: ['wavetable', 'midi-clock'] });
    assert.deepEqual(r.diagnostics.filter((d) => d.severity !== 'info'), []);
  });
  test('an alias in features is an error that names the term, and is fixable', async () => {
    const r = await check({ ...minimal(), features: ['wavetables'] });
    const d = r.diagnostics.find((x) => x.path === 'features[0]');
    assert.equal(d?.severity, 'error');
    assert.match(d!.message, /`wavetables` is another spelling of the `features` term `wavetable`; use `wavetable`/);
    assert.ok(d!.fixable);
  });
  test('a feature outside the vocabulary is an error that says to use tags', async () => {
    const r = await check({ ...minimal(), features: ['granular'] });
    assert.match(r.diagnostics.find((x) => x.path === 'features[0]')!.message, /`granular` is not in the `features` vocabulary .* put it in `tags`/);
    assert.equal(r.valid, false);
  });
  test('a tag that is a term warns, and one that is an alias says which', async () => {
    const r = await check({ ...minimal(), tags: ['midi-clock', 'wave-table', 'four-voice'] });
    const tags = r.diagnostics.filter((d) => d.path.startsWith('tags'));
    assert.equal(tags.length, 2, messages(r));
    assert.match(tags[0]!.message, /`midi-clock` is a `features` term; list it under `features`/);
    assert.match(tags[1]!.message, /`wave-table` is another spelling of the `features` term `wavetable`/);
    assert.ok(tags.every((d) => d.severity === 'warning' && d.fixable));
  });
});

describe('fix with a seeded vocabulary', () => {
  const body = `schema: ${CORE_URL}\nid: ent_5VRP0NJCM9QH9P6XS69T92HEC4\nname: T\nkind: firmware\nsummary: s\nauthors: [{name: J}]\nlicense: MIT\nhosts: [a]\n`;
  test('respells an alias to its term', async () => {
    const r = await fix(`${body}features: [wavetables]\n`);
    assert.deepEqual(parse(r.text).features, ['wavetable']);
    assert.deepEqual(r.changes, ['features: `wavetables` -> `wavetable`']);
  });
  test('moves a feature that is not a term to tags', async () => {
    const r = await fix(`${body}features: [wavetable, Granular Synth]\n`);
    const data = parse(r.text);
    assert.deepEqual(data.features, ['wavetable']);
    assert.deepEqual(data.tags, ['granular-synth']);
    assert.ok(r.changes.some((c) => /moved `Granular Synth` from features to tags/.test(c)));
  });
  test('moves a tag that is a term to features, merging with those listed', async () => {
    const r = await fix(`${body}features: [wavetable]\ntags: [midi-clock, four-voice]\n`);
    const data = parse(r.text);
    assert.deepEqual(data.features, ['wavetable', 'midi-clock']);
    assert.deepEqual(data.tags, ['four-voice']);
    assert.ok(r.changes.some((c) => /moved `midi-clock` from tags to features$/.test(c)));
  });
  test('creates features when there were none, and drops an emptied tags list', async () => {
    const r = await fix(`${body}tags: [midi-clock]\n`);
    const data = parse(r.text);
    assert.deepEqual(data.features, ['midi-clock']);
    assert.ok(!('tags' in data));
  });
  test('says which term an alias in tags became', async () => {
    const r = await fix(`${body}tags: [wave-table]\n`);
    assert.ok(r.changes.some((c) => /moved `wave-table` from tags to features as `wavetable`/.test(c)), r.changes.join('\n'));
  });
  test('the fixed file has no vocabulary diagnostics left', async () => {
    const r = await fix(`${body}features: [wavetables, granular]\ntags: [midi-clock]\n`);
    const result = await validateDocument(parseInfo('info.yaml', r.text));
    assert.deepEqual(result.diagnostics.filter((d) => d.path.startsWith('features') || d.path.startsWith('tags')), []);
  });
});

describe('ifw vocabulary, seeded', () => {
  test('lists each term, its definition and aliases', () => {
    const r = cli(['vocabulary'], undefined, { IFW_VOCABULARY: file });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /wavetable +Plays wavetables\. +\(also: wave-table, wavetables\)/);
    assert.match(r.stdout, /midi-clock +Follows MIDI clock\./);
    assert.match(r.stdout, /Anything that is not a term here goes in `tags`/);
    assert.doesNotMatch(r.stdout, /not seeded/);
  });
  test('--json lists them with seeded: true', () => {
    const out = JSON.parse(cli(['vocabulary', '--json'], undefined, { IFW_VOCABULARY: file }).stdout);
    assert.equal(out.seeded, true);
    assert.equal(out.terms.length, 2);
    assert.deepEqual(out.terms[0].aliases, ['wave-table', 'wavetables']);
  });
});
