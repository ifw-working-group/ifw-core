import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFile, chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { stringify } from 'yaml';
import { collectProvenance, fetchProblems } from '../src/commands/publish.js';
import { parseInfo } from '../src/lib/document.js';
import { computeId, parseForge } from '../src/lib/identity.js';
import { buildPointer, PUBLISHERS, type Provenance, type PublishContext } from '../src/publishers/index.js';
import { asksFor, buildIssue } from '../src/publishers/github-issue.js';
import { mockPublisher } from '../src/publishers/mock.js';
import { CORE_URL, GITHUB_REMOTE, cli, makeRepo, minimal, withTempDir, writeTree } from './helpers.js';

const ID = 'ent_5VRP0NJCM9QH9P6XS69T92HEC4';
const REMOTE = GITHUB_REMOTE;
const entry = (extra: Record<string, unknown> = {}) => stringify({ ...minimal(), id: ID, ...extra });

/** A committed, "pushed" repository (the remote state is faked) holding info.yaml. */
async function pushedRepo(dir: string, extra: Record<string, unknown> = {}, path = 'info.yaml') {
  await makeRepo(dir, { remote: REMOTE, pushed: true, files: { [path]: entry(extra) } });
}

const head = (dir: string) => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout.trim();

function provenance(extra: Partial<Provenance> = {}): Provenance {
  const repo = 'https://github.com/example-owner/example-repo';
  return { repo, forge: parseForge(repo), ref: 'abc123', branch: 'main', path: 'info.yaml', state: 'committed', pushed: true, ...extra };
}

function context(data: Record<string, unknown>, extra: Partial<PublishContext> = {}): PublishContext {
  return { doc: parseInfo('info.yaml', ''), data, provenance: provenance(), dryRun: false, yes: false, ...extra };
}

describe('buildPointer', () => {
  test('is the schema, repository, path, commit and id, and nothing else', () => {
    const pointer = buildPointer(context({ id: ID, name: 'Secret', summary: 'Also secret', license: 'MIT' }));
    assert.deepEqual(pointer, {
      schema: CORE_URL,
      repo: 'https://github.com/example-owner/example-repo',
      path: 'info.yaml',
      ref: 'abc123',
      id: ID,
    });
  });

  test('an unpinned id and an unknown commit are null', () => {
    const pointer = buildPointer(context({}, { provenance: provenance({ ref: undefined }) }));
    assert.equal(pointer.id, null);
    assert.equal(pointer.ref, null);
  });

  test('no remote is an empty repo string', () =>
    assert.equal(buildPointer(context({}, { provenance: provenance({ repo: undefined }) })).repo, ''));
});

describe('buildIssue', () => {
  const config = { repo: 'philmillman/altstrument', labels: ['new entry'], title_prefix: '[New]: ' };

  test('title, labels and repository come from the plugin config', () => {
    const issue = buildIssue(context({ name: 'Example', kind: 'firmware', hosts: ['korg-nts-1'] }), config);
    assert.equal(issue.title, '[New]: Example');
    assert.deepEqual(issue.labels, ['new entry']);
    assert.equal(issue.repo, 'philmillman/altstrument');
  });

  test('the body is a pointer: repository, file at a commit, id, and a triage line', () => {
    const { body } = buildIssue(context({ id: ID, name: 'Example', kind: 'firmware', hosts: ['korg-nts-1', { device: 'daisy-seed' }], works_with: [{ device: 'daisy-seed' }] }), config);
    assert.match(body, /### Source repository or release page\n\nhttps:\/\/github\.com\/example-owner\/example-repo/);
    assert.match(body, /`info\.yaml` at commit `abc123` https:\/\/github\.com\/example-owner\/example-repo\/blob\/abc123\/info\.yaml/);
    assert.ok(body.includes(`Schema: ${CORE_URL}`));
    assert.ok(body.includes(`\`${ID}\``));
    assert.match(body, /Example \(firmware\), for korg-nts-1, daisy-seed/);
    assert.match(body, /This is a pointer, not the listing/);
  });

  test('does not copy the summary, license or description into the body', () => {
    const { body } = buildIssue(
      context({ name: 'Example', summary: 'UNIQUE-SUMMARY-TEXT', description: 'UNIQUE-DESC', license: 'GPL-3.0-only', authors: [{ name: 'UNIQUE-AUTHOR' }] }),
      config,
    );
    for (const text of ['UNIQUE-SUMMARY-TEXT', 'UNIQUE-DESC', 'GPL-3.0-only', 'UNIQUE-AUTHOR']) assert.ok(!body.includes(text), text);
  });

  test('says when the id is not pinned', () =>
    assert.match(buildIssue(context({ name: 'E' }), config).body, /Not pinned in the file/));

  test('gives the computed id of a file that pins none, and says so', () =>
    assert.match(buildIssue(context({ name: 'E' }, { computedId: ID }), config).body, new RegExp(`\`${ID}\` \\(not pinned in the file`)));

  test('falls back to Untitled and an unset kind', () => {
    const issue = buildIssue(context({}), { repo: 'a/b' });
    assert.equal(issue.title, 'Untitled');
    assert.match(issue.body, /Untitled \(kind not set\)/);
  });

  test('a repository that is not on GitHub gets no blob link', () => {
    const repo = 'https://gitlab.com/o/r';
    const { body } = buildIssue(context({ name: 'E' }, { provenance: provenance({ repo, forge: parseForge(repo) }) }), config);
    assert.ok(!body.includes('/blob/'));
  });
});

describe('the mock publisher', () => {
  test('prints the pointer and sends nothing', async () => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => void lines.push(args.join(' '));
    try {
      const outcome = await mockPublisher.publish(context({ id: ID }, { plugin: { name: 'examplesite', title: 'Rackears', dir: '', source: { kind: 'bundled' } } }));
      assert.equal(outcome.status, 'not-sent');
      assert.match(outcome.message, /Nothing was sent: Rackears has no request endpoint yet/);
    } finally {
      console.log = log;
    }
    const printed = JSON.parse(lines.join('\n'));
    assert.deepEqual(Object.keys(printed), ['site', 'schema', 'repo', 'path', 'ref', 'id']);
    assert.equal(printed.site, 'examplesite');
  });

  test('is registered, and so is github-issue', () => {
    assert.ok(PUBLISHERS.mock);
    assert.ok(PUBLISHERS['github-issue']);
  });
});

