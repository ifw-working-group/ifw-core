import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { check, checkText, errors, infos, messages, minimal, warnings, CORE_URL, IFW_URL } from './helpers.js';

const only = (r: { diagnostics: { message: string }[] }, pattern: RegExp) => r.diagnostics.filter((d) => pattern.test(d.message));

describe('a minimal entry', () => {
  test('has no errors and no warnings', async () => {
    const r = await check(minimal());
    assert.deepEqual(errors(r), []);
    assert.deepEqual(warnings(r), []);
    assert.equal(r.valid, true);
    assert.equal(r.kind, 'entry');
    assert.equal(r.schemaVersion, 'v1');
    assert.equal(r.schema, CORE_URL);
  });
  test('says what is missing for sites, as infos', async () => {
    const r = await check(minimal());
    const text = infos(r).map((d) => d.message).join('\n');
    assert.match(text, /no `id`: `ifw fix` pins one/);
    assert.match(text, /no `artifacts`/);
    assert.match(text, /no `install` facts/);
  });
  test('the no-id info is fixable', async () => {
    const r = await check(minimal());
    assert.ok(infos(r).find((d) => /no `id`/.test(d.message))?.fixable);
  });
  test('a pinned id silences it', async () => {
    const r = await check({ ...minimal(), id: 'ent_5VRP0NJCM9QH9P6XS69T92HEC4' });
    assert.deepEqual(only(r, /no `id`/), []);
  });
  test('the entry is returned resolved, with no version', async () => {
    const r = await check(minimal());
    assert.equal(r.resolved?.name, 'Test Project');
    assert.equal(r.version, undefined);
  });
});

describe('required fields', () => {
  for (const field of ['name', 'kind', 'summary', 'authors', 'license']) {
    test(`missing ${field} is an error`, async () => {
      const data = minimal();
      delete data[field];
      const r = await check(data);
      assert.equal(r.valid, false);
      assert.ok(errors(r).some((d) => d.message === `missing required field \`${field}\``), messages(r));
    });
  }
  test('missing schema is an error and fixable', async () => {
    const data = minimal();
    delete data.schema;
    const r = await check(data);
    const d = errors(r).find((e) => /`schema`/.test(e.message));
    assert.ok(d?.fixable);
  });
  test('firmware needs hosts', async () => {
    const data = minimal();
    delete data.hosts;
    const r = await check(data);
    assert.ok(errors(r).some((d) => /firmware needs `hosts`/.test(d.message)), messages(r));
  });
  test('a tool needs hosts or works_with', async () => {
    const tool: Record<string, any> = { ...minimal(), kind: 'tool', tool_role: ['editor'], runtime: ['browser'] };
    delete tool.hosts;
    delete tool.firmware_type;
    assert.ok(errors(await check(tool)).some((d) => /a tool needs `hosts`/.test(d.message)));
    assert.deepEqual(errors(await check({ ...tool, works_with: [{ device: 'korg-nts-1' }] })), []);
    assert.deepEqual(errors(await check({ ...tool, hosts: ['raspberry-pi-pico'] })), []);
  });
  describe('a works_with item that is not a mapping', () => {
    const tool = (works_with: unknown[]): Record<string, unknown> => {
      const { hosts: _hosts, firmware_type: _type, ...rest } = minimal();
      return { ...rest, kind: 'tool', tool_role: ['editor'], works_with };
    };
    const said = async (item: unknown) => errors(await check(tool([item]))).map((d) => `${d.path}: ${d.message}`);

    test('gets one error, with the value written the right way', async () => {
      const r = await check(tool(['m-vave-fm-1']));
      assert.deepEqual(errors(r).map((d) => `${d.path}: ${d.message}`), [
        'works_with[0]: must say whether it is a device or an entry: write `- device: m-vave-fm-1`',
      ]);
      assert.ok(errors(r)[0]!.fixable);
    });
    test('an entry id is written as an entry', async () =>
      assert.deepEqual(await said('ent_5VRP0NJCM9QH9P6XS69T92HEC4'), [
        'works_with[0]: must say whether it is a device or an entry: write `- entry: ent_5VRP0NJCM9QH9P6XS69T92HEC4`',
      ]));
    test('a value that is neither gets the two forms, and `ifw fix` is not offered', async () => {
      for (const item of ['M-VAVE FM-1', 303]) {
        assert.deepEqual(await said(item), ['works_with[0]: must say whether it is a device or an entry: write `- device: <slug>` or `- entry: <ent_ id>`']);
      }
      for (const item of ['M-VAVE FM-1', 'not-a-real-device']) assert.ok(!errors(await check(tool([item])))[0]!.fixable);
    });
    test('the same in a versions override and in defaults', async () => {
      const override = await check({ ...tool([{ device: 'korg-nts-1' }]), versions: { '1.0': { works_with: ['m-vave-fm-1'] } } });
      assert.deepEqual(errors(override).map((d) => d.message), ['must say whether it is a device or an entry: write `- device: m-vave-fm-1`']);
      const defaults = await check({ schema: IFW_URL, defaults: { works_with: ['m-vave-fm-1'] } }, {}, 'defaults');
      assert.deepEqual(errors(defaults).map((d) => d.message), ['must say whether it is a device or an entry: write `- device: m-vave-fm-1`']);
    });
    test('a mapping with both or neither keeps its own message', async () => {
      const message = 'works_with[0]: set exactly one of `device` or `entry`';
      assert.deepEqual(await said({ role: ['controller'] }), [message]);
      assert.deepEqual(await said({ device: 'korg-nts-1', entry: 'ent_5VRP0NJCM9QH9P6XS69T92HEC4' }), [message]);
    });
  });
  test('without kind only the missing kind is reported, not the firmware and tool rules', async () => {
    const data = minimal();
    delete data.kind;
    delete data.hosts;
    const r = await check(data);
    assert.deepEqual(errors(r).map((d) => d.message), ['missing required field `kind`']);
  });
  test('a non-mapping file is an error', async () => {
    const r = await checkText('- a\n- b\n');
    assert.equal(r.valid, false);
    assert.match(errors(r)[0]!.message, /mapping of fields/);
  });
  test('a syntax error is reported with source `syntax` and a line', async () => {
    const r = await checkText('name: [oops\n');
    assert.equal(r.valid, false);
    assert.equal(r.diagnostics[0]!.source, 'syntax');
    assert.ok(r.diagnostics[0]!.line);
  });
  test('<< merge keys are errors', async () => {
    const r = await checkText(`x-base: &b {a: 1}\nname: n\nlinks:\n  <<: *b\n`);
    assert.ok(errors(r).some((d) => /`<<` merge keys are not allowed/.test(d.message)));
  });
});

