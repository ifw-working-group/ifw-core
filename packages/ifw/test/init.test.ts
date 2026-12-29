import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { LOGO } from '../src/lib/banner.js';
import { ID_PATTERN } from '../src/lib/identity.js';
import { CORE_URL, GITHUB_REMOTE, IFW_URL, cli, inRepo, makeRepo, withTempDir, writeTree } from './helpers.js';

const exists = (path: string) => access(path).then(() => true, () => false);
const read = (dir: string, name = 'info.yaml') => readFile(join(dir, name), 'utf8');

describe('ifw init --yes', () => {
  test('writes schema and a pinned id, and none of the fields the spec dropped', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--kind', 'firmware'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const data = parse(await read(dir));
      assert.equal(data.schema, CORE_URL);
      assert.match(data.id, ID_PATTERN);
      for (const gone of ['status', 'targets', 'runs_on', 'versions', 'audience', 'install_risk', 'compatibility', 'source']) {
        assert.equal(data[gone], undefined, gone);
      }
      assert.match(r.stdout, /Entry id ent_[0-9A-Z]{26}: newly minted, because there is no forge remote yet/);
    }));

  test('writes YAML only: info.yaml, never JSON', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes'], dir);
      assert.equal(await exists(join(dir, 'info.yaml')), true);
      assert.equal(await exists(join(dir, 'info.json')), false);
    }));

  test('starts with the editor schema comment and marks the id as permanent', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes'], dir);
      const text = await read(dir);
      assert.ok(text.startsWith(`# yaml-language-server: $schema=${CORE_URL}\nschema: ${CORE_URL}\nid: ent_`));
      assert.match(text, /^id: ent_\S+ {2}# permanent; never edit$/m);
    }));

  test('exits 0 with TODOs left, says it is not finished, and check then exits 1', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes'], dir);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /info\.yaml is not finished: it does not validate yet/);
      assert.match(r.stdout, /Next steps:/);
      assert.match(await read(dir), /# TODO: set to firmware or tool/);
      const checked = cli(['check'], dir);
      assert.equal(checked.status, 1);
      assert.match(checked.stdout, /kind: must be one of: firmware, tool/);
    }));

  for (const [tag, now] of [['v1.2.0', ' (now 1.2.0)'], ['v2.0.0-beta.1', '']] as const) {
    test(`says what the recommended version is by default, with the tag ${tag}`, () =>
      withTempDir(async (dir) => {
        await makeRepo(dir, { files: { 'README.md': '# Looper\n' }, tag });
        cli(['init', '--yes'], dir);
        assert.ok((await read(dir)).includes(`The recommended version is the newest release\n# that isn't a pre-release${now};\n`));
      }));
  }

  test('a firmware entry lists hosts as a TODO, and filling it in makes it valid', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes', '--kind', 'firmware'], dir);
      const text = await read(dir);
      assert.match(text, /^hosts: \[\] {2}# TODO: .*korg-nts-1/m);
      assert.ok(!/^targets:/m.test(text));
      await writeFile(
        join(dir, 'info.yaml'),
        text.replace(/^hosts: \[\].*$/m, 'hosts: [korg-nts-1]').replace(/^summary: "".*$/m, 'summary: Adds a test oscillator.').replace(/^ {2}- name: "".*$/m, '  - name: Test Author').replace(/^# firmware_type: .*$/m, 'firmware_type: app'),
      );
      const r = cli(['check'], dir);
      assert.equal(r.status, 0, r.stdout);
    }));

  test('in a directory that does not exist yet, inherits .ifw.yaml defaults and asks for release_tags in a monorepo', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, {
        files: {
          '.ifw.yaml': `schema: ${IFW_URL}\ndefaults:\n  kind: firmware\n  license: MIT\n  authors: [{ name: A }]\n  hosts: [music-thing-workshop-computer]\n`,
          'cards/reverb/info.yaml': `schema: ${CORE_URL}\nname: Reverb\nsummary: A reverb.\nrelease_tags: "reverb-v*"\n`,
        },
      });
      const r = cli(['init', '--yes', 'cards/looper'], dir);
      assert.equal(r.status, 0, r.stderr);
      const text = await readFile(join(dir, 'cards/looper/info.yaml'), 'utf8');
      const data = parse(text);
      assert.equal(data.kind, undefined);
      assert.equal(data.license, undefined);
      assert.equal(data.hosts, undefined);
      assert.match(text, /^# release_tags: "looper-v\*"/m);
    }));

  test('reads name, summary and license from package.json, and does not write source', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'thing', description: 'Does a thing.', license: 'MIT' }));
      const r = cli(['init', '--yes'], dir);
      assert.match(r.stdout, /name: thing\s+\(from package\.json\)/);
      const data = parse(await read(dir));
      assert.equal(data.name, 'thing');
      assert.equal(data.summary, 'Does a thing.');
      assert.equal(data.license, 'MIT');
      assert.equal(data.source, undefined);
    }));

  test('a repository with a GitHub remote does not make init ask the forge (IFW_OFFLINE)', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: GITHUB_REMOTE });
      const r = cli(['init', '--yes'], dir);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /repository: https:\/\/github\.com\/example-owner\/example-repo/);
      assert.match(r.stdout, /newly minted, because running offline/);
    }));

  test('--kind tool: works_with is the TODO, hosts is a hint, and tool_role and runtime are hints', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes', '--kind', 'tool'], dir);
      const text = await read(dir);
      assert.match(text, /^works_with: \[\] {2}# TODO: .*\{ device: <slug> \}/m);
      assert.match(text, /^# hosts: \[\] {2}# only boards the tool itself runs on as firmware/m);
      assert.match(text, /^# tool_role: \[editor \| librarian/m);
      assert.match(text, /^# runtime: \[browser \| desktop/m);
      assert.ok(!/firmware_type/.test(text.replace(/More you can add.*/, '')));
    }));

  test('--kind firmware leaves firmware_type as a hint', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes', '--kind', 'firmware'], dir);
      assert.match(await read(dir), /^kind: firmware\n[\s\S]*^# firmware_type: [a-z-]+ \|/m);
    }));

  test('an unknown --kind is an error and writes nothing', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--kind', 'hardware'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /--kind must be one of: firmware, tool/);
      assert.equal(await exists(join(dir, 'info.yaml')), false);
    }));

  test('without --yes and without a terminal it explains', () =>
    withTempDir(async (dir) => {
      const r = cli(['init'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no terminal to ask questions in\. Pass --yes/);
      assert.equal(await exists(join(dir, 'info.yaml')), false);
    }));

  test('refuses to overwrite info.yaml or info.yml, and --force does', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'info.yaml'), 'name: mine\n');
      const refused = cli(['init', '--yes'], dir);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /already exists/);
      assert.equal(await read(dir), 'name: mine\n');
      const forced = cli(['init', '--yes', '--force'], dir);
      assert.equal(forced.status, 0, forced.stderr);
      assert.match(await read(dir), /^schema: /m);
    }));

  test('an existing info.yml also blocks it, and --force then warns that both exist', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'info.yml'), 'name: mine\n');
      assert.equal(cli(['init', '--yes'], dir).status, 1);
      const forced = cli(['init', '--yes', '--force'], dir);
      assert.match(forced.stdout, /Note: info\.yml is also in this directory\. Keep only one\./);
    }));

  test('writes into a directory given on the command line, creating it', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', 'nested/project'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(await exists(join(dir, 'nested/project/info.yaml')), true);
    }));
});

