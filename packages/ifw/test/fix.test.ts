import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { fixText } from '../src/lib/fix.js';
import { ID_PATTERN } from '../src/lib/identity.js';
import { CORE_URL, EXAMPLESITE_URL, IFW_URL, checkText, cli, errors, inRepo, withTempDir, writeTree } from './helpers.js';

const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';

const BODY = `name: Test Project
kind: firmware
summary: Adds a test oscillator to the device.
authors:
  - name: Jane Doe
license: MIT
hosts: [korg-nts-1]
firmware_type: app
`;

const CLEAN = `schema: ${CORE_URL}\nid: ${ID}\n${BODY}`;

/** fixText in a throwaway directory, offline. */
async function fix(text: string, file = 'info.yaml') {
  return withTempDir((dir) => fixText(file, text, { dir, offline: true }));
}

const matching = (changes: string[], pattern: RegExp) => changes.filter((c) => pattern.test(c));

describe('a clean file', () => {
  test('is returned untouched with no changes', async () => {
    const r = await fix(CLEAN);
    assert.deepEqual(r.changes, []);
    assert.equal(r.text, CLEAN);
    assert.equal(r.problem, undefined);
  });
  test('comments and odd formatting survive when nothing changes', async () => {
    const text = `# header\n${CLEAN.replace('license: MIT', 'license:   MIT  # spdx')}`;
    assert.equal((await fix(text)).text, text);
  });
});

describe('schema and id', () => {
  test('adds schema and a minted id, in that order, at the top', async () => {
    const r = await fix(BODY);
    const data = parse(r.text);
    assert.equal(data.schema, CORE_URL);
    assert.match(data.id, ID_PATTERN);
    assert.deepEqual(Object.keys(data).slice(0, 3), ['schema', 'id', 'name']);
    assert.equal(matching(r.changes, /^added `schema`$/).length, 1);
    assert.equal(matching(r.changes, /^minted `id` ent_/).length, 1);
  });
  test('keeps an existing id', async () => assert.deepEqual((await fix(CLEAN.replace('MIT', 'GPL-3.0-only'))).changes, []));
  test('adds only the id when schema is there', async () => {
    const r = await fix(`schema: ${CORE_URL}\n${BODY}`);
    assert.equal(r.changes.length, 1);
    assert.match(r.changes[0]!, /^minted `id`/);
  });
  test('a header comment stays above the new first key', async () => {
    const r = await fix(`# my header\n${BODY}`);
    assert.ok(r.text.startsWith('# my header\nschema:'), r.text);
  });
  test('on a GitHub repo offline, the id is minted and the reason says so', () =>
    inRepo({}, { remote: 'git@github.com:example-owner/example-repo.git' }, async (dir) => {
      const r = await fixText('info.yaml', BODY, { dir, offline: true });
      assert.ok(matching(r.changes, /minted `id` ent_.* \(running offline\)/).length === 1, r.changes.join('\n'));
    }));
  test('a repo with no remote says why it minted', () =>
    inRepo({}, {}, async (dir) => {
      const r = await fixText('info.yaml', BODY, { dir, offline: true });
      assert.ok(matching(r.changes, /there is no forge remote yet/).length === 1, r.changes.join('\n'));
    }));
  test('the fixed file validates without the missing-schema error', async () => {
    const r = await fix(BODY);
    assert.deepEqual(errors(await checkText(r.text)), []);
  });
});

describe('key spelling', () => {
  test('respells keys to lowercase snake_case', async () => {
    const r = await fix(`${CLEAN}Homepage: https://example.com\nLicense_Notes: x\n`);
    const data = parse(r.text);
    assert.equal(data.homepage, 'https://example.com');
    assert.equal(data.license_notes, 'x');
    assert.ok(!('Homepage' in data));
    assert.equal(matching(r.changes, /renamed `Homepage` to `homepage`/).length, 1);
  });
  test('spaces and dashes become underscores', async () => {
    const data = parse((await fix(`${CLEAN}source-status: open\nproject status: Active\n`)).text);
    assert.equal(data.source_status, 'open');
    assert.equal(data.project_status, 'Active');
  });
  test('does not rename onto a key that already exists', async () => {
    const text = `${CLEAN}homepage: https://a.example\nHomepage: https://b.example\n`;
    const r = await fix(text);
    assert.equal(matching(r.changes, /Homepage/).length, 0);
  });
  test('leaves unknown keys and x- blocks alone', async () => {
    const r = await fix(`${CLEAN}Flavour: red\nx-somesite:\n  Anything: goes\n`);
    assert.deepEqual(r.changes, []);
  });
});

