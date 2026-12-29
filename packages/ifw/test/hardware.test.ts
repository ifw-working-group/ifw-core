/**
 * The shared hardware lists: the loader's rules across records (against small
 * fixture registries written here), resolution, and what `ifw check`, `ifw fix`
 * and `ifw hardware` do with hardware references (against the real registry/).
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { stringify } from 'yaml';
import { checkHardwareRef, devicesCovered, hardwareIndex, hardwareSites, hostScopeProblem, loadRegistry, mainDeviceOf, resolveHardware, searchHardware, suggestHardware } from '../src/lib/hardware.js';
import { fixText } from '../src/lib/fix.js';
import { CORE_URL, check, cli, errors, infos, messages, minimal, warnings, withTempDir, writeTree } from './helpers.js';

const ID = '01JDXK8Q2V7N3R5T6Y8Z9A0B1';
/** A distinct, valid id per record: `dev_…0`, `dev_…1`… */
const id = (prefix: string, n: number) => `${prefix}_${ID}${'0123456789ABCDEFGHJKMNPQRSTVWXYZ'[n]}`;
const URLS = { mfr: 'mfr', dev: 'dev', fam: 'fam', plt: 'plt' } as const;
const DIRS = { mfr: 'manufacturers', dev: 'devices', fam: 'families', plt: 'platforms' } as const;

type Rec = { type: keyof typeof DIRS; n: number; slug: string; file?: string } & Record<string, unknown>;

function files(records: Rec[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { type, n, file, ...rest } of records) {
    out[`${DIRS[type]}/${file ?? rest.slug}.yaml`] = stringify({
      schema: `https://schema.ifw-wg.org/${URLS[type]}/v1.json`,
      id: id(type, n),
      name: rest.slug,
      sources: ['https://example.com/'],
      ...rest,
    });
  }
  return out;
}

const BASE: Rec[] = [
  { type: 'mfr', n: 0, slug: 'acme' },
  { type: 'plt', n: 0, slug: 'rp2040', kind: 'soc' },
  { type: 'plt', n: 1, slug: 'acme-board', aliases: ['ab'], kind: 'board', based_on: 'rp2040', manufacturer: 'acme' },
  { type: 'dev', n: 0, slug: 'acme-board', aliases: ['ab'], manufacturer: 'acme', platform: 'acme-board', form_factor: 'board' },
  { type: 'dev', n: 1, slug: 'acme-synth', manufacturer: 'acme', aliases: ['synth-one'], platform: 'rp2040' },
  { type: 'dev', n: 2, slug: 'acme-synth-mk2', manufacturer: 'acme', variant_of: 'acme-synth' },
  { type: 'dev', n: 3, slug: 'acme-old', manufacturer: 'acme', replaced_by: 'acme-synth' },
  { type: 'fam', n: 0, slug: 'acme-synths', scope: 'firmware', description: 'Same build.', members: ['acme-synth', 'acme-synth-mk2', id('dev', 0)] },
];

async function withRegistry<T>(records: Rec[], fn: (reg: ReturnType<typeof loadRegistry>) => T): Promise<T> {
  return withTempDir(async (dir) => {
    await writeTree(dir, files(records));
    return fn(loadRegistry(dir));
  });
}

const problems = (reg: ReturnType<typeof loadRegistry>) => reg.problems.map((p) => `${p.file}: ${p.message}`).join('\n');