describe('fetchProblems', () => {
  test('a pushed, committed file with a remote has none', () => assert.deepEqual(fetchProblems(provenance()), []));
  test('not a repository', () => assert.match(fetchProblems(provenance({ state: 'no-repo' }))[0]!, /not a git repository/));
  test('no remote', () => assert.ok(fetchProblems(provenance({ repo: undefined })).some((p) => /no `origin` remote/.test(p))));
  test('untracked', () => assert.ok(fetchProblems(provenance({ state: 'untracked' })).some((p) => /is not committed/.test(p))));
  test('modified', () => assert.ok(fetchProblems(provenance({ state: 'modified' })).some((p) => /uncommitted changes/.test(p))));
  test('not pushed', () => assert.ok(fetchProblems(provenance({ pushed: false })).some((p) => /not on a remote branch/.test(p))));
});

describe('collectProvenance', () => {
  test('reads the repository, commit and path of a pushed file', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir, {}, 'sub/info.yaml');
      const p = collectProvenance(join(dir, 'sub/info.yaml'));
      assert.equal(p.repo, 'https://github.com/example-owner/example-repo');
      assert.equal(p.forge?.kind, 'github');
      assert.equal(p.path, 'sub/info.yaml');
      assert.equal(p.ref, head(dir));
      assert.equal(p.branch, 'main');
      assert.equal(p.state, 'committed');
      assert.equal(p.pushed, true);
      assert.deepEqual(fetchProblems(p), []);
    }));

  test('never carries credentials from the remote into the pointer', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: 'https://jane:ghp_secret@github.com/example-owner/example-repo.git', files: { 'info.yaml': entry() } });
      const p = collectProvenance(join(dir, 'info.yaml'));
      assert.equal(p.repo, 'https://github.com/example-owner/example-repo');
      assert.equal(p.forge?.path, 'example-owner/example-repo');
    }));

  test('sees an unpushed commit, an edit and an untracked file', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, files: { 'info.yaml': entry() } });
      assert.equal(collectProvenance(join(dir, 'info.yaml')).pushed, false);
      spawnSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: dir });
      await appendFile(join(dir, 'info.yaml'), '# edit\n');
      assert.equal(collectProvenance(join(dir, 'info.yaml')).state, 'modified');
      await writeFile(join(dir, 'new.yaml'), 'a: 1\n');
      assert.equal(collectProvenance(join(dir, 'new.yaml')).state, 'untracked');
    }));

  test('outside a repository the state is no-repo', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'info.yaml'), entry());
      assert.equal(collectProvenance(join(dir, 'info.yaml')).state, 'no-repo');
    }));
});

