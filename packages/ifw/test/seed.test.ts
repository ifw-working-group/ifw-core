import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { applySeeds, seedsFor, type Draft } from '../src/commands/init.js';
import type { PinnedId } from '../src/lib/identity.js';
import { checkManifest, findPlugin, type Plugin } from '../src/lib/plugins.js';
import { cleanSeed, fetchSeed, seedUrl, type Seed } from '../src/lib/seed.js';
import { cli, minimal, withTempDir, writeTree } from './helpers.js';

const COMPUTED: PinnedId = {
  id: 'ent_0123456789ABCDEFGHJKMNPQRS',
  how: 'computed',
  parts: { forge: 'github.com', repoId: '42', dir: 'cards/looper' },
};
const MINTED: PinnedId = { id: 'ent_01MA0CZ376EYP02QDGBVC6GDPM', how: 'minted', reason: 'there is no forge remote yet' };

const httpSite = (url = 'https://seeds.example/{forge}/{repo_id}/{dir}/{id}.json'): Plugin => ({
  name: 'testsite',
  dir: '/nowhere/',
  source: { kind: 'path' },
  seed: { type: 'http', url },
});

/** A stand-in for `fetch`: records each URL and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown = {}) {
  const urls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fn, urls };
}

const fieldsOf = (fields: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ site: 'testsite', fields, ...extra });
const droppedOf = (seed: Seed) => Object.fromEntries(seed.dropped.map((item) => [item.field, item.why]));

/** A site plugin in `dir`/testsite whose mock seed answers `response`. */
async function testSite(dir: string, response: unknown, manifest: Record<string, unknown> = {}): Promise<Record<string, string>> {
  await writeTree(join(dir, 'plugins/testsite'), {
    'plugin.json': JSON.stringify({ name: 'testsite', namespace: 'x-testsite', seed: { type: 'mock', file: './seed.json' }, ...manifest }),
    'seed.json': JSON.stringify(response),
  });
  return { IFW_PLUGIN_PATH: join(dir, 'plugins') };
}

describe('the seed in a plugin manifest', () => {
  test('an http seed with a url, or a mock seed with a file', () => {
    assert.equal(checkManifest({ name: 'a', seed: { type: 'http', url: 'https://x.example/seed/{id}.json' } }, 'p').seed?.type, 'http');
    assert.equal(checkManifest({ name: 'a', seed: { type: 'mock', file: './seed.json' } }, 'p').seed?.type, 'mock');
  });
  test('every variable is allowed in the url', () =>
    assert.ok(checkManifest({ name: 'a', seed: { type: 'http', url: 'https://x.example/{forge}/{repo_id}/{dir}/{id}' } }, 'p')));
  test('a type is required, and must be known', () => {
    assert.throws(() => checkManifest({ name: 'a', seed: {} }, 'p'), /`seed\.type` is required/);
    assert.throws(() => checkManifest({ name: 'a', seed: { type: 'ftp' } }, 'p'), /`seed\.type` must be one of: http, mock/);
    assert.throws(() => checkManifest({ name: 'a', seed: 'https://x.example' }, 'p'), /`seed` must be an object/);
  });
  test('http needs an http(s) url, mock needs a file', () => {
    assert.throws(() => checkManifest({ name: 'a', seed: { type: 'http' } }, 'p'), /an `http` seed needs an http\(s\) `url`/);
    assert.throws(() => checkManifest({ name: 'a', seed: { type: 'http', url: 'file:///etc/x' } }, 'p'), /http\(s\) `url`/);
    assert.throws(() => checkManifest({ name: 'a', seed: { type: 'mock' } }, 'p'), /a `mock` seed needs `file`/);
  });
  test('an unknown variable in the url is an error', () =>
    assert.throws(() => checkManifest({ name: 'a', seed: { type: 'http', url: 'https://x.example/{name}/{id}' } }, 'p'), /may only use \{id\}, \{forge\}, \{repo_id\}, \{dir\}, not \{name\}/));
  test('the bundled examplesite has a mock seed, which `ifw plugins` shows', () => {
    assert.deepEqual(findPlugin('examplesite')?.seed, { type: 'mock', file: './seed.json' });
    assert.match(cli(['plugins']).stdout, /examplesite .*publish: mock {2}seed: mock/);
  });
});