describe('field rules', () => {
  test('kind must be firmware or tool', async () => {
    assert.ok(errors(await check({ ...minimal(), kind: 'driver' })).some((d) => d.path === 'kind' && /must be one of: firmware, tool/.test(d.message)));
  });
  test('a number where a string belongs says to quote it', async () => {
    const r = await check({ ...minimal(), name: 5 });
    assert.ok(errors(r).some((d) => d.path === 'name' && /put the value in quotes/.test(d.message)), messages(r));
  });
  test('a string where a list belongs', async () => {
    const r = await check({ ...minimal(), hosts: 'korg-nts-1' });
    assert.ok(errors(r).some((d) => /must be a list/.test(d.message)), messages(r));
  });
  test('summary is limited to 280 characters', async () => {
    const r = await check({ ...minimal(), summary: 'x'.repeat(281) });
    assert.ok(errors(r).some((d) => d.path === 'summary' && /280 characters or fewer \(it is 281\)/.test(d.message)));
  });
  test('an id must look like ent_ plus 26 characters', async () => {
    assert.ok(errors(await check({ ...minimal(), id: 'ent_nope' })).some((d) => d.path === 'id'));
  });
  test('hosts entries are slugs', async () => {
    assert.ok(errors(await check({ ...minimal(), hosts: ['Korg NTS-1'] })).length > 0);
    assert.deepEqual(errors(await check({ ...minimal(), hosts: ['korg-nts-1', { device: 'korg-nts-1-mk2', tested: [{ version: '1.0', result: 'works', on: 'hardware' }] }] })), []);
  });
  test('a tested run needs a result from the list', async () => {
    const r = await check({ ...minimal(), hosts: [{ device: 'korg-nts-1', tested: [{ version: '1.0', result: 'great' }] }] });
    assert.ok(errors(r).length > 0);
  });
  test('license: SPDX expressions, proprietary and unspecified pass; other text does not', async () => {
    for (const license of ['MIT', 'GPL-3.0-only', 'MIT OR Apache-2.0', 'Apache-2.0 WITH LLVM-exception', 'proprietary', 'unspecified']) {
      assert.deepEqual(errors(await check({ ...minimal(), license })), [], license);
    }
    for (const license of ['GPL v3', 'mit license', 'MIT OR']) {
      assert.ok(errors(await check({ ...minimal(), license })).some((d) => d.path === 'license' && /not a valid SPDX expression/.test(d.message)), license);
    }
  });
  test('a dependency licence is checked the same way', async () => {
    const r = await check({ ...minimal(), built_with: { dependencies: [{ name: 'x', license: 'Free-For-All' }] } });
    assert.ok(errors(r).some((d) => d.path === 'built_with.dependencies[0].license'), messages(r));
  });
  test('a non-open source_status needs a homepage or a purchase artifact', async () => {
    const r = await check({ ...minimal(), source_status: 'closed' });
    assert.ok(errors(r).some((d) => /set `homepage` or add a `purchase` artifact/.test(d.message)), messages(r));
    assert.deepEqual(errors(await check({ ...minimal(), source_status: 'closed', homepage: 'https://example.com' })), []);
    assert.deepEqual(errors(await check({ ...minimal(), source_status: 'open' })), []);
  });
});