describe('ifw publish: refusals (nothing can reach the network)', () => {
  test('an unknown site lists the ones ifw can ask', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      const r = cli(['publish', 'nonesuch'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /unknown site `nonesuch`. Sites ifw can ask: examplesite/);
    }));

  test('no metadata file here', () =>
    withTempDir(async (dir) => {
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /no entries in this repo\. Run `ifw init` first/);
    }));

  test('an invalid file is not published, even with --dry-run', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'info.yaml': 'name: only\n' } });
      for (const extra of [[], ['--dry-run']]) {
        const r = cli(['publish', 'examplesite', ...extra], dir);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /Not published: fix the errors above first/);
        assert.ok(!r.stdout.includes('"repo"'));
      }
    }));

  test('draft: true is not published, even with --dry-run', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir, { draft: true });
      for (const extra of [[], ['--dry-run']]) {
        const r = cli(['publish', 'examplesite', ...extra], dir);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /`draft: true`/);
      }
    }));

  test('listing: none is not published, even with --dry-run', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir, { listing: 'none' });
      for (const extra of [[], ['--dry-run']]) {
        const r = cli(['publish', 'examplesite', ...extra], dir);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /`listing: none`, which asks every site not to list it/);
      }
    }));

  test('an uncommitted file is refused', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'README.md': 'x' } });
      await writeFile(join(dir, 'info.yaml'), entry());
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /info\.yaml is not committed/);
      assert.match(r.stderr, /Not published: what gets published is a pointer/);
    }));

  test('a file with uncommitted changes is refused', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      await appendFile(join(dir, 'info.yaml'), '# edit\n');
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /uncommitted changes/);
    }));

  test('a commit that is not pushed is refused', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, files: { 'info.yaml': entry() } });
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /not on a remote branch yet/);
    }));

  test('no remote is refused', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { files: { 'info.yaml': entry() } });
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /no `origin` remote/);
    }));

  test('not a git repository is refused', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'info.yaml'), entry());
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /not a git repository/);
    }));

  test('--dry-run only warns about the same problems and exits 0', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { files: { 'info.yaml': entry() } });
      const r = cli(['publish', 'examplesite', '--dry-run'], dir);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /warning\s+there is no `origin` remote/);
    }));
});

describe('ifw publish examplesite (mock)', () => {
  test('prints the pointer for a pushed repository and exits 0', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      const r = cli(['publish', 'examplesite'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Nothing was sent/);
      const start = r.stdout.indexOf('{');
      const pointer = JSON.parse(r.stdout.slice(start, r.stdout.indexOf('}', start) + 1));
      assert.deepEqual(pointer, {
        site: 'examplesite',
        schema: CORE_URL,
        repo: 'https://github.com/example-owner/example-repo',
        path: 'info.yaml',
        ref: head(dir),
        id: ID,
      });
    }));

  test('never prints the contents of the file', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir, { summary: 'A distinctive summary sentence.', description: 'A distinctive description.' });
      const out = cli(['publish', 'examplesite'], dir).stdout;
      const after = out.slice(out.indexOf('Nothing') > -1 ? out.indexOf('{') : 0);
      assert.ok(!after.includes('distinctive'), after);
    }));

  test('a file in a subfolder gives its path in the repository', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir, {}, 'cards/one/info.yaml');
      const r = cli(['publish', 'examplesite', '--file', 'cards/one/info.yaml'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /"path": "cards\/one\/info\.yaml"/);
    }));

  test('--file naming a file that is not there is an error', () =>
    withTempDir(async (dir) => {
      const r = cli(['publish', 'examplesite', '--file', 'nope.yaml'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /file not found: nope\.yaml/);
    }));
});

describe('ifw publish with no site (GitHub topic)', () => {
  test('--dry-run says what it would do and changes nothing', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      const r = cli(['publish', '--dry-run'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Topic `instrument-firmware` on github\.com\/example-owner\/example-repo/);
      assert.match(r.stdout, /Dry run: nothing was changed/);
    }));

  test('without a terminal and without --yes it refuses before touching gh', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      const r = cli(['publish'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /there is no terminal to confirm on/);
      assert.match(r.stdout, /Pass --yes/);
    }));

  test('a repository that is not on GitHub is pointed at `ifw publish <site>`', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: 'https://codeberg.org/o/r.git', pushed: true, files: { 'info.yaml': entry() } });
      const r = cli(['publish'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /crawlers only search GitHub for now, and this repository is on codeberg\.org/);
    }));
});