describe('seedUrl', () => {
  test('fills in the id and the parts of the fallback id', () =>
    assert.equal(seedUrl('https://s.example/{forge}/{repo_id}/{dir}/{id}.json', { id: 'ent_X', forge: 'github.com', repo_id: '42', dir: 'cards/looper' }), 'https://s.example/github.com/42/cards/looper/ent_X.json'));
  test('encodes each part, keeping the slashes of {dir}', () =>
    assert.equal(seedUrl('https://s.example/{dir}?f={forge}', { id: 'x', forge: 'a b', dir: 'my dir/ü' }), 'https://s.example/my%20dir/%C3%BC?f=a%20b'));
  test('a variable that is not known is an error', () => assert.throws(() => seedUrl('https://s.example/{repo_id}', { id: 'x' }), /\{repo_id\}` is not known/));
});

describe('fetchSeed over http (fetch mocked)', () => {
  test('asks once the id is computed, at the url with its variables filled in', async () => {
    const fake = fakeFetch(200, fieldsOf({ name: 'Looper' }));
    const result = await fetchSeed(httpSite(), COMPUTED, { fetch: fake.fn });
    assert.deepEqual(fake.urls, ['https://seeds.example/github.com/42/cards/looper/ent_0123456789ABCDEFGHJKMNPQRS.json']);
    assert.equal(result.status, 'found');
    assert.deepEqual(result.status === 'found' && result.seed.fields, { name: 'Looper' });
  });
  test('--offline asks nothing', async () => {
    const fake = fakeFetch(200, fieldsOf({ name: 'Looper' }));
    assert.deepEqual(await fetchSeed(httpSite(), COMPUTED, { offline: true, fetch: fake.fn }), { status: 'skipped', reason: 'running offline' });
    assert.deepEqual(fake.urls, []);
  });
  test('a newly minted id is listed nowhere, so nothing is asked', async () => {
    const fake = fakeFetch(200, fieldsOf({ name: 'Looper' }));
    const result = await fetchSeed(httpSite('https://seeds.example/{id}.json'), MINTED, { fetch: fake.fn });
    assert.equal(result.status, 'skipped');
    assert.deepEqual(fake.urls, []);
  });
  test('404 and 410 mean the site does not list the project', async () => {
    assert.deepEqual(await fetchSeed(httpSite(), COMPUTED, { fetch: fakeFetch(404).fn }), { status: 'not-listed' });
    assert.deepEqual(await fetchSeed(httpSite(), COMPUTED, { fetch: fakeFetch(410).fn }), { status: 'not-listed' });
  });
  test('another error, a failed request or a body that is not a seed fails without throwing', async () => {
    const failed = await fetchSeed(httpSite(), COMPUTED, { fetch: fakeFetch(500).fn });
    assert.equal(failed.status, 'failed');
    assert.match(failed.status === 'failed' ? failed.reason : '', /returned HTTP 500/);
    const down = (async () => {
      throw new Error('connect ECONNREFUSED');
    }) as typeof fetch;
    assert.deepEqual(await fetchSeed(httpSite(), COMPUTED, { fetch: down }), { status: 'failed', reason: 'connect ECONNREFUSED' });
    assert.equal((await fetchSeed(httpSite(), COMPUTED, { fetch: fakeFetch(200, 'not json').fn })).status, 'failed');
    assert.match(JSON.stringify(await fetchSeed(httpSite(), COMPUTED, { fetch: fakeFetch(200, { name: 'x' }).fn })), /needs a `fields` object/);
  });
  test('a 404 is one dim line in init, and init carries on', async () => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (line: string) => lines.push(line);
    try {
      assert.deepEqual(await seedsFor([httpSite()], COMPUTED, { fetch: fakeFetch(404).fn }), []);
    } finally {
      console.log = log;
    }
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /testsite does not list this project, so there is nothing to start from\./);
  });
});

describe('cleanSeed: what ifw keeps, whatever the site sends', () => {
  test('core fields only: other fields and every x- block are dropped and listed, the sending site’s own too', () => {
    const seed = cleanSeed(
      fieldsOf({ name: 'Looper', homepage: 'https://looper.example', status: 'active', rating: 4, 'x-testsite': { slug: 'looper' }, 'x-other': { a: 1 } }),
      'testsite',
    );
    assert.deepEqual(seed.fields, { name: 'Looper', homepage: 'https://looper.example' });
    assert.deepEqual(droppedOf(seed), {
      status: 'not a core field',
      rating: 'not a core field',
      'x-testsite': "a site's own block: only the author writes one",
      'x-other': "a site's own block: only the author writes one",
    });
  });

  test('never the author’s attestations: hosts[].tested, project_status, deprecated, version_status', () => {
    const seed = cleanSeed(
      fieldsOf({
        hosts: [{ device: 'korg-nts-1', tested: [{ version: '1.0', result: 'works' }] }, 'korg-nts-3'],
        project_status: 'maintained',
        deprecated: true,
        superseded_by: 'ent_0123456789ABCDEFGHJKMNPQRS',
        draft: false,
        versions: { '1.0': { version_status: 'stable', hosts: [{ device: 'korg-nts-1', tested: [{ version: '1.0', result: 'broken' }] }] }, '0.9': { version_status: 'beta' } },
      }),
      'testsite',
    );
    assert.deepEqual(seed.fields, { hosts: ['korg-nts-1', 'korg-nts-3'], versions: { '1.0': { hosts: ['korg-nts-1'] } } });
    assert.deepEqual(Object.keys(droppedOf(seed)).sort(), [
      'deprecated',
      'draft',
      'hosts[0].tested',
      'project_status',
      'superseded_by',
      'versions["0.9"].version_status',
      'versions["1.0"].hosts[0].tested',
      'versions["1.0"].version_status',
    ]);
  });

  test('never `listing`: opting out of listings is the author’s request (spec §4.6)', () => {
    const seed = cleanSeed(fieldsOf({ name: 'Looper', listing: 'none', versions: { '1.0': { listing: 'none' } } }), 'testsite');
    assert.deepEqual(seed.fields, { name: 'Looper' });
    const why = 'only the author can ask sites not to list the project';
    assert.deepEqual(droppedOf(seed), { listing: why, 'versions["1.0"].listing': why });
  });

  test('never `releases`: a site’s list would be a copy of the forge’s (spec §2.4)', () => {
    const seed = cleanSeed(fieldsOf({ name: 'Looper', releases: [{ version: '1.0', date: '2024-01-01' }] }), 'testsite');
    assert.deepEqual(seed.fields, { name: 'Looper' });
    assert.deepEqual(droppedOf(seed), { releases: 'consumers read releases from the forge; only the author lists versions it lacks' });
  });

  test('ifw writes schema and id itself', () => {
    const seed = cleanSeed(fieldsOf({ schema: 'https://x.example', id: 'ent_0123456789ABCDEFGHJKMNPQRS' }), 'testsite');
    assert.deepEqual(seed.fields, {});
    assert.deepEqual(droppedOf(seed), { schema: 'ifw writes this itself', id: 'ifw writes this itself' });
  });

  test('a value the core schema rejects is dropped; a hosts or works_with item that is not a slug is dropped alone', () => {
    const seed = cleanSeed(
      fieldsOf({ homepage: 'not a url', kind: 'hardware', hosts: ['korg-nts-1', 'Korg NTS 1'], works_with: [{ device: 'korg-nts-1' }, { device: 'x', entry: 'ent_0123456789ABCDEFGHJKMNPQRS' }] }),
      'testsite',
    );
    assert.deepEqual(seed.fields, { hosts: ['korg-nts-1'], works_with: [{ device: 'korg-nts-1' }] });
    assert.deepEqual(Object.keys(droppedOf(seed)).sort(), ['homepage', 'hosts[1]', 'kind', 'works_with[1]']);
  });

  test('references prose is kept apart and never becomes a value', () => {
    const seed = cleanSeed(fieldsOf({ name: 'Looper' }, { url: 'https://s.example/looper', references: { description: '  The best looper.  ' } }), 'testsite');
    assert.equal(seed.description, 'The best looper.');
    assert.equal(seed.url, 'https://s.example/looper');
    assert.deepEqual(seed.fields, { name: 'Looper' });
  });

  test('nulls are no values', () => assert.deepEqual(cleanSeed(fieldsOf({ name: 'Looper', homepage: null }), 'testsite').fields, { name: 'Looper' }));
  test('a response without fields is not a seed', () => assert.throws(() => cleanSeed({ site: 'x' }, 'x'), /needs a `fields` object/));
});

describe('applySeeds: seeded values only fill gaps', () => {
  const draft = (): Draft => ({
    name: 'from-package',
    authors: [],
    license: 'MIT',
    hosts: [],
    worksWith: [],
    inherited: ['firmware_type'],
    hasRemote: true,
    seeded: new Map(),
    extra: {},
    seeds: [],
  });
  const seed = (site: string, fields: Record<string, unknown>): Seed => ({ site, fields, dropped: [] });

  test('what init found in the repo wins, as do .ifw.yaml defaults; the gaps are filled and recorded', () => {
    const d = draft();
    const passed = applySeeds(d, [seed('a', { name: 'Site Name', license: 'GPL-3.0-only', summary: 'Loops.', hosts: ['korg-nts-1'], firmware_type: 'app', homepage: 'https://h.example', source: 'https://git.example/x' })], new Set(['name', 'license', 'source']));
    assert.equal(d.name, 'from-package');
    assert.equal(d.license, 'MIT');
    assert.equal(d.summary, 'Loops.');
    assert.deepEqual(d.hosts, ['korg-nts-1']);
    assert.equal(d.firmwareType, undefined);
    assert.deepEqual(d.extra, { homepage: 'https://h.example' });
    assert.deepEqual([...d.seeded], [['summary', 'a'], ['hosts', 'a'], ['homepage', 'a']]);
    assert.deepEqual(passed.map((item) => `${item.field}: ${item.why}`), [
      'name: found in the repo',
      'license: found in the repo',
      'firmware_type: set by .ifw.yaml defaults',
      'source: found in the repo',
    ]);
  });

  test('with several sites, the first to give a field wins', () => {
    const d = draft();
    const passed = applySeeds(d, [seed('a', { summary: 'From a.' }), seed('b', { summary: 'From b.', homepage: 'https://b.example' })], new Set());
    assert.equal(d.summary, 'From a.');
    assert.deepEqual([...d.seeded], [['summary', 'a'], ['homepage', 'b']]);
    assert.deepEqual(passed, [{ site: 'b', field: 'summary', why: 'a gave it first' }]);
  });
});

describe('ifw init --for <site> with a seed', () => {
  const read = (dir: string) => readFile(join(dir, 'info.yaml'), 'utf8');

  test('plain ifw init uses no seed', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--kind', 'firmware'], dir);
      assert.doesNotMatch(r.stdout, /Seeded|listing/);
      assert.doesNotMatch(await read(dir), /# from /);
    }));

  test('each seeded value is marked, --yes keeps the marks, and the file checks clean', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--for', 'examplesite'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Seeded from examplesite's listing \(https:\/\/example\.org\/fw\/example-oscillator\): name, kind, summary, authors, license, hosts, firmware_type, homepage\./);
      const text = await read(dir);
      for (const line of ['name: Example Oscillator', 'kind: firmware', 'summary: Adds a wavetable oscillator to the device.', 'authors:', 'license: MIT', 'hosts: [korg-nts-1]', 'firmware_type: app', 'homepage: https://example.org/example-oscillator']) {
        assert.ok(text.includes(`\n${line}  # from examplesite: check\n`), line);
      }
      assert.match(text, /^# Started from examplesite's listing/m);
      assert.equal(cli(['check'], dir).status, 0);
    }));

  test('what the site says of the project is a comment next to summary, never a value', () =>
    withTempDir(async (dir) => {
      const env = await testSite(dir, fieldsOf({ kind: 'firmware' }, { references: { description: 'The finest looper we know.' } }));
      const r = cli(['init', '--yes', '--for', 'testsite', 'p'], dir, env);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /testsite describes it as: "The finest looper we know\."/);
      const text = await readFile(join(dir, 'p/info.yaml'), 'utf8');
      assert.match(text, /^# testsite describes it as follows\.[\s\S]*^# {3}The finest looper we know\.\nsummary: "" {2}# TODO/m);
      assert.equal(parse(text).summary, '');
      assert.doesNotMatch(JSON.stringify(parse(text)), /finest/);
    }));

  test('the site’s own block, other fields and attestations are left out, and init lists them', () =>
    withTempDir(async (dir) => {
      const env = await testSite(dir, fieldsOf({ name: 'Looper', 'x-testsite': { slug: 'looper' }, project_status: 'abandoned', deprecated: true, hosts: [{ device: 'korg-nts-1', tested: [{ version: '1', result: 'works' }] }], quality: 'low' }));
      const r = cli(['init', '--yes', '--for', 'testsite', 'p'], dir, env);
      for (const note of ['x-testsite: not taken', 'project_status: not taken', 'deprecated: not taken', 'hosts[0].tested: not taken', 'quality: not taken, not a core field']) {
        assert.ok(r.stdout.includes(note), note);
      }
      const data = parse(await readFile(join(dir, 'p/info.yaml'), 'utf8'));
      assert.deepEqual([data['x-testsite'], data.project_status, data.deprecated, data.quality], [undefined, undefined, undefined, undefined]);
      assert.deepEqual(data.hosts, ['korg-nts-1']);
    }));

  test('values detected in the repo win over the seed and carry no mark', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'p/package.json': JSON.stringify({ name: 'my-looper', description: 'Records loops.', license: 'GPL-3.0-only' }) });
      const env = await testSite(dir, fieldsOf({ name: 'Site Looper', summary: 'A looper.', license: 'MIT', homepage: 'https://looper.example' }));
      const r = cli(['init', '--yes', '--for', 'testsite', 'p'], dir, env);
      assert.match(r.stdout, /name: kept, found in the repo/);
      const text = await readFile(join(dir, 'p/info.yaml'), 'utf8');
      assert.match(text, /^name: my-looper$/m);
      assert.match(text, /^summary: Records loops\.$/m);
      assert.match(text, /^license: GPL-3\.0-only$/m);
      assert.match(text, /^homepage: https:\/\/looper\.example {2}# from testsite: check$/m);
    }));

  test('--offline asks no http site for its listing and carries on', () =>
    withTempDir(async (dir) => {
      const env = await testSite(dir, {}, { seed: { type: 'http', url: 'https://seeds.invalid/{id}.json' } });
      const r = cli(['init', '--yes', '--offline', '--kind', 'firmware', '--for', 'testsite', 'p'], dir, env);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Not asking testsite for its listing: running offline\./);
      assert.doesNotMatch(await readFile(join(dir, 'p/info.yaml'), 'utf8'), /# from /);
    }));

  test('seeded slugs are checked like typed ones: one not in the hardware lists is reported, and check fails on it', () =>
    withTempDir(async (dir) => {
      const env = await testSite(dir, fieldsOf({ ...minimal(), schema: undefined, hosts: ['korg-nts-1', 'no-such-synth-9000', 'Not A Slug'] }));
      const r = cli(['init', '--yes', '--for', 'testsite', 'p'], dir, env);
      assert.match(r.stdout, /hosts\[2\]: not taken/);
      assert.match(r.stdout, /testsite's hosts: .*no-such-synth-9000.*`ifw check` reports it until it is fixed\./);
      const text = await readFile(join(dir, 'p/info.yaml'), 'utf8');
      assert.match(text, /^hosts: \[korg-nts-1, no-such-synth-9000\] {2}# from testsite: check$/m);
      const checked = cli(['check', 'p'], dir, env);
      assert.equal(checked.status, 1, checked.stdout);
      assert.match(checked.stdout, /no-such-synth-9000/);
    }));

  test('a seeded field for the other kind is not written; firmware works_with is', () =>
    withTempDir(async (dir) => {
      const env = await testSite(dir, fieldsOf({ tool_role: ['editor'], firmware_type: 'app', works_with: [{ device: 'korg-nts-1', role: ['companion'] }] }));
      const r = cli(['init', '--yes', '--kind', 'firmware', '--for', 'testsite', 'p'], dir, env);
      assert.match(r.stdout, /tool_role: not taken from testsite, it does not apply to a firmware entry/);
      const text = await readFile(join(dir, 'p/info.yaml'), 'utf8');
      assert.match(text, /^firmware_type: app {2}# from testsite: check$/m);
      assert.match(text, /^works_with: \[\{ device: korg-nts-1, role: \[companion\] \}\] {2}# from testsite: check$/m);
      assert.equal(parse(text).tool_role, undefined);
    }));

  test('a site whose seed cannot be read does not stop init', () =>
    withTempDir(async (dir) => {
      const env = await testSite(dir, {});
      await writeFile(join(dir, 'plugins/testsite/seed.json'), 'not json');
      const r = cli(['init', '--yes', '--kind', 'firmware', '--for', 'testsite', 'p'], dir, env);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Could not read testsite's listing \(.*\)\. Carrying on without it\./);
    }));
});