describe('artifacts and media', () => {
  const withArtifact = (artifact: Record<string, unknown>) => ({ ...minimal(), artifacts: [artifact] });
  test('a file artifact needs nothing else', async () => assert.deepEqual(errors(await check(withArtifact({ file: 'build/a.bin', format: 'bin' }), { local: false })), []));
  test('an artifact needs one of file, release_asset and url', async () => {
    assert.ok(errors(await check(withArtifact({ format: 'bin' }))).length > 0);
    assert.ok(errors(await check(withArtifact({ file: 'a.bin', url: 'https://example.com/a.bin', sha256: 'a'.repeat(64) }))).length > 0);
  });
  test('a url download needs a sha256, a good one', async () => {
    const url = 'https://example.com/a.bin';
    assert.ok(errors(await check(withArtifact({ url, format: 'bin' }))).length > 0);
    assert.ok(errors(await check(withArtifact({ url, sha256: 'abc', format: 'bin' }))).length > 0);
    assert.deepEqual(errors(await check(withArtifact({ url, sha256: 'a'.repeat(64), format: 'bin' }))), []);
  });
  test('media with both url and file is an error', async () => {
    assert.ok(errors(await check({ ...minimal(), media: [{ type: 'image', url: 'https://e.com/a.png', file: 'a.png', alt: 'x' }] }, { local: false })).length > 0);
  });
});

describe('unknown and former fields', () => {
  test('an unknown field warns and does not invalidate', async () => {
    const r = await check({ ...minimal(), flavour: 'red' });
    assert.equal(r.valid, true);
    assert.ok(warnings(r).some((d) => d.path === 'flavour' && /unknown field `flavour`/.test(d.message)));
  });
  test('a near miss says what was probably meant', async () => {
    const r = await check({ ...minimal(), sumary: 'x' });
    assert.ok(warnings(r).some((d) => /did you mean `summary`\?/.test(d.message)));
  });
  test('a differently cased key says to use the lowercase one, and is fixable', async () => {
    const r = await check({ ...minimal(), License2: 'x', Homepage: 'https://example.com' });
    const d = warnings(r).find((w) => w.path === 'Homepage');
    assert.match(d!.message, /use `homepage`/);
    assert.ok(d!.fixable);
  });
  test('former fields carry their hint; targets and runs_on are fixable', async () => {
    const r = await check({ ...minimal(), status: 'active', targets: ['x'], runs_on: ['y'] });
    const status = warnings(r).find((d) => d.path === 'status');
    assert.match(status!.message, /core has no status/);
    assert.ok(!status!.fixable);
    assert.ok(warnings(r).find((d) => d.path === 'targets')!.fixable);
    assert.ok(warnings(r).find((d) => d.path === 'runs_on')!.fixable);
  });
  test('a misspelt extension namespace gets a hint', async () => {
    const r = await check({ ...minimal(), X_Foo: {} });
    assert.ok(warnings(r).some((d) => /extension namespaces are lowercase and look like `x-name`/.test(d.message)), messages(r));
  });
  test('a known field that failed is not also reported as unknown', async () => {
    const r = await check({ ...minimal(), tool_role: 'editor', homepage: 5 });
    assert.ok(!warnings(r).some((d) => /unknown field `(tool_role|homepage)`/.test(d.message)), messages(r));
  });
  test('tool_role on firmware warns', async () => {
    const r = await check({ ...minimal(), tool_role: ['editor'] });
    assert.ok(r.diagnostics.some((d) => d.path.startsWith('tool_role')), messages(r));
  });
});