describe('loadRegistry', () => {
  test('a consistent registry has no problems, and references are normalised to ids', () =>
    withRegistry(BASE, (reg) => {
      assert.equal(reg.problems.length, 0, problems(reg));
      const synth = reg.records.find((r) => r.slug === 'acme-synth-mk2')!;
      assert.equal(synth.refs.manufacturer, id('mfr', 0));
      assert.equal(synth.refs.variant_of, id('dev', 1));
      const family = reg.records.find((r) => r.type === 'fam')!;
      assert.deepEqual(family.refs.members, [id('dev', 1), id('dev', 2), id('dev', 0)]);
    }));

  test('a device and its own platform may share a slug and aliases; nothing else may', async () => {
    await withRegistry(BASE, (reg) => assert.equal(reg.problems.length, 0, problems(reg)));
    const clash: Rec[] = [...BASE, { type: 'fam', n: 1, slug: 'acme-synth', scope: 'firmware', description: 'x', members: ['acme-board'] }];
    await withRegistry(clash, (reg) => assert.match(problems(reg), /`acme-synth` names more than one record/));
    const alias: Rec[] = [...BASE, { type: 'plt', n: 2, slug: 'other', kind: 'soc', aliases: ['synth-one'] }];
    await withRegistry(alias, (reg) => assert.match(problems(reg), /`synth-one` names more than one record/));
    // Not the device's platform: a clash.
    const unpaired: Rec[] = BASE.map((r) => (r.type === 'dev' && r.n === 0 ? { ...r, platform: 'rp2040' } : r));
    await withRegistry(unpaired, (reg) => assert.match(problems(reg), /`acme-board` names more than one record/));
  });

  test('a device may not share a slug with a design, which must keep it', async () => {
    const design: Rec[] = [
      ...BASE,
      { type: 'plt', n: 2, slug: 'acme-design', kind: 'design', based_on: 'acme-board' },
      { type: 'dev', n: 4, slug: 'acme-design', manufacturer: 'acme', platform: 'acme-design' },
    ];
    await withRegistry(design, (reg) => assert.match(problems(reg), /`acme-design` names a device and a design .*give the device its own slug/));
  });

  test('duplicate ids, wrong file names and schema problems', () =>
    withRegistry(
      [
        ...BASE,
        { type: 'dev', n: 1, slug: 'copy', manufacturer: 'acme' },
        { type: 'dev', n: 5, slug: 'misnamed', file: 'other-name', manufacturer: 'acme' },
        { type: 'dev', n: 6, slug: 'no-maker' },
      ],
      (reg) => {
        const text = problems(reg);
        assert.match(text, /devices\/copy\.yaml: the id `dev_\w+` is already used by devices\/acme-synth\.yaml/);
        assert.match(text, /devices\/other-name\.yaml: the file name must be the slug: `misnamed\.yaml`/);
        assert.match(text, /devices\/no-maker\.yaml: \/: must have required property 'manufacturer'/);
      },
    ));

  test('references must resolve to the right type', () =>
    withRegistry(
      [
        ...BASE,
        { type: 'dev', n: 5, slug: 'bad-refs', manufacturer: 'nobody', platform: 'acme-synth', variant_of: 'rp2040' },
        { type: 'fam', n: 1, slug: 'bad-family', scope: 'firmware', description: 'x', members: ['acme', 'acme-synth', 'acme-synth'] },
      ],
      (reg) => {
        const text = problems(reg);
        assert.match(text, /`manufacturer`: `nobody` is not a manufacturer in the registry/);
        // `acme-synth` has no platform record, and an alias isn't a platform.
        assert.match(text, /`platform`: `acme-synth` is a device \(devices\/acme-synth\.yaml\), not a platform/);
        assert.match(text, /`variant_of`: `rp2040` is a platform \(platforms\/rp2040\.yaml\), not a device/);
        assert.match(text, /`members`: `acme` is a manufacturer \(manufacturers\/acme\.yaml\), not a device or platform/);
      },
    ));

  test('loops in variant_of, based_on and replaced_by', () =>
    withRegistry(
      [
        { type: 'mfr', n: 0, slug: 'acme' },
        { type: 'dev', n: 0, slug: 'a', manufacturer: 'acme', variant_of: 'b' },
        { type: 'dev', n: 1, slug: 'b', manufacturer: 'acme', variant_of: 'a' },
        { type: 'plt', n: 0, slug: 'p', kind: 'soc', based_on: 'p' },
        { type: 'dev', n: 2, slug: 'c', manufacturer: 'acme', replaced_by: 'd' },
        { type: 'dev', n: 3, slug: 'd', manufacturer: 'acme', replaced_by: 'c' },
      ],
      (reg) => {
        const text = problems(reg);
        assert.match(text, /`variant_of` loops: (a → b → a|b → a → b)/);
        assert.match(text, /`based_on` names the record itself/);
        assert.match(text, /`replaced_by` loops/);
      },
    ));

  test('a missing directory is an empty registry', () => {
    const reg = loadRegistry('/nonexistent/registry/');
    assert.equal(reg.records.length, 0);
    assert.equal(reg.problems.length, 0);
  });
});