/** A plugin that asks a site by GitHub issue. `gh` is never reached: dry runs and no-terminal refusals come first. */
const ISSUE_PLUGIN = {
  'plugin/plugin.json': JSON.stringify({
    name: 'issuesite',
    title: 'Issue Site',
    publish: { type: 'github-issue', repo: 'example-org/issue-site', labels: ['new entry'], title_prefix: '[New]: ' },
  }),
};

describe('ifw publish <site> by GitHub issue (a plugin on IFW_PLUGIN_PATH)', () => {
  const env = (dir: string) => ({ IFW_PLUGIN_PATH: `${dir}/plugin` });
  test('--dry-run prints the issue and sends nothing', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      await writeTree(dir, ISSUE_PLUGIN);
      const r = cli(['publish', 'issuesite', '--dry-run'], dir, env(dir));
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /issue for example-org\/issue-site/);
      assert.match(r.stdout, /Title:\s+\[New\]: Test Project/);
      assert.match(r.stdout, /Labels:\s+new entry/);
      assert.match(r.stdout, new RegExp(`\`${ID}\``));
      assert.match(r.stdout, /Dry run: nothing was sent/);
    }));

  test('without a terminal and without --yes it refuses before touching gh', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      await writeTree(dir, ISSUE_PLUGIN);
      const r = cli(['publish', 'issuesite'], dir, env(dir));
      assert.equal(r.status, 1);
      assert.match(r.stdout, /Not sent: this opens a public issue on example-org\/issue-site and there is no terminal/);
    }));

  test('IFW_GITHUB_REPO redirects the repository (for trying it on your own)', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir);
      await writeTree(dir, ISSUE_PLUGIN);
      const r = cli(['publish', 'issuesite', '--dry-run'], dir, { ...env(dir), IFW_GITHUB_REPO: 'me/sandbox' });
      assert.match(r.stdout, /issue for me\/sandbox/);
    }));

  test('a monorepo entry in a subfolder is published by its own path', () =>
    withTempDir(async (dir) => {
      await pushedRepo(dir, {}, 'releases/one/info.yaml');
      await writeTree(dir, ISSUE_PLUGIN);
      const r = cli(['publish', 'issuesite', '--dry-run', '--file', 'releases/one/info.yaml'], dir, env(dir));
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /`releases\/one\/info\.yaml` at commit/);
    }));
});

describe('asksFor', () => {
  const issueFor = (path: string, id?: string) => buildIssue(context({ name: 'E', id }, { provenance: provenance({ path }) }), { repo: 'a/b' }).body;
  const pointer = { id: ID, repo: 'https://github.com/example-owner/example-repo', path: 'a/info.yaml' };

  test('the same id, wherever the file is now', () => assert.ok(asksFor(issueFor('old/info.yaml', ID), pointer)));
  test('the same file, in an issue without an id', () => assert.ok(asksFor(issueFor('a/info.yaml'), pointer)));
  test('the same file, pasted with CRLF', () => assert.ok(asksFor(issueFor('a/info.yaml').replace(/\n/g, '\r\n'), pointer)));
  test('not another file in the repository', () => assert.ok(!asksFor(issueFor('b/info.yaml'), pointer)));
  test('not the same path in another repository', () =>
    assert.ok(!asksFor(issueFor('a/info.yaml'), { ...pointer, repo: 'https://github.com/example-owner/example-repo-2' })));
  test('not an issue that only mentions the repository', () => assert.ok(!asksFor(`Please list ${pointer.repo}`, pointer)));
});

/**
 * Sends for real, to a stand-in `gh` first on PATH: it answers from issues.json, gives
 * the repository id 4242, and adds what `issue create` sends to created.jsonl.
 */