describe('former fields', () => {
  test('runs_on becomes hosts', async () => {
    const r = await fix(`schema: ${CORE_URL}\nid: ${ID}\n${BODY.replace('hosts:', 'runs_on:')}`);
    assert.deepEqual(parse(r.text).hosts, ['korg-nts-1']);
    assert.ok(!('runs_on' in parse(r.text)));
    assert.deepEqual(r.changes, ['renamed `runs_on` to `hosts`']);
  });
  test('targets becomes hosts for firmware', async () => {
    const r = await fix(`schema: ${CORE_URL}\nid: ${ID}\n${BODY.replace('hosts:', 'targets:')}`);
    assert.deepEqual(parse(r.text).hosts, ['korg-nts-1']);
    assert.deepEqual(r.changes, ['renamed `targets` to `hosts`']);
  });
  test('targets becomes works_with for a tool, as { device } items', async () => {
    const text = `schema: ${CORE_URL}\nid: ${ID}\nname: T\nkind: tool\nsummary: s\nauthors: [{name: J}]\nlicense: MIT\ntool_role: [editor]\nruntime: [browser]\ntargets:\n  - korg-nts-1\n  - { device: korg-nts-1-mk2, extra: 1 }\n`;
    const r = await fix(text);
    const data = parse(r.text);
    assert.deepEqual(data.works_with, [{ device: 'korg-nts-1' }, { device: 'korg-nts-1-mk2' }]);
    assert.ok(!('targets' in data) && !('hosts' in data));
    assert.match(r.changes[0]!, /moved `targets` to `works_with`/);
  });
  test('works_with sits where targets was', async () => {
    const text = `schema: ${CORE_URL}\nid: ${ID}\nname: T\nkind: tool\ntargets: [a]\nsummary: s\n`;
    assert.deepEqual(Object.keys(parse((await fix(text)).text)), ['schema', 'id', 'name', 'kind', 'works_with', 'summary']);
  });
  test('a file that already has hosts keeps its targets (nothing is overwritten)', async () => {
    const r = await fix(`${CLEAN}targets: [x]\n`);
    assert.equal(matching(r.changes, /targets/).length, 0);
    assert.deepEqual(parse(r.text).hosts, ['korg-nts-1']);
  });
  test('the renamed file validates', async () => {
    const r = await fix(`${CLEAN.replace('hosts:', 'targets:')}`);
    assert.deepEqual(errors(await checkText(r.text)), []);
  });
});