describe('resolveHardware', () => {
  test('by slug, alias and id; the device wins a slug it shares with its platform', () =>
    withRegistry(BASE, (reg) => {
      const bySlug = resolveHardware('acme-synth', undefined, reg);
      assert.ok(bySlug.ok && bySlug.via === 'slug' && bySlug.record.id === id('dev', 1));
      const byAlias = resolveHardware('synth-one', undefined, reg);
      assert.ok(byAlias.ok && byAlias.via === 'alias' && byAlias.record.slug === 'acme-synth');
      const byId = resolveHardware(id('plt', 0), undefined, reg);
      assert.ok(byId.ok && byId.via === 'id' && byId.record.slug === 'rp2040');
      const shared = resolveHardware('acme-board', undefined, reg);
      assert.ok(shared.ok && shared.record.type === 'dev');
      const sharedAlias = resolveHardware('ab', undefined, reg);
      assert.ok(sharedAlias.ok && sharedAlias.record.type === 'dev' && sharedAlias.via === 'alias');
      const platformOnly = resolveHardware('acme-board', ['plt'], reg);
      assert.ok(platformOnly.ok && platformOnly.record.type === 'plt');
      const family = resolveHardware('acme-synths', undefined, reg);
      assert.ok(family.ok && family.record.type === 'fam');
    }));

  test('follows replaced_by, and reports the wrong type and unknown names', () =>
    withRegistry(BASE, (reg) => {
      const merged = resolveHardware('acme-old', undefined, reg);
      assert.ok(merged.ok && merged.record.slug === 'acme-synth' && merged.replaced?.slug === 'acme-old');
      const maker = resolveHardware('acme', undefined, reg);
      assert.ok(!maker.ok && maker.reason === 'type' && maker.record?.type === 'mfr');
      const family = resolveHardware('acme-synths', ['dev'], reg);
      assert.ok(!family.ok && family.reason === 'type');
      const unknown = resolveHardware('acme-synht', undefined, reg);
      assert.ok(!unknown.ok && unknown.reason === 'unknown');
      assert.equal(unknown.suggestions[0], 'acme-synth');
    }));

  test('suggestions: near misses, respellings and containment, never merged records', () =>
    withRegistry(BASE, (reg) => {
      assert.deepEqual(suggestHardware('acmesynth', undefined, reg).slice(0, 1), ['acme-synth']);
      assert.ok(suggestHardware('synth', undefined, reg).includes('acme-synth'));
      assert.ok(!suggestHardware('acme-ol', undefined, reg).includes('acme-old'));
      assert.deepEqual(suggestHardware('zzzzzz', undefined, reg), []);
    }));

  test('the index normalises references and lists each device’s families', () =>
    withRegistry(BASE, (reg) => {
      const index = hardwareIndex(reg);
      assert.deepEqual(Object.keys(index), ['manufacturers', 'devices', 'families', 'platforms']);
      const synth = index.devices!.find((d) => d.slug === 'acme-synth')!;
      assert.equal(synth.manufacturer, id('mfr', 0));
      assert.equal(synth.platform, id('plt', 0));
      assert.deepEqual(synth.families, [id('fam', 0)]);
      assert.ok(!('schema' in synth));
    }));
});

describe('devicesCovered', () => {
  const DESIGN: Rec[] = [
    ...BASE,
    { type: 'plt', n: 2, slug: 'open-design', kind: 'design', based_on: 'rp2040' },
    { type: 'dev', n: 5, slug: 'maker-a-build', manufacturer: 'acme', platform: 'open-design' },
    { type: 'dev', n: 6, slug: 'maker-b-build', manufacturer: 'acme', platform: 'open-design' },
    { type: 'fam', n: 1, slug: 'mixed', scope: 'plugin', description: 'x', members: ['acme-board', 'open-design', 'acme-synth'] },
  ];
  const covered = (slug: string, type: 'dev' | 'fam' | 'plt', reg: ReturnType<typeof loadRegistry>) =>
    devicesCovered(reg.records.find((r) => r.slug === slug && r.type === type)!, reg).map((d) => d.slug);

  test('a design covers every build; a module or board covers only itself', () =>
    withRegistry(DESIGN, (reg) => {
      assert.equal(reg.problems.length, 0, problems(reg));
      assert.deepEqual(covered('open-design', 'plt', reg), ['maker-a-build', 'maker-b-build']);
      // acme-synth is built on rp2040, but an SoC covers no product built around it.
      assert.deepEqual(covered('rp2040', 'plt', reg), []);
      // A board covers its paired device only.
      assert.deepEqual(covered('acme-board', 'plt', reg), ['acme-board']);
      assert.deepEqual(covered('acme-synth', 'dev', reg), ['acme-synth']);
    }));

  test('a family covers what its members cover, and the index lists it', () =>
    withRegistry(DESIGN, (reg) => {
      assert.deepEqual(covered('mixed', 'fam', reg), ['acme-board', 'acme-synth', 'maker-a-build', 'maker-b-build']);
      const index = hardwareIndex(reg);
      const family = index.families!.find((f) => f.slug === 'mixed')!;
      assert.equal((family.covers as string[]).length, 4);
      const design = index.platforms!.find((p) => p.slug === 'open-design')!;
      assert.deepEqual(design.covers, [id('dev', 5), id('dev', 6)]);
    }));

  test('a full replacement on a plugin family is a problem; on a firmware family, or a plugin, it is not', () =>
    withRegistry(DESIGN, (reg) => {
      assert.match(hostScopeProblem('mixed', 'full-replacement', reg)!, /share plugins that the stock firmware loads, not system firmware/);
      assert.equal(hostScopeProblem('mixed', 'user-plugin', reg), undefined);
      assert.equal(hostScopeProblem('acme-synths', 'full-replacement', reg), undefined);
      assert.equal(hostScopeProblem('acme-synth', 'full-replacement', reg), undefined);
    }));
});

