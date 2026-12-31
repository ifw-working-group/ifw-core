/** The hardware lists as the site's pages need them: references resolved to names and links. */
import {
  TYPE_DIRS,
  devicesCovered,
  familiesOf,
  loadRegistry,
  type HardwareRecord,
  type HardwareType,
  type Registry,
} from '../../packages/ifw/src/lib/hardware.js';

/** A link to another record. */
export interface Ref {
  name: string;
  slug: string;
  path: string;
}

export interface SiteRecord extends Ref {
  type: HardwareType;
  id: string;
  aliases: string[];
  status: string;
  /** Path in the repo. */
  file: string;
  description?: string;
  /** Fields with one value, in the order the page shows them. */
  facts: { label: string; value?: string; refs?: Ref[] }[];
  soldAs: { name: string; brand: string; url?: string; ref?: Ref }[];
  /** Lists of other records. */
  lists: { title: string; note?: string; refs: Ref[] }[];
  ids: { label: string; value: string }[];
  links: { label: string; url: string }[];
  sources: string[];
  notes?: string;
  /** For the browser's filters and search. */
  maker?: string;
  form?: string;
  categories: string[];
}

export const pathOf = (record: Pick<HardwareRecord, 'type' | 'slug'>): string => `/hardware/${TYPE_DIRS[record.type]}/${record.slug}/`;

const REF_LABELS: Record<string, string> = {
  usb: 'USB',
  usb_vids: 'USB vendor id',
  midi_sysex_id: 'MIDI SysEx id',
  idf_target: 'ESP-IDF target',
  pico_board: 'Pico SDK board',
  libdaisy_board: 'libDaisy board',
  platformio: 'PlatformIO board',
  arduino_fqbn: 'Arduino board',
};

const words = (key: string): string => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const scalar = (value: unknown): string =>
  Array.isArray(value)
    ? value.map(scalar).join(', ')
    : value && typeof value === 'object'
      ? Object.entries(value).map(([key, v]) => (key === 'vid_pid' ? String(v) : `${key.replace(/_/g, ' ')} ${scalar(v)}`)).join(', ')
      : String(value);

const strings = (value: unknown): string[] => (value === undefined ? [] : [value].flat().map(String));

export function siteRecords(reg: Registry = loadRegistry()): SiteRecord[] {
  const ref = (record: HardwareRecord): Ref => ({ name: record.name, slug: record.slug, path: pathOf(record) });
  const refs = (ids: string | string[] | undefined): Ref[] =>
    [ids ?? []].flat().flatMap((id) => {
      const record = reg.byId.get(id);
      return record && record.status !== 'withdrawn' ? [ref(record)] : [];
    });
  const live = reg.records.filter((record) => record.status !== 'withdrawn');
  /** Records that point at `record` in one of their reference fields. */
  const pointingAt = (record: HardwareRecord, field: keyof HardwareRecord['refs'], type?: HardwareType): Ref[] =>
    live.filter((r) => (!type || r.type === type) && [r.refs[field] ?? []].flat().includes(record.id as never)).map(ref);

  return live.map((record) => {
    const { data } = record;
    const facts: SiteRecord['facts'] = [];
    const fact = (label: string, value: unknown) => {
      if (value !== undefined) facts.push({ label, value: scalar(value) });
    };
    const refFact = (label: string, ids: string | string[] | undefined) => {
      const found = refs(ids);
      if (found.length) facts.push({ label, refs: found });
    };

    refFact('Merged into', record.refs.replaced_by);
    refFact('Manufacturer', record.refs.manufacturer);
    refFact('Made with', record.refs.made_with);
    refFact('Part of', record.refs.parent);
    fact('Kind', data.kind);
    fact('Members share', { firmware: 'the same system firmware', plugin: 'plugins, not system firmware', rom: 'programs or ROMs' }[String(data.scope)]);
    fact('Country', data.country && new Intl.DisplayNames('en-GB', { type: 'region' }).of(String(data.country)));
    fact('Series', data.series);
    fact('Form factor', data.form_factor);
    fact('Categories', data.categories);
    refFact('Platform', record.refs.platform);
    refFact('Built with one of', record.refs.platform_options);
    refFact('Based on', record.refs.based_on);
    fact('Core', data.arch);
    for (const processor of record.refs.processors ?? []) {
      const platform = processor.platform && reg.byId.get(processor.platform);
      const label = `Processor (${processor.role}${processor.count && processor.count > 1 ? `, ×${processor.count}` : ''})`;
      if (platform) facts.push({ label, refs: [ref(platform)] });
      else fact(label, processor.name);
    }
    refFact('Revision of', record.refs.variant_of);
    refFact('Follows', record.refs.succeeds);
    refFact('Expands', record.refs.expands);
    fact('Released', data.released);
    if (record.status !== 'active') fact('Status', record.status);

    const lists: SiteRecord['lists'] = [];
    const list = (title: string, found: Ref[], note?: string) => {
      if (found.length) lists.push({ title, note, refs: found });
    };
    if (record.type === 'mfr') {
      list('Devices', pointingAt(record, 'manufacturer', 'dev'));
      list('Made with other makers', pointingAt(record, 'made_with', 'dev'));
      list('Platforms', pointingAt(record, 'manufacturer', 'plt'));
      list('Families', pointingAt(record, 'manufacturer', 'fam'));
      list('Brands it owns', pointingAt(record, 'parent'));
    } else {
      list('Families', familiesOf(record, reg).map(ref), 'Naming a family in `hosts` covers every member.');
      if (record.type === 'fam') list('Members', refs(record.refs.members));
      if (record.type !== 'dev') {
        list('What this covers as a host', devicesCovered(record, reg).map(ref), 'An entry that names this record in `hosts` says it runs on these devices.');
      }
      if (record.type === 'plt' && data.kind !== 'design') {
        list('Devices with this inside', pointingAt(record, 'platform', 'dev').filter((r) => r.slug !== record.slug), 'Firmware for the platform itself doesn’t necessarily run on these: name each device it runs on.');
      }
      list('Platforms built on this', pointingAt(record, 'based_on', 'plt'));
      list('Revisions', pointingAt(record, 'variant_of', 'dev'));
      list('Followed by', pointingAt(record, 'succeeds', 'dev'));
      list('Expanders', pointingAt(record, 'expands', 'dev'));
    }

    return {
      ...ref(record),
      type: record.type,
      id: record.id,
      aliases: record.aliases,
      status: record.status,
      file: `registry/${record.file}`,
      description: typeof data.description === 'string' ? data.description : undefined,
      facts,
      soldAs: (record.refs.sold_as ?? []).map(({ name, brand, device, source_url }) => ({ name, brand, url: source_url, ref: refs(device)[0] })),
      lists,
      ids: Object.entries((data.refs as Record<string, unknown> | undefined) ?? {}).map(([key, value]) => ({ label: REF_LABELS[key] ?? words(key), value: scalar(value) })),
      links: Object.entries((data.links as Record<string, string> | undefined) ?? {}).map(([key, url]) => ({ label: words(key), url })),
      sources: strings(data.sources),
      notes: typeof data.notes === 'string' ? data.notes : undefined,
      maker: refs(record.refs.manufacturer)[0]?.name,
      form: typeof data.form_factor === 'string' ? data.form_factor : undefined,
      categories: strings(data.categories),
    };
  });
}