describe('ifw init with a .ifw.yaml above', () => {
  const defaults = `schema: ${IFW_URL}\ndefaults:\n  kind: firmware\n  authors: [{ name: Jane Doe }]\n  license: MIT\n  hosts: [music-thing-workshop-computer]\n  firmware_type: app\n`;

  test('fields the defaults set are left out of the new file, and the file says so', () =>
    inRepo({ '.ifw.yaml': defaults, 'cards/looper/.keep': '' }, {}, async (dir) => {
      const r = cli(['init', '--yes', 'cards/looper'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /From \.ifw\.yaml defaults: .*kind.*license/);
      const text = await read(dir, 'cards/looper/info.yaml');
      for (const field of ['kind', 'authors', 'license', 'hosts', 'firmware_type']) assert.ok(!new RegExp(`^${field}:`, 'm').test(text), field);
      assert.match(text, /# From \.ifw\.yaml defaults, so not repeated here: /);
      assert.match(text, /^name: /m);
      assert.match(text, /^summary: ""/m);
    }));

  test('the defaults make the new entry valid once the summary is filled in', () =>
    inRepo({ '.ifw.yaml': defaults, 'looper/.keep': '' }, {}, async (dir) => {
      cli(['init', '--yes', 'looper'], dir);
      const file = join(dir, 'looper/info.yaml');
      await writeFile(file, (await readFile(file, 'utf8')).replace(/^summary: "".*$/m, 'summary: Records loops.'));
      const r = cli(['check', 'looper'], dir);
      assert.equal(r.status, 0, r.stdout);
      assert.match(r.stdout, /info\.yaml is valid/);
    }));
});

describe('ifw init in a monorepo', () => {
  test('a second entry gets a release_tags TODO, a first one does not', () =>
    inRepo({ 'a/info.yaml': `schema: ${CORE_URL}\n`, 'b/.keep': '' }, {}, async (dir) => {
      const second = cli(['init', '--yes', 'b'], dir);
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.match(await read(dir, 'b/info.yaml'), /^# release_tags: "b-v\*" {2}# TODO: this repo has other entries/m);
    }));

  test('a lone entry has no release_tags line', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes'], dir);
      assert.ok(!/^# release_tags:/m.test(await read(dir)));
    }));
});

describe('ifw init --for', () => {
  test('adds a commented stub built from the plugin schema', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--for', 'examplesite'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const text = await read(dir);
      assert.match(text, /^# Example Site \(illustrative site\): optional\./m);
      assert.match(text, /^# x-examplesite:$/m);
      assert.match(text, /^#   schema: https:\/\/example\.org\/schema\/x-examplesite\/v1\.json {2}# marks the block as a public extension/m);
      assert.match(text, /^#   # One of: experimental, beta, stable\.$/m);
      assert.match(text, /^#   maturity:$/m);
      assert.match(text, /^#   slug:$/m);
    }));

  test('the stub is all comments, so the file parses the same as without it', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes', '--for', 'examplesite'], dir);
      const text = await read(dir);
      const stub = text.indexOf('# Example Site (illustrative site)');
      assert.ok(stub > 0);
      assert.deepEqual(parse(text), parse(text.slice(0, stub)));
      assert.equal(parse(text)['x-examplesite'], undefined);
    }));

  test('the flag may be repeated or comma-separated, and a repeat adds one stub', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--for', 'examplesite', '--for=examplesite,examplesite'], dir);
      assert.equal(r.status, 0, r.stderr);
      assert.equal((await read(dir)).match(/^# x-examplesite:$/gm)?.length, 1);
    }));

  test('an unknown site fails and writes nothing', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes', '--for', 'nowhere'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /unknown site `nowhere`\. Known: examplesite/);
      assert.equal(await exists(join(dir, 'info.yaml')), false);
    }));

  test('the next steps name the first site that can be asked', () =>
    withTempDir(async (dir) => {
      assert.match(cli(['init', '--yes', '--for', 'examplesite'], dir).stdout, /ifw publish examplesite {3}asks one site directly/);
      assert.match(cli(['init', '--yes', '--force'], dir).stdout, /ifw publish <site> {3}asks one site directly/);
    }));

  test('uncommenting a stub produces a block that checks clean', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes', '--kind', 'firmware', '--for', 'examplesite'], dir);
      let text = await read(dir);
      text = text
        .replace(/^hosts: \[\].*$/m, 'hosts: [korg-nts-1]')
        .replace(/^summary: "".*$/m, 'summary: Adds a test oscillator.')
        .replace(/^ {2}- name: "".*$/m, '  - name: Test Author')
        .replace(/^# firmware_type: .*$/m, 'firmware_type: app')
        .replace(/^# x-examplesite:$/m, 'x-examplesite:')
        .replace(/^#   schema: (\S+).*$/m, '  schema: $1')
        .replace(/^#   maturity:$/m, '  maturity: beta')
        .replace(/^#   slug:$/m, '  slug: my-fw');
      await writeFile(join(dir, 'info.yaml'), text);
      const r = cli(['check', '--format', 'json'], dir);
      const out = JSON.parse(r.stdout);
      assert.equal(out.valid, true, r.stdout);
      assert.deepEqual(out.files[0].extensions.map((e: { namespace: string; status: string }) => [e.namespace, e.status]), [['x-examplesite', 'checked']]);
    }));
});

describe('ifw init --skills', () => {
  test('--skills installs the agent skill', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { '.claude/keep': '' });
      const r = cli(['init', '--yes', '--skills'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(await exists(join(dir, '.claude/skills/ifw/SKILL.md')), true);
      assert.match(r.stdout, /skill claude: created/);
    }));

  test('--yes alone installs nothing', () =>
    withTempDir(async (dir) => {
      cli(['init', '--yes'], dir);
      assert.equal(await exists(join(dir, '.claude')), false);
    }));

  test('--no-skills installs nothing', () =>
    withTempDir(async (dir) => {
      await writeTree(dir, { '.claude/keep': '' });
      cli(['init', '--yes', '--no-skills'], dir);
      assert.equal(await exists(join(dir, '.claude/skills')), false);
    }));
});

describe('ifw init logo', () => {
  test('is nine lines that fit a narrow terminal, with no trailing spaces', () => {
    const lines = LOGO.split('\n');
    assert.equal(lines.length, 9);
    for (const line of lines) {
      assert.ok([...line].length <= 40, line);
      assert.equal(line, line.trimEnd());
    }
  });

  test('is shown only when init asks questions, not with --yes', () =>
    withTempDir(async (dir) => {
      const r = cli(['init', '--yes'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(r.stdout.includes(LOGO.split('\n')[0]!), false);
    }));
});