describe('works_with', () => {
  test('a plain hardware slug becomes { device }, keeping comments', async () => {
    const r = await fix(`${CLEAN}works_with:\n  # the controller\n  - korg-nts-1 # mine\n  - device: korg-nts-1-mk2\n`);
    assert.match(r.text, /works_with:\n {2}# the controller\n {2}- device: korg-nts-1 # mine\n {2}- device: korg-nts-1-mk2\n/);
    assert.deepEqual(r.changes, ['works_with: `korg-nts-1` -> `device: korg-nts-1`']);
    assert.deepEqual(errors(await checkText(r.text)), []);
    assert.deepEqual((await fix(r.text)).changes, []);
  });
  test('a list in brackets stays in brackets', async () =>
    assert.match((await fix(`${CLEAN}works_with: [korg-nts-1]\n`)).text, /works_with: \[\{device: korg-nts-1\}\]/));
  test('an alias also gets the current slug', async () =>
    assert.deepEqual(parse((await fix(`${CLEAN}works_with: [nts-1]\n`)).text).works_with, [{ device: 'korg-nts-1' }]));
  test('text that names no known hardware is left alone', async () => {
    const r = await fix(`${CLEAN}works_with: [not-a-real-device, ent_5VRP0NJCM9QH9P6XS69T92HEC4]\n`);
    assert.deepEqual(r.changes, []);
  });
});

describe('versions', () => {
  test('quotes a numeric version and keeps the source text', async () => {
    const r = await fix(`${CLEAN}recommended_version: 1.50\nsuperseded_by: 2.0\n`);
    assert.match(r.text, /recommended_version: "1\.50"/);
    assert.match(r.text, /superseded_by: "2\.0"/);
    assert.ok(matching(r.changes, /quoted `recommended_version` \("1\.50"\)/).length === 1);
  });
  test('quotes an integer version', async () => assert.match((await fix(`${CLEAN}recommended_version: 2\n`)).text, /recommended_version: "2"/));
  test('leaves a string version alone', async () => assert.deepEqual((await fix(`${CLEAN}recommended_version: "1.50"\n`)).changes, []));
  test('quotes numeric versions keys, keeping how they were written', async () => {
    const r = await fix(`${CLEAN}versions:\n  1.50:\n    deprecated: true\n  2:\n    deprecated: true\n  ">=3.0": {}\n`);
    assert.match(r.text, /"1\.50":/);
    assert.match(r.text, /"2":/);
    assert.deepEqual(r.changes.sort(), ['quoted the `versions` key "1.50"', 'quoted the `versions` key "2"']);
  });
  test('quotes versions in tested runs, requires_stock, media and built_with', async () => {
    const text = `${CLEAN.replace('hosts: [korg-nts-1]', 'hosts:\n  - device: korg-nts-1\n    tested:\n      - { version: 1.3, result: works }')}artifacts:\n  - { url: https://e.com/a.bin, sha256: ${'a'.repeat(64)}, requires_stock: 1.2 }\nmedia:\n  - { type: image, file: a.png, alt: x, version: 1.0 }\nbuilt_with:\n  toolchain:\n    - { name: gcc, version: 12.3 }\n  dependencies:\n    - { name: lib, version: 2.10 }\n`;
    const r = await fix(text);
    assert.match(r.text, /version: "1\.3"/);
    assert.match(r.text, /requires_stock: "1\.2"/);
    assert.match(r.text, /version: "1\.0"/);
    assert.match(r.text, /version: "12\.3"/);
    assert.match(r.text, /version: "2\.10"/);
    assert.equal(r.changes.length, 5);
  });
  test('quotes inside a versions override, naming the key', async () => {
    const r = await fix(`${CLEAN}versions:\n  "1.0":\n    superseded_by: 2.5\n`);
    assert.ok(matching(r.changes, /^versions\."1\.0": quoted `superseded_by` \("2\.5"\)$/).length === 1, r.changes.join('\n'));
  });
});

describe('features and tags, vocabulary unseeded', () => {
  test('tags are normalised to kebab-case', async () => {
    const r = await fix(`${CLEAN}tags: [Four Voice, wave_tables]\n`);
    assert.deepEqual(parse(r.text).tags, ['four-voice', 'wave-tables']);
  });
  test('features are normalised, and stay features', async () => {
    const r = await fix(`${CLEAN}features: [Wave Tables]\n`);
    assert.deepEqual(parse(r.text).features, ['wave-tables']);
    assert.deepEqual(r.changes, ['features: `Wave Tables` -> `wave-tables`']);
  });
  test('tags are not moved to features when there is no vocabulary', async () => {
    const r = await fix(`${CLEAN}features: [a]\ntags: [midi-clock]\n`);
    assert.deepEqual(r.changes, []);
  });
  test('duplicates collapse', async () => assert.deepEqual(parse((await fix(`${CLEAN}tags: [a-b, A B]\n`)).text).tags, ['a-b']));
  test('keeps the flow style of the list', async () => {
    assert.match((await fix(`${CLEAN}tags: [Four Voice]\n`)).text, /tags: \[four-voice\]/);
    assert.match((await fix(`${CLEAN}tags:\n  - Four Voice\n`)).text, /tags:\n  - four-voice/);
  });
});

describe('extension blocks', () => {
  test('adds schema to a block a bundled plugin owns', async () => {
    const r = await fix(`${CLEAN}x-examplesite:\n  maturity: stable\n`);
    assert.equal(parse(r.text)['x-examplesite'].schema, EXAMPLESITE_URL);
    assert.deepEqual(r.changes, ['added `schema` to `x-examplesite`']);
  });
  test('leaves a block that already names a schema, and unknown blocks, alone', async () => {
    const r = await fix(`${CLEAN}x-examplesite:\n  schema: ${EXAMPLESITE_URL}\nx-other:\n  a: 1\n`);
    assert.deepEqual(r.changes, []);
  });
  test('also inside a versions override', async () => {
    const r = await fix(`${CLEAN}versions:\n  "1.0":\n    x-examplesite: {maturity: beta}\n`);
    assert.ok(matching(r.changes, /^versions\."1\.0": added `schema` to `x-examplesite`$/).length === 1, r.changes.join('\n'));
  });
});

describe('.ifw.yaml', () => {
  test('adds schema, and fixes versions and tags inside defaults', async () => {
    const r = await fix('defaults:\n  recommended_version: 1.5\n  tags: [Big Sound]\n', '.ifw.yaml');
    const data = parse(r.text);
    assert.equal(data.schema, IFW_URL);
    assert.equal(data.defaults.recommended_version, '1.5');
    assert.deepEqual(data.defaults.tags, ['big-sound']);
    assert.ok(matching(r.changes, /^defaults: quoted `recommended_version`/).length === 1);
  });
  test('never pins an id', async () => assert.ok(!('id' in parse((await fix('defaults: {}\n', '.ifw.yaml')).text))));
  test('does not respell or rename top-level keys of an entry', async () => {
    const r = await fix(`schema: ${IFW_URL}\nEntries: [a]\ndefaults: {}\n`, '.ifw.yaml');
    assert.deepEqual(r.changes, []);
  });
  test('adds schema to an extension block in defaults', async () => {
    const r = await fix(`schema: ${IFW_URL}\ndefaults:\n  x-examplesite: {maturity: beta}\n`, '.ifw.yaml');
    assert.equal(parse(r.text).defaults['x-examplesite'].schema, EXAMPLESITE_URL);
  });
});

describe('comments and idempotence', () => {
  test('comments are kept', async () => {
    const r = await fix(`# top\n${BODY.replace('license: MIT', 'license: MIT  # spdx')}recommended_version: 1.5  # newest\n`);
    assert.match(r.text, /^# top\nschema:/);
    assert.match(r.text, /license: MIT +# spdx/);
    assert.match(r.text, /recommended_version: "1\.5" +# newest/);
  });
  test('running it twice changes nothing the second time', async () => {
    const once = await fix(`${BODY}recommended_version: 1.5\nTags: [x]\nruns_on: [a]\n`);
    const twice = await fix(once.text);
    assert.deepEqual(twice.changes, []);
    assert.equal(twice.text, once.text);
  });
  test('a fixed file has no fixable diagnostics left', async () => {
    const r = await fix(`${BODY.replace('hosts:', 'targets:')}Homepage: https://example.com\nrecommended_version: 1.5\nx-examplesite:\n  maturity: stable\n`);
    const result = await checkText(r.text);
    assert.deepEqual(result.diagnostics.filter((d) => d.fixable && d.severity !== 'info'), []);
  });
});

describe('problems', () => {
  test('unparseable YAML is reported and the text is returned unchanged', async () => {
    const r = await fix('name: [oops\n');
    assert.equal(r.text, 'name: [oops\n');
    assert.ok(r.problem);
    assert.deepEqual(r.changes, []);
  });
  test('duplicate keys are a problem', async () => assert.ok((await fix('a: 1\na: 2\n')).problem));
  test('a top-level list is a problem', async () => assert.match((await fix('- a\n')).problem ?? '', /mapping of fields/));
  test('a <<  merge key is left as a plain key (and not expanded)', async () => {
    const r = await fix(`${CLEAN}links:\n  <<: {manual: https://e.com}\n`);
    assert.match(r.text, /<<:/);
  });
});

describe('ifw fix', () => {
  test('rewrites the file, then checks it', () =>
    inRepo({ 'info.yaml': BODY }, {}, async (dir) => {
      const r = cli(['fix'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /\+ added `schema`/);
      assert.match(r.stdout, /\+ minted `id` ent_/);
      assert.match(r.stdout, /info\.yaml is valid/);
      assert.match(parse(await readFile(join(dir, 'info.yaml'), 'utf8')).id, ID_PATTERN);
    }));
  test('says there is nothing to fix on a clean file', () =>
    inRepo({ 'info.yaml': CLEAN }, {}, async (dir) => {
      const r = cli(['fix'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /info\.yaml: nothing to fix/);
    }));
  test('--dry-run lists the changes and writes nothing', () =>
    inRepo({ 'info.yaml': BODY }, {}, async (dir) => {
      const r = cli(['fix', '--dry-run'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /\(dry run, not written\)/);
      assert.match(r.stdout, /\+ added `schema`/);
      assert.equal(await readFile(join(dir, 'info.yaml'), 'utf8'), BODY);
    }));
  test('exits 1 when the fixed file still has errors', () =>
    inRepo({ 'info.yaml': BODY.replace('license: MIT\n', '') }, {}, async (dir) => {
      const r = cli(['fix'], dir);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /missing required field `license`/);
    }));
  test('exits 1 and leaves the file when it cannot be parsed', () =>
    inRepo({ 'info.yaml': `schema: ${CORE_URL}\nname: [oops\n` }, {}, async (dir) => {
      const r = cli(['fix'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /info\.yaml was not changed/);
      assert.equal(await readFile(join(dir, 'info.yaml'), 'utf8'), `schema: ${CORE_URL}\nname: [oops\n`);
    }));
  test('with no entry here, says how to make one', () =>
    withTempDir(async (dir) => {
      const r = cli(['fix'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no entries found in \.\. `ifw init` writes one/);
    }));
  test('a path that is not there is reported', () => {
    const r = cli(['fix', 'does-not-exist.yaml']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not found: does-not-exist\.yaml/);
  });
  test('a directory fixes every entry under it, and the .ifw.yaml files above them', () =>
    inRepo(
      { '.ifw.yaml': 'defaults:\n  recommended_version: 1.5\n', 'a/info.yaml': BODY, 'b/info.yaml': BODY },
      {},
      async (dir) => {
        const r = cli(['fix', '--offline'], dir);
        assert.match(r.stdout, /\.ifw\.yaml/);
        for (const name of ['a', 'b']) assert.match(parse(await readFile(join(dir, name, 'info.yaml'), 'utf8')).id, ID_PATTERN);
        assert.equal(parse(await readFile(join(dir, '.ifw.yaml'), 'utf8')).defaults.recommended_version, '1.5');
        assert.match(await readFile(join(dir, '.ifw.yaml'), 'utf8'), /recommended_version: "1\.5"/);
      },
    ));
  test('a walk leaves an unrelated info.yaml with no schema alone, unless a .ifw.yaml covers it', () =>
    inRepo({ 'info.yaml': CLEAN, 'docs/info.yaml': 'title: Docs site\nversion: 3\n', 'cards/.ifw.yaml': 'defaults: {}\n', 'cards/a/info.yaml': BODY }, {}, async (dir) => {
      const r = cli(['fix', '--offline'], dir);
      assert.equal(await readFile(join(dir, 'docs/info.yaml'), 'utf8'), 'title: Docs site\nversion: 3\n', r.stdout + r.stderr);
      assert.doesNotMatch(r.stdout, /docs\/info\.yaml\n {2}\+/);
      assert.match(parse(await readFile(join(dir, 'cards/a/info.yaml'), 'utf8')).id, ID_PATTERN);
    }));
  test('named outright, or in the folder named, an info.yaml with no schema is fixed', () =>
    inRepo({ 'info.yaml': CLEAN, 'docs/info.yaml': BODY }, {}, async (dir) => {
      cli(['fix', '--offline', 'docs'], dir);
      assert.equal(parse(await readFile(join(dir, 'docs/info.yaml'), 'utf8')).schema, CORE_URL);
    }));
  test('afterwards a check finds no errors from what was fixed', () =>
    inRepo({ 'info.yaml': BODY.replace('hosts:', 'targets:') + 'recommended_version: 1.5\n' }, {}, async (dir) => {
      cli(['fix'], dir);
      const r = cli(['check', '--format', 'json'], dir);
      assert.equal(JSON.parse(r.stdout).valid, true, r.stdout);
    }));
});

describe('writeTree helper', () => {
  test('creates nested directories', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'a/b/c.txt': 'x' });
      assert.equal(await readFile(join(dir, 'a/b/c.txt'), 'utf8'), 'x');
    }));
});