describe('consistency rules', () => {
  test('based_on goes down the stack, variants stay with one maker, names are unique, nothing points at a withdrawn record', () =>
    withRegistry(
      [
        ...BASE,
        { type: 'mfr', n: 1, slug: 'other-maker' },
        { type: 'mfr', n: 2, slug: 'gone', status: 'withdrawn' },
        { type: 'plt', n: 2, slug: 'chip-on-board', kind: 'soc', based_on: 'acme-board' },
        { type: 'dev', n: 5, slug: 'copycat', manufacturer: 'other-maker', variant_of: 'acme-synth' },
        { type: 'dev', n: 6, slug: 'acme-synth-again', name: 'acme-synth', manufacturer: 'acme' },
        { type: 'dev', n: 7, slug: 'orphan', manufacturer: 'gone' },
      ],
      (reg) => {
        const text = problems(reg);
        assert.match(text, /chip-on-board\.yaml: `based_on`: a soc can't be built on a board/);
        assert.match(text, /copycat\.yaml: `variant_of`: `acme-synth` is another maker's device/);
        assert.match(text, /devices\/acme-synth(-again)?\.yaml: has the same name as devices\/acme-synth(-again)?\.yaml/);
        assert.match(text, /orphan\.yaml: names `gone`, which is withdrawn/);
      },
    ));
});

describe('platform_options and processors', () => {
  const MULTI: Rec[] = [
    ...BASE,
    { type: 'plt', n: 2, slug: 'open-design', kind: 'design', based_on: 'rp2040' },
    { type: 'plt', n: 3, slug: 'open-design-t4', kind: 'design' },
    { type: 'dev', n: 5, slug: 'either-build', manufacturer: 'acme', platform_options: ['open-design', 'open-design-t4'] },
    { type: 'dev', n: 6, slug: 'two-chips', manufacturer: 'acme', platform: 'rp2040', processors: [{ platform: 'acme-board', role: 'panel' }, { name: 'A DSP', role: 'dsp', count: 2 }] },
  ];

  test('are normalised to ids, and a design covers devices that may be built to it', () =>
    withRegistry(MULTI, (reg) => {
      assert.equal(reg.problems.length, 0, problems(reg));
      const either = reg.records.find((r) => r.slug === 'either-build')!;
      assert.deepEqual(either.refs.platform_options, [id('plt', 2), id('plt', 3)]);
      const two = reg.records.find((r) => r.slug === 'two-chips')!;
      assert.deepEqual(two.refs.processors, [{ role: 'panel', platform: id('plt', 1) }, { role: 'dsp', name: 'A DSP', count: 2 }]);
      const design = reg.records.find((r) => r.slug === 'open-design-t4')!;
      assert.deepEqual(devicesCovered(design, reg).map((d) => d.slug), ['either-build']);
      const index = hardwareIndex(reg);
      const twoInIndex = index.devices!.find((d) => d.slug === 'two-chips')!;
      assert.equal((twoInIndex.processors as { platform?: string }[])[0]!.platform, id('plt', 1));
    }));

  test('a main processor is only for a device without a platform, and references must resolve', () =>
    withRegistry(
      [
        ...BASE,
        { type: 'dev', n: 5, slug: 'double-main', manufacturer: 'acme', platform: 'rp2040', processors: [{ name: 'Another', role: 'main' }] },
        { type: 'dev', n: 6, slug: 'two-mains', manufacturer: 'acme', processors: [{ name: 'A', role: 'main' }, { name: 'B', role: 'main' }] },
        { type: 'dev', n: 7, slug: 'bad-option', manufacturer: 'acme', platform_options: ['rp2040', 'acme-synth'] },
        { type: 'dev', n: 8, slug: 'bad-processor', manufacturer: 'acme', processors: [{ platform: 'nowhere', role: 'dsp' }] },
      ],
      (reg) => {
        const text = problems(reg);
        assert.match(text, /double-main\.yaml: `processors` has a `main` processor, but `platform` already names it/);
        assert.match(text, /two-mains\.yaml: `processors` has more than one `main` processor/);
        assert.match(text, /bad-option\.yaml: `platform_options`: `acme-synth` is a device/);
        assert.match(text, /bad-processor\.yaml: `processors\[0\]\.platform`: `nowhere` is not a platform/);
      },
    ));
});

describe('relations', () => {
  const REL: Rec[] = [
    ...BASE,
    { type: 'mfr', n: 1, slug: 'parent-co' },
    { type: 'mfr', n: 2, slug: 'partner', kind: 'person' },
    { type: 'dev', n: 5, slug: 'acme-synth-ii', manufacturer: 'acme', succeeds: 'acme-synth', made_with: ['partner'], series: 'Synth Line' },
    { type: 'dev', n: 6, slug: 'other-brand-synth', manufacturer: 'parent-co' },
    { type: 'dev', n: 7, slug: 'acme-expander', manufacturer: 'acme', expands: ['acme-synth'], series: 'Synth Line' },
  ];

  test('are normalised to ids', () =>
    withRegistry(REL, (reg) => {
      assert.equal(reg.problems.length, 0, problems(reg));
      const ii = reg.records.find((r) => r.slug === 'acme-synth-ii')!;
      assert.equal(ii.refs.succeeds, id('dev', 1));
      assert.deepEqual(ii.refs.made_with, [id('mfr', 2)]);
      assert.deepEqual(reg.records.find((r) => r.slug === 'acme-expander')!.refs.expands, [id('dev', 1)]);
    }));

  test('a device covers only itself, not its successor', () =>
    withRegistry(REL, (reg) => {
      const covered = (slug: string) => devicesCovered(reg.records.find((r) => r.slug === slug && r.type === 'dev')!, reg).map((d) => d.slug);
      assert.deepEqual(covered('acme-synth'), ['acme-synth']);
      assert.deepEqual(covered('acme-synth-ii'), ['acme-synth-ii']);
    }));

  test('series is spelled one way per manufacturer; succeeds and parent may not loop', () =>
    withRegistry(
      [
        ...REL,
        { type: 'dev', n: 8, slug: 'acme-odd', manufacturer: 'acme', series: 'synth line' },
        { type: 'dev', n: 9, slug: 'loop-a', manufacturer: 'acme', succeeds: 'loop-b' },
        { type: 'dev', n: 10, slug: 'loop-b', manufacturer: 'acme', succeeds: 'loop-a' },
        { type: 'mfr', n: 3, slug: 'owner-a', parent: 'owner-b' },
        { type: 'mfr', n: 4, slug: 'owner-b', parent: 'owner-a' },
      ],
      (reg) => {
        const text = problems(reg);
        assert.match(text, /`series` is spelled `synth line` here but `Synth Line` in devices\/acme-/);
        assert.match(text, /`succeeds` loops/);
        assert.match(text, /`parent` loops/);
      },
    ));
});

describe('sold_as', () => {
  const source_url = 'https://example.com/same';
  const OTHER: Rec[] = [
    { type: 'mfr', n: 1, slug: 'other-brand', name: 'Other Brand' },
    { type: 'dev', n: 5, slug: 'other-brand-synth', name: 'Other Brand Synth', manufacturer: 'other-brand' },
  ];
  /** BASE with `sold_as` on acme-synth, plus `extra` records. */
  const sold = (sold_as: unknown[], ...extra: Rec[]): Rec[] => [...BASE.map((r) => (r.slug === 'acme-synth' ? { ...r, sold_as } : r)), ...OTHER, ...extra];
  const recorded = { name: 'Synth', manufacturer: 'Other Brand', device: 'other-brand-synth', source_url };
  const nameOnly = { name: 'Mini-Synth', manufacturer: 'Third Brand', source_url };
  const byslug = (reg: ReturnType<typeof loadRegistry>, slug: string) => reg.records.find((r) => r.slug === slug && r.type === 'dev')!;

  test('normalises `device` to an id, and covers nothing in either direction', () =>
    withRegistry(sold([recorded, nameOnly]), (reg) => {
      assert.equal(reg.problems.length, 0, problems(reg));
      const index = hardwareIndex(reg).devices!.find((d) => d.slug === 'acme-synth')!;
      assert.deepEqual(index.sold_as, [{ ...recorded, device: id('dev', 5) }, nameOnly]);
      for (const slug of ['acme-synth', 'other-brand-synth']) assert.deepEqual(devicesCovered(byslug(reg, slug), reg).map((d) => d.slug), [slug]);
      assert.equal(mainDeviceOf(byslug(reg, 'other-brand-synth'), reg)?.slug, 'acme-synth');
      assert.equal(mainDeviceOf(byslug(reg, 'acme-synth'), reg), undefined);
    }));

  test('search finds a name with no record, but it never resolves, and `ifw fix` gets no replacement', () =>
    withRegistry(sold([recorded, nameOnly]), (reg) => {
      assert.deepEqual(searchHardware('mini-synth', undefined, reg).map((r) => r.slug), ['acme-synth']);
      assert.equal(resolveHardware('third-brand-mini-synth', undefined, reg).ok, false);
      const finding = checkHardwareRef('third-brand-mini-synth', undefined, reg)!;
      assert.equal(finding.severity, 'error');
      assert.match(finding.message, /the Third Brand Mini-Synth is another name for `acme-synth`/);
      assert.equal(finding.replacement, undefined);
      // One with a record is an ordinary host.
      assert.equal(checkHardwareRef('other-brand-synth', undefined, reg), undefined);
    }));

  test('a name is listed once, and points at its own record when it has one', async () => {
    await withRegistry(sold([nameOnly, { ...nameOnly, name: 'mini synth' }]), (reg) => assert.match(problems(reg), /`Third Brand mini synth` is already listed in devices\/acme-synth\.yaml/));
    await withRegistry(sold([{ ...recorded, device: undefined }]), (reg) => assert.match(problems(reg), /has its own record; set `device: other-brand-synth`/));
    await withRegistry(sold([{ ...recorded, device: 'nowhere' }]), (reg) => {
      assert.match(problems(reg), /`sold_as\[0\]\.device`: `nowhere` is not a device/);
      assert.equal(reg.problems.length, 1, problems(reg));
    });
    await withRegistry(sold([{ ...recorded, device: 'acme-synth' }]), (reg) => assert.match(problems(reg), /names the record itself/));
    await withRegistry(sold([{ ...recorded, device: 'acme-synth-mk2' }]), (reg) => assert.match(problems(reg), /points at `acme-synth-mk2`, which is not by Other Brand/));
  });

  test('stays on the main device only', () =>
    withRegistry(sold([recorded]).map((r) => (r.slug === 'other-brand-synth' ? { ...r, sold_as: [nameOnly] } : r)), (reg) =>
      assert.match(problems(reg), /other-brand-synth\.yaml: has `sold_as`, but devices\/acme-synth\.yaml lists it/)));
});

describe('hardwareSites', () => {
  test('finds every place a layer names hardware', () => {
    const sites = hardwareSites({
      hosts: ['a', { device: 'b' }],
      works_with: [{ device: 'c' }, { entry: 'ent_x' }],
      install: { requires_hardware: ['d'] },
      artifacts: [
        { host: 'e', requires_stock: { f: '>=1' }, install: { requires_hardware: ['g'] }, parts: [{ install: { requires_hardware: ['h'] } }] },
        { host: ['i', 'j'], requires_stock: '>=1' },
      ],
    });
    assert.deepEqual(
      sites.map((s) => `${s.pointer}${s.key ? `#${s.key}` : ''}=${s.ref}:${s.types.join('|')}`),
      [
        '/hosts/0=a:dev|fam|plt',
        '/hosts/1/device=b:dev|fam|plt',
        '/works_with/0/device=c:dev|fam|plt',
        '/install/requires_hardware/0=d:dev',
        '/artifacts/0/host=e:dev|fam|plt',
        '/artifacts/0/requires_stock#f=f:dev|fam|plt',
        '/artifacts/0/install/requires_hardware/0=g:dev',
        '/artifacts/0/parts/0/install/requires_hardware/0=h:dev',
        '/artifacts/1/host/0=i:dev|fam|plt',
        '/artifacts/1/host/1=j:dev|fam|plt',
      ],
    );
  });
});

// The rest runs against the real registry/ at the repo root.
describe('ifw check: hardware references', () => {
  test('known slugs pass', async () => {
    const r = await check(minimal());
    assert.equal(errors(r).length + warnings(r).length, 0, messages(r));
  });

  test('an unknown host is an error, with suggestions', async () => {
    const r = await check({ ...minimal(), hosts: ['korg-nts1'] });
    assert.match(messages(r), /error: hosts\[0\]: `korg-nts1` is not in the shared hardware lists\. Did you mean `korg-nts-1`/);
  });

  test('a manufacturer is not a host, and requires_hardware takes devices only', async () => {
    const r = await check({ ...minimal(), hosts: ['korg'], install: { requires_hardware: ['rp2040'] } });
    assert.match(messages(r), /error: hosts\[0\]: `korg` is a manufacturer \(Korg\), not a device, family or platform/);
    assert.match(messages(r), /error: install\.requires_hardware\[0\]: `rp2040` is a platform \(.*\), not a device/);
  });

  test('every site is checked, in `versions` layers too', async () => {
    const r = await check({
      ...minimal(),
      works_with: [{ device: 'nope-1' }],
      artifacts: [{ file: 'a.bin', host: ['nope-2'], requires_stock: { 'nope-3': '>=1' } }],
      versions: { '1.0': { hosts: ['nope-4'] } },
    });
    const text = messages(r);
    for (const where of ['works_with[0].device: `nope-1`', 'artifacts[0].host[0]: `nope-2`', 'artifacts[0].requires_stock.nope-3: key `nope-3`', 'versions."1.0".hosts[0]: `nope-4`']) {
      assert.ok(text.includes(where), `expected ${where} in\n${text}`);
    }
  });

  test('an alias is an info that ifw fix rewrites to the slug, keeping the object form', async () => {
    const r = await check({ ...minimal(), hosts: [{ device: 'nts-1', tested: [{ version: '1.0', result: 'works' }] }] });
    assert.equal(errors(r).length + warnings(r).length, 0, messages(r));
    assert.ok(infos(r).some((d) => d.path === 'hosts[0].device' && /another name for `korg-nts-1`/.test(d.message) && d.fixable));
    const fixed = await fixText('info.yaml', `schema: ${CORE_URL}\nid: ent_${ID}0\nname: A\nhosts:\n  - device: nts-1 # mine\n    tested: [{ version: "1.0", result: works }]\n`);
    assert.deepEqual(fixed.changes, ['hosts: `nts-1` -> `korg-nts-1`']);
    assert.match(fixed.text, /- device: korg-nts-1 # mine\n {4}tested:/);
  });

  test('a full replacement listing a plugin family warns', async () => {
    const r = await check({ ...minimal(), firmware_type: 'full-replacement', hosts: ['korg-logue-sdk-1'] });
    assert.match(messages(r), /warning: hosts\[0\]: `korg-logue-sdk-1` is a family whose members share plugins/);
    const plugin = await check({ ...minimal(), firmware_type: 'user-plugin', hosts: ['korg-logue-sdk-1'] });
    assert.equal(warnings(plugin).length, 0, messages(plugin));
  });

  test('a device already covered by another host is an info', async () => {
    const r = await check({ ...minimal(), hosts: ['korg-logue-sdk-1', 'korg-nts-1', { device: 'korg-prologue', tested: [{ version: '1.0', result: 'works' }] }] });
    assert.match(messages(r), /info: hosts\[1\]: `korg-nts-1` is already covered by `korg-logue-sdk-1`/);
    assert.doesNotMatch(messages(r), /hosts\[2\]: .*already covered/);
  });

  test('a design\'s slug names the design, which covers builds by other makers', async () => {
    const r = await check({ ...minimal(), hosts: ['ornament-and-crime', 'plum-audio-ocp-x'] });
    assert.match(messages(r), /info: hosts\[1\]: `plum-audio-ocp-x` is already covered by `ornament-and-crime`/);
  });

  test('a family flagged for the firmware type covers nothing', async () => {
    const r = await check({ ...minimal(), firmware_type: 'full-replacement', hosts: ['korg-logue-sdk-1', 'korg-nts-1'] });
    assert.match(messages(r), /warning: hosts\[0\]: `korg-logue-sdk-1` is a family whose members share plugins/);
    assert.doesNotMatch(messages(r), /already covered/);
  });

  test('`.ifw.yaml` defaults are checked too', async () => {
    const r = await check({ schema: 'https://schema.ifw-wg.org/ifw/v1.json', defaults: { hosts: ['not-a-device'] } }, {}, 'defaults');
    assert.match(messages(r), /error: defaults\.hosts\[0\]: `not-a-device` is not in the shared hardware lists/);
  });

  test('checkHardwareRef gives nothing for a current slug or id', () => {
    assert.equal(checkHardwareRef('korg-nts-1'), undefined);
  });
});

describe('ifw hardware', () => {
  test('searches by name and lists matches by type', () => {
    const r = cli(['hardware', 'daisy']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /devices\n[\s\S]*\n\s+daisy-field [\s\S]*\n\s+daisy-seed /);
    // Devices built on a Daisy platform match too.
    assert.match(r.stdout, /noise-engineering-versio/);
    assert.match(r.stdout, /daisy-seed\s+Daisy Seed\s+dev_\w{26}\n\s+by electrosmith; board; dev-board; on daisy-seed/);
    assert.match(r.stdout, /platforms\n[\s\S]*daisy-patch-sm/);
  });

  test('shows form factor and categories, and filters by them', () => {
    assert.match(cli(['hardware', 'korg-prologue']).stdout, /by korg; keyboard; synth/);
    const pedals = cli(['hardware', '--form', 'pedal', '--category', 'controller']).stdout;
    assert.match(pedals, /devices\n/);
    assert.doesNotMatch(pedals, /platforms|manufacturers/);
    for (const line of pedals.split('\n').filter((l) => /^ {4,}by /.test(l))) assert.match(line, /pedal; [a-z-, ]*controller/);
  });

  test('shows relations', () => {
    assert.match(cli(['hardware', 'digitakt-ii']).stdout, /successor to elektron-digitakt/);
    assert.match(cli(['hardware', 'novation', '--type', 'mfr']).stdout, /part of focusrite/);
    assert.match(cli(['hardware', 'se-02']).stdout, /Boutique series; with studio-electronics/);
    const cube = cli(['hardware', 'cube-baby']).stdout;
    assert.match(cube, /also sold as Cuvave Cube Baby/);
    assert.match(cube, /same product as m-vave-cube-baby/);
  });

  test('shows platform options and processors', () => {
    const r = cli(['hardware', 'tbd-16']);
    assert.match(r.stdout, /on esp32-p4; processors: rp2350 \(panel\), esp32-c6 \(wireless\)/);
    assert.match(cli(['hardware', 'norns-shield']).stdout, /on raspberry-pi-3-model-b or raspberry-pi-3-model-b-plus or raspberry-pi-4-model-b/);
  });

  test('finds devices built on a matching platform', () => {
    const r = cli(['hardware', 'ornament', '--type', 'dev']);
    assert.match(r.stdout, /plum-audio-ocp-x\s+Plum Audio OCP X/);
    assert.match(r.stdout, /after-later-audio-uo-c/);
  });

  test('--type and --json', () => {
    const r = cli(['hardware', '--type', 'mfr', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout) as Record<string, { slug: string }[]>;
    assert.deepEqual(Object.keys(out), ['manufacturers']);
    assert.ok(out.manufacturers!.some((m) => m.slug === 'korg'));
  });

  test('the whole index as JSON', () => {
    const r = cli(['hardware', '--json']);
    const out = JSON.parse(r.stdout) as Record<string, { id: string; manufacturer?: string }[]>;
    const nts = out.devices!.find((d) => (d as unknown as { slug: string }).slug === 'korg-nts-1')!;
    assert.match(nts.manufacturer!, /^mfr_/);
  });

  test('says so when nothing matches, and rejects an unknown type', () => {
    assert.match(cli(['hardware', 'zzzz-nothing']).stdout, /Nothing in the shared hardware lists matches/);
    assert.notEqual(cli(['hardware', '--type', 'widget']).status, 0);
  });
});
