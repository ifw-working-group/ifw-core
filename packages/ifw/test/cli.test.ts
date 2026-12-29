import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { CORE_URL, IFW_URL, PKG, REPO, cli, inRepo, minimalText, withTempDir, writeTree } from './helpers.js';

const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';
const good = minimalText({ id: ID });

describe('ifw check', () => {
  test('a valid example exits 0 and names what it was checked against', () => {
    const r = cli(['check', 'examples/tool/info.yaml']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /✔ examples\/tool\/info\.yaml is valid \(info v1/);
  });

  test('an invalid file exits 1 and lists findings with positions', () => {
    const r = cli(['check', 'examples/invalid/info.yaml']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^\s+2:1\s+error\s+missing required field `schema`$/m);
    assert.match(r.stdout, /✖ examples\/invalid\/info\.yaml: \d+ errors?, \d+ warnings?/);
    assert.match(r.stdout, /`ifw fix` can make some of these changes for you\./);
  });

  test('`validate` is the same command', () => {
    const a = cli(['check', 'examples/invalid/info.yaml']);
    const b = cli(['validate', 'examples/invalid/info.yaml']);
    assert.equal(b.status, a.status);
    assert.equal(b.stdout, a.stdout);
  });

  test('--format json prints parseable JSON with valid and the files', () => {
    const r = cli(['check', 'examples/tool/info.yaml', '--format', 'json']);
    const out = JSON.parse(r.stdout);
    assert.equal(out.valid, true);
    assert.equal(out.files.length, 1);
    const [file] = out.files;
    assert.equal(file.kind, 'entry');
    assert.equal(file.schemaVersion, 'v1');
    assert.equal(file.schema, CORE_URL);
    assert.ok(Array.isArray(file.diagnostics));
    assert.equal(file.resolved.name, 'Example Editor');
  });

  test('--format github prints workflow annotations', () => {
    const r = cli(['check', 'examples/invalid/info.yaml', '--format', 'github']);
    assert.match(r.stdout, /^::error file=examples\/invalid\/info\.yaml,line=2,col=1,title=ifw \(core\)::missing required field `schema`$/m);
    assert.match(r.stdout, /^::warning file=/m);
    assert.match(r.stdout, /^::notice file=/m);
  });

  test('an unknown --format is an error', () => {
    const r = cli(['check', 'examples/tool/info.yaml', '--format', 'xml']);
    assert.notEqual(r.status, 0);
  });

  test('with no path it checks the current directory', () =>
    inRepo({ 'info.yaml': good }, {}, async (dir) => {
      const r = cli(['check'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /✔ info\.yaml is valid/);
    }));

  test('with no entry anywhere it says what an entry is and how to make one', () =>
    withTempDir(async (dir) => {
      const r = cli(['check'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no entries found in \.\. An entry is a directory holding an `info\.yaml` whose `schema` is the spec's URL; `ifw init` writes one\./);
    }));

  test('a path that is not there is an error', () => {
    const r = cli(['check', 'nope/info.yaml']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ifw: not found: nope\/info\.yaml/);
  });

  test('several paths are checked, and one bad file fails the run', () =>
    inRepo({ 'a/info.yaml': good, 'b/info.yaml': minimalText({ id: ID, license: 'nope nope' }) }, {}, async (dir) => {
      const r = cli(['check', 'a', 'b'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /✔ a\/info\.yaml is valid/);
      assert.match(r.stdout, /✖ b\/info\.yaml: 1 error/);
    }));

  test('a directory checks every entry under it and its .ifw.yaml', () =>
    inRepo(
      {
        '.ifw.yaml': `schema: ${IFW_URL}\ndefaults:\n  license: MIT\n`,
        'cards/a/info.yaml': minimalText({ id: ID }),
      },
      { remote: 'git@github.com:example-owner/example-repo.git' },
      async (dir) => {
        const r = cli(['check', '--format', 'json'], dir);
        const kinds = JSON.parse(r.stdout).files.map((f: { kind: string }) => f.kind).sort();
        assert.deepEqual(kinds, ['defaults', 'entry']);
      },
    ));

  test('a .ifw.yaml can be named outright', () =>
    inRepo({ '.ifw.yaml': `schema: ${IFW_URL}\ndefaults:\n  license: MIT\n`, 'info.yaml': good }, {}, async (dir) => {
      const r = cli(['check', '.ifw.yaml'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /✔ \.ifw\.yaml is valid \(ifw v1\)/);
    }));

  test('a syntax error is reported against the file, with a position', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.yaml': `schema: ${CORE_URL}\nname: [oops\n` });
      const r = cli(['check', 'info.yaml'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /^\s+\d+:\d+\s+error\s+.+$/m);
    }));

  test('an info.yml is an entry as well', () =>
    inRepo({ 'info.yml': good }, {}, async (dir) => {
      const r = cli(['check'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /info\.yml is valid/);
    }));
});

describe('ifw check --strict', () => {
  const warns = minimalText({ id: ID, summary: 'The best oscillator.' });
  test('exits 0 on warnings without it, 1 with it', () =>
    inRepo({ 'info.yaml': warns }, {}, async (dir) => {
      assert.equal(cli(['check'], dir).status, 0);
      assert.equal(cli(['check', '--strict'], dir).status, 1);
    }));
  test('infos alone do not fail it', () =>
    inRepo({ 'info.yaml': good }, {}, async (dir) => {
      const r = cli(['check', '--strict'], dir);
      assert.equal(r.status, 0, r.stdout);
      assert.match(r.stdout, /with 2 info/);
    }));
});

describe('ifw check --resolved and --at', () => {
  const entry = (extra: Record<string, unknown> = {}) =>
    minimalText({ id: ID, versions: { '<2.0': { deprecated: true, summary: 'Old.' }, '>=2.0': { summary: 'Newer.' } }, ...extra });
  const files = { '.ifw.yaml': `schema: ${IFW_URL}\ndefaults:\n  license: GPL-3.0-only\n`, 'info.yaml': entry({ license: undefined }) };

  test('--resolved prints the entry as consumers see it, defaults applied, in spec field order', () =>
    inRepo(files, {}, async (dir) => {
      const r = cli(['check', '--resolved', '--at', '1.0'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /info\.yaml, resolved for 1\.0 \(versions\."<2\.0"\):/);
      const yaml = r.stdout.slice(r.stdout.indexOf('resolved for'));
      const body = parse(yaml.slice(yaml.indexOf('\n') + 1));
      assert.equal(body.license, 'GPL-3.0-only');
      assert.equal(body.summary, 'Old.');
      assert.equal(body.deprecated, true);
      assert.equal(body.versions, undefined);
      const keys = Object.keys(body);
      assert.ok(keys.indexOf('schema') < keys.indexOf('name') && keys.indexOf('name') < keys.indexOf('kind'));
    }));

  test('--at picks another version key', () =>
    inRepo(files, {}, async (dir) => {
      const r = cli(['check', '--resolved', '--at', '2.5'], dir);
      assert.match(r.stdout, /resolved for 2\.5 \(versions\.">=2\.0"\)/);
      assert.match(r.stdout, /summary: Newer\./);
    }));

  test('--at is reported in the JSON result', () =>
    inRepo(files, {}, async (dir) => {
      const file = JSON.parse(cli(['check', '--at', '1.0', '--format', 'json'], dir).stdout).files.find((f: { kind: string }) => f.kind === 'entry');
      assert.equal(file.version, '1.0');
      assert.equal(file.versionKey, '<2.0');
      assert.equal(file.resolved.summary, 'Old.');
    }));

  test('without --at, the newest tag is the version', () =>
    inRepo(files, { tag: ['v1.0', 'v2.1'] }, async (dir) => {
      const file = JSON.parse(cli(['check', '--format', 'json'], dir).stdout).files.find((f: { kind: string }) => f.kind === 'entry');
      assert.equal(file.version, '2.1');
      assert.equal(file.releasesFrom, 'tags');
    }));

  test('--resolved says nothing more about an entry consumers keep whole', () =>
    inRepo(files, {}, async (dir) => {
      const r = cli(['check', '--resolved'], dir);
      assert.doesNotMatch(r.stdout, /Consumers/);
    }));

  test('--resolved lists what consumers drop, and why they reject a file', () =>
    inRepo({ 'info.yaml': entry({ hosts: ['korg-nts-1', 'not-a-real-device'], media: [{ type: 'image', file: 'missing.png' }] }) }, {}, async (dir) => {
      const r = cli(['check', '--resolved'], dir);
      assert.match(r.stdout, /Consumers drop:\n.*hosts\[1\].*: `not-a-real-device` is not in the shared hardware lists/);
      assert.match(r.stdout, /media\[0\].*\(media\[0\]\.file\): no file at `missing\.png`/);
      assert.doesNotMatch(r.stdout, /reject/);
    }));

  test('--resolved says when consumers reject the file', () =>
    inRepo({ 'info.yaml': entry({ hosts: ['not-a-real-device'] }) }, {}, async (dir) => {
      const r = cli(['check', '--resolved'], dir);
      assert.match(r.stdout, /Consumers reject this file:\n.*the entry.*: firmware needs `hosts`/);
      assert.match(r.stdout, /Before rejecting it, consumers drop:\n.*hosts\[0\]/);
    }));

  test('--resolved with --format json adds nothing to the JSON (resolved is already in it)', () =>
    inRepo(files, {}, async (dir) => {
      const r = cli(['check', '--resolved', '--format', 'json'], dir);
      const file = JSON.parse(r.stdout).files.find((f: { kind: string }) => f.kind === 'entry');
      assert.equal(file.release, undefined);
    }));

  test('--resolved says when the author opted out of listings', () =>
    inRepo({ 'info.yaml': entry({ listing: 'none' }) }, {}, async (dir) => {
      const r = cli(['check', '--resolved'], dir);
      assert.match(r.stdout, /Consumers don't list this entry:.* it says `listing: none`/);
      assert.doesNotMatch(r.stdout, /reject|Consumers drop/);
    }));

  test('--resolved drops a release_asset for a hand-written version', () =>
    inRepo({ 'info.yaml': entry({ releases: [{ version: '1.0' }], artifacts: [{ release_asset: 'x-*.bin' }] }) }, {}, async (dir) => {
      const r = cli(['check', '--resolved'], dir);
      assert.match(r.stdout, /Consumers drop:\n.*artifacts\[0\].*has no release to match: `1\.0` is hand-written/);
    }));
});

describe('ifw schema', () => {
  const read = (path: string) => JSON.parse(readFileSync(`${REPO}schemas/${path}`, 'utf8'));
  test('prints the info schema by default', () => {
    const r = cli(['schema']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), read('info/v1.json'));
  });
  test('info, info.yaml', () => {
    assert.deepEqual(JSON.parse(cli(['schema', 'info']).stdout), read('info/v1.json'));
    assert.deepEqual(JSON.parse(cli(['schema', 'info.yaml']).stdout), read('info/v1.json'));
  });
  test('ifw, .ifw.yaml and defaults print the .ifw.yaml schema', () => {
    for (const name of ['ifw', '.ifw.yaml', 'defaults']) {
      const schema = JSON.parse(cli(['schema', name]).stdout);
      assert.deepEqual(schema, read('ifw/v1.json'), name);
      assert.equal(schema.$id, IFW_URL);
    }
  });
  test('a bundled extension, by namespace or plugin name', () => {
    for (const name of ['x-examplesite', 'examplesite']) {
      const schema = JSON.parse(cli(['schema', name]).stdout);
      assert.equal(schema.$id, 'https://example.org/schema/x-examplesite/v1.json', name);
    }
  });
  test('an unknown name lists what there is', () => {
    const r = cli(['schema', 'nope']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ifw: no schema called `nope`\. The spec's: info, ifw, hardware, mfr, dev, fam, plt\. Extensions ifw has: x-examplesite\./);
    assert.equal(r.stdout, '');
  });
});

describe('ifw guide', () => {
  test('prints the author guide', () => {
    const r = cli(['guide']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trimEnd(), readFileSync(`${PKG}guide/author-guide.md`, 'utf8').trimEnd());
    assert.match(r.stdout, /^# Writing an info\.yaml/);
  });
});

describe('ifw itself', () => {
  test('--version prints the package version', () => {
    const r = cli(['--version']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), JSON.parse(readFileSync(`${PKG}package.json`, 'utf8')).version);
  });
  test('--help lists the commands', () => {
    const out = cli(['--help']).stdout;
    for (const command of ['init', 'check', 'validate', 'fix', 'publish', 'schema', 'vocabulary', 'plugins', 'guide', 'skills']) {
      assert.match(out, new RegExp(`\\b${command}\\b`), command);
    }
  });
  test('no JSON format is left: init and check take YAML only', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { 'info.json': JSON.stringify({ schema: CORE_URL, name: 'x' }) });
      const r = cli(['check'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no entries found/);
    }));
});