describe('ifw publish <site> --yes, one request per entry', () => {
  const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const at = (name) => args[args.indexOf(name) + 1];
if (args[0] === 'api') console.log('4242');
else if (args[1] === 'list') {
  const term = at('--search').split('"')[1];
  console.log(JSON.stringify(JSON.parse(fs.readFileSync(process.env.FAKE_GH_DIR + '/issues.json', 'utf8')).filter((i) => i.body.includes(term))));
} else if (args[1] === 'create') {
  fs.appendFileSync(process.env.FAKE_GH_DIR + '/created.jsonl', JSON.stringify({ title: at('--title'), body: fs.readFileSync(0, 'utf8') }) + '\\n');
  console.log('https://github.com/example-org/issue-site/issues/2');
}
`;
  const A = 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C';

  /** Publishes b/info.yaml from a repo that also holds a/info.yaml, with these issues open. */
  async function publishB(dir: string, idB: string | undefined, open: { title: string; body: string }[]) {
    await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry({ id: A }), 'b/info.yaml': entry({ name: 'Second', id: idB }) } });
    await writeTree(dir, { ...ISSUE_PLUGIN, 'fake/gh': FAKE_GH, 'fake/issues.json': JSON.stringify(open.map((i) => ({ url: 'https://github.com/example-org/issue-site/issues/1', ...i }))) });
    await chmod(join(dir, 'fake/gh'), 0o755);
    const r = cli(['publish', 'issuesite', '--yes', '--file', 'b/info.yaml'], dir, {
      IFW_PLUGIN_PATH: `${dir}/plugin`,
      FAKE_GH_DIR: `${dir}/fake`,
      PATH: `${dir}/fake:${process.env.PATH}`,
    });
    const created = await readFile(join(dir, 'fake/created.jsonl'), 'utf8').catch(() => '');
    return { ...r, created: created.split('\n').filter(Boolean).map((line) => JSON.parse(line) as { title: string; body: string }) };
  }
  const request = (path: string, id?: string, computedId?: string) => ({
    title: `[New]: ${path}`,
    body: buildIssue(context({ name: 'E', id }, { computedId, provenance: provenance({ path }) }), { repo: 'a/b' }).body,
  });

  test('is sent while another entry of the same repository has an open issue', () =>
    withTempDir(async (dir) => {
      const r = await publishB(dir, ID, [request('a/info.yaml', A)]);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(r.created.length, 1);
      assert.equal(r.created[0]!.title, '[New]: Second');
    }));

  test('is not sent twice for the same entry', () =>
    withTempDir(async (dir) => {
      const r = await publishB(dir, ID, [request('a/info.yaml', A), request('b/info.yaml', ID)]);
      assert.equal(r.status, 1);
      assert.match(r.stdout, /already asks for b\/info\.yaml in .*"\[New\]: b\/info\.yaml"/);
      assert.equal(r.created.length, 0);
    }));

  test('an unpinned id is computed from the repository and folder, sent, and found again', () =>
    withTempDir(async (dir) => {
      const computed = computeId('github.com', '4242', 'b');
      const r = await publishB(dir, undefined, [request('a/info.yaml', A)]);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.created[0]!.body.includes(`\`${computed}\``));
      assert.ok(asksFor(r.created[0]!.body, { id: computed, repo: '', path: '' }));
    }));

  test('an issue from an older ifw, with no id in it, still counts', () =>
    withTempDir(async (dir) => {
      const r = await publishB(dir, undefined, [request('b/info.yaml')]);
      assert.equal(r.status, 1);
      assert.equal(r.created.length, 0);
    }));
});

describe('ifw publish in a monorepo', () => {
  const second = entry({ name: 'Second', id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C' });
  test('a site needs --file, or to be run in the entry\'s folder', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry(), 'b/info.yaml': second } });
      const r = cli(['publish', 'examplesite', '--dry-run'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /this repo has 2 entries; pass --file with the one to ask examplesite about/);
    }));
  test('run inside the entry\'s folder it publishes that entry', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry(), 'b/info.yaml': second } });
      const r = cli(['publish', 'examplesite'], `${dir}/b`);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /"path": "b\/info\.yaml"/);
      assert.match(r.stdout, /"id": "ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C"/);
    }));
  test('the topic checks every entry: one invalid entry stops it', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry(), 'b/info.yaml': entry({ id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C', license: 'nope nope' }) } });
      const r = cli(['publish', '--dry-run'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Not published: fix the errors above first/);
    }));
  test('with some entries draft, the topic still goes ahead for the rest', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry({ draft: true }), 'b/info.yaml': second } });
      const r = cli(['publish', '--dry-run'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Dry run: nothing was changed/);
    }));
  test('an entry with listing: none is left out; the topic still goes ahead for the rest', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry({ listing: 'none' }), 'b/info.yaml': second } });
      const r = cli(['publish', '--dry-run'], dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /Dry run: nothing was changed/);
    }));
  test('with every entry listing: none, nothing is published', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry({ listing: 'none' }), 'b/info.yaml': entry({ listing: 'none', id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C' }) } });
      const r = cli(['publish', '--dry-run'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /every entry says `listing: none`/);
    }));
  test('with every entry draft, nothing is published', () =>
    withTempDir(async (dir) => {
      await makeRepo(dir, { remote: REMOTE, pushed: true, files: { 'a/info.yaml': entry({ draft: true }), 'b/info.yaml': entry({ draft: true, id: 'ent_01JDXK8Q2V7N3R5T6Y8Z9A0B1C' }) } });
      const r = cli(['publish', '--dry-run'], dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /every entry says `draft: true`/);
    }));
});