describe('numbers where versions belong', () => {
  test('an unquoted recommended_version is a fixable warning', async () => {
    const r = await check({ ...minimal(), recommended_version: 1.5 });
    const d = r.diagnostics.find((x) => x.path === 'recommended_version');
    assert.equal(d?.severity, 'warning');
    assert.ok(d?.fixable);
  });
  test('an unquoted versions key is a fixable warning', async () => {
    const r = await checkText(`${require_text()}versions:\n  1.50: {deprecated: true}\n`);
    assert.ok(warnings(r).some((d) => /the key `1\.50` is a number: quote it/.test(d.message) && d.fixable), messages(r));
  });
});

function require_text(): string {
  return Object.entries(minimal())
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}\n`)
    .join('');
}

describe('prose is descriptive only', () => {
  test('an evaluative word in the summary warns and names the words', async () => {
    const r = await check({ ...minimal(), summary: 'The best and most powerful oscillator.' });
    const d = warnings(r).find((x) => x.path === 'summary')!;
    assert.match(d.message, /reads as a judgment \(`best`, `powerful`\)/);
  });
  test('a plain summary does not', async () => assert.deepEqual(warnings(await check(minimal())), []));
  test('words match whole words only', async () => {
    const r = await check({ ...minimal(), summary: 'Adds a bestiary and a greatest-hits browser.' });
    assert.deepEqual(only(r, /judgment/), []);
  });
  test('an evaluative tag warns', async () => {
    const r = await check({ ...minimal(), tags: ['essential', 'four-voice'] });
    assert.deepEqual(warnings(r).map((d) => d.path), ['tags[0]']);
  });
  test('with the vocabulary unseeded, features take any kebab-case term and a feature-like tag is fine', async () => {
    const r = await check({ ...minimal(), features: ['wavetable'], tags: ['midi-clock'] });
    assert.deepEqual(warnings(r), []);
    assert.deepEqual(errors(r), []);
  });
  test('features must be kebab-case', async () => assert.ok(errors(await check({ ...minimal(), features: ['Wave Table'] })).length > 0));
});

describe('opting out of listings', () => {
  const optOut = () => ({ schema: CORE_URL, id: 'ent_5VRP0NJCM9QH9P6XS69T92HEC4', listing: 'none' });
  test('`schema` and `listing: none` are enough, and nothing more is asked for', async () => {
    const r = await check(optOut());
    assert.equal(r.valid, true, messages(r));
    assert.deepEqual(r.diagnostics, [], messages(r));
  });
  test('other fields are still checked', async () => {
    const r = await check({ ...optOut(), license: 'nope nope' });
    assert.equal(r.valid, false);
  });
  test('`listing` takes only `none`', async () => {
    const r = await check({ ...minimal(), listing: 'hidden' });
    assert.ok(errors(r).some((d) => d.path === 'listing'), messages(r));
  });
  test('`listing: null` is no opt-out: the required fields apply', async () => {
    const r = await check({ schema: CORE_URL, listing: null });
    assert.ok(errors(r).some((d) => d.message === 'missing required field `name`'), messages(r));
  });
  test('`listing` can\'t vary by version', async () => {
    const r = await check({ ...minimal(), versions: { '<1.2': { listing: 'none' } } });
    assert.ok(errors(r).some((d) => /can't vary by version/.test(d.message)), messages(r));
  });
  test('defaults may set it', async () => {
    const r = await check({ schema: IFW_URL, defaults: { listing: 'none' } }, {}, 'defaults');
    assert.equal(r.valid, true, messages(r));
  });
});

describe('defaults files', () => {
  test('a .ifw.yaml with defaults is valid', async () => {
    const r = await check({ schema: IFW_URL, defaults: { license: 'MIT', kind: 'firmware' } }, {}, 'defaults');
    assert.equal(r.valid, true, messages(r));
    assert.equal(r.kind, 'defaults');
    assert.equal(r.schema, IFW_URL);
  });
  test('defaults cannot set name', async () => {
    const r = await check({ schema: IFW_URL, defaults: { name: 'x' } }, {}, 'defaults');
    assert.equal(r.valid, false);
  });
  test('a bad default licence is an error', async () => {
    const r = await check({ schema: IFW_URL, defaults: { license: 'nope nope' } }, {}, 'defaults');
    assert.ok(errors(r).some((d) => d.path === 'defaults.license'), messages(r));
  });
  test('a syntax error in a defaults file is reported against the ifw schema', async () => {
    const r = await checkText('defaults: [\n', 'defaults');
    assert.equal(r.schema, IFW_URL);
    assert.equal(r.diagnostics[0]!.source, 'syntax');
  });
});

describe('versions', () => {
  const base = () => ({ ...minimal(), id: 'ent_5VRP0NJCM9QH9P6XS69T92HEC4' });
  test('the key matching the version being resolved is applied', async () => {
    const r = await check({ ...base(), versions: { '<2.0': { deprecated: true, superseded_by: '2.0' } } }, { version: '1.5' });
    assert.equal(r.version, '1.5');
    assert.equal(r.versionKey, '<2.0');
    assert.equal(r.resolved?.deprecated, true);
  });
  test('recommended_version picks the version', async () => {
    const r = await check({ ...base(), recommended_version: '1.0', versions: { '1.0': { summary: 'Old.' } } });
    assert.equal(r.version, '1.0');
    assert.equal(r.resolved?.summary, 'Old.');
  });
  test('a key that is not a range is an error', async () => {
    const r = await check({ ...base(), versions: { '>=x': {} } });
    assert.ok(errors(r).some((d) => /`>=x` is not a range/.test(d.message)), messages(r));
  });
  test('overlapping ranges are an error', async () => {
    const r = await check({ ...base(), versions: { '>=1.0 <2.0': {}, '>=1.5': {} } });
    assert.ok(errors(r).some((d) => /ranges `>=1\.0 <2\.0` and `>=1\.5` overlap/.test(d.message)), messages(r));
  });
  test('touching ranges do not overlap', async () => {
    const r = await check({ ...base(), versions: { '<1.5': {}, '>=1.5': {} } });
    assert.deepEqual(only(r, /overlap/), []);
  });
  test('a version override that breaks a required field is named with its version', async () => {
    const r = await check({ ...base(), versions: { '<2.0': { license: null } } }, { version: '1.0' });
    assert.ok(errors(r).some((d) => /missing required field `license`.*for version 1\.0, with `versions\."<2\.0"` applied/.test(d.message)), messages(r));
  });
  test('install in a version that every artifact already sets has no effect', async () => {
    const r = await check({
      ...base(),
      artifacts: [{ file: 'a.bin', format: 'bin', install: { mechanism: ['usb-dfu'] } }],
      versions: { '1.0': { install: { mechanism: ['sd-card'] } } },
    }, { local: false });
    assert.ok(warnings(r).some((d) => /`mechanism` has no effect: every artifact of this version sets it itself/.test(d.message)), messages(r));
  });
  test('a ranges-and-releases check needs known releases, so none are compared without a repo', async () => {
    const r = await check({ ...base(), versions: { '9.9': {} }, recommended_version: '9.9' });
    assert.deepEqual(only(r, /no known version|not a known release/), []);
  });
});

describe('install facts', () => {
  test('a file format that its mechanism cannot install warns', async () => {
    const r = await check({ ...minimal(), artifacts: [{ file: 'a.syx', format: 'syx', install: { mechanism: ['usb-dfu'] } }] }, { local: false });
    assert.ok(warnings(r).some((d) => /a `syx` file can't be installed over `usb-dfu`/.test(d.message)), messages(r));
  });
  test('a format that fits one of the mechanisms is fine', async () => {
    const r = await check({ ...minimal(), artifacts: [{ file: 'a.syx', format: 'syx', install: { mechanism: ['midi-sysex', 'usb-dfu'] } }] }, { local: false });
    assert.deepEqual(only(r, /can't be installed/), []);
  });
  test('writes and preserves overlapping warns', async () => {
    const r = await check({ ...minimal(), install: { writes: ['app-region', 'user-data'], preserves: ['user-data'] } });
    assert.ok(warnings(r).some((d) => d.path === 'install' && /`user-data` is both written and preserved/.test(d.message)), messages(r));
  });
  test('an artifact install is resolved over the entry install, so a clash is found per artifact', async () => {
    const r = await check({
      ...minimal(),
      install: { writes: ['app-region'] },
      artifacts: [{ file: 'a.bin', format: 'bin', install: { preserves: ['app-region'] } }],
    }, { local: false });
    assert.ok(warnings(r).some((d) => d.path === 'artifacts[0]' && /`app-region` is both written and preserved/.test(d.message)), messages(r));
  });
  test('source equal to nothing known is fine; no repo means nothing to compare', async () => {
    assert.deepEqual(only(await check({ ...minimal(), source: 'https://github.com/o/r' }), /already implied/), []);
  });
});
