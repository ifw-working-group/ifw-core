import { defineCommand } from 'citty';
import { fail } from '../lib/args.js';
import {
  TYPE_DIRS,
  TYPE_NAMES,
  devicesCovered,
  familiesOf,
  hardwareIndex,
  mainDeviceOf,
  registry,
  registrySeeded,
  searchHardware,
  type HardwareRecord,
  type HardwareType,
} from '../lib/hardware.js';
import { paint } from '../lib/report.js';
import { HARDWARE_TYPES } from '../lib/schema.js';

const TYPE_ALIASES: Record<string, HardwareType> = {
  mfr: 'mfr',
  manufacturer: 'mfr',
  manufacturers: 'mfr',
  dev: 'dev',
  device: 'dev',
  devices: 'dev',
  fam: 'fam',
  family: 'fam',
  families: 'fam',
  plt: 'plt',
  platform: 'plt',
  platforms: 'plt',
};

export default defineCommand({
  meta: {
    name: 'hardware',
    description: 'Search the shared hardware lists: the manufacturers, devices, families and platforms `hosts` and `works_with` name. `ifw hardware update` installs their newest release.',
  },
  args: {
    query: { type: 'positional', required: false, description: 'Text to look for in slugs, aliases, names, ids, manufacturers and the other names a device is sold under. Omit to list everything. `update` instead gets the newest lists.' },
    type: { type: 'string', description: 'Only one type: mfr, dev, fam or plt.' },
    form: { type: 'string', description: 'Only devices of this form factor (eurorack, pedal, rack, keyboard…).' },
    category: { type: 'string', description: 'Only devices in this category (synth, sampler, effects, controller…).' },
    json: { type: 'boolean', description: 'Print the matching records as JSON, references normalised to ids (with no query: the whole index).' },
  },
  async run({ args }) {
    // Not a citty subcommand: a command with those takes no free text, and this one takes a search.
    if (args._.length === 1 && args._[0] === 'update') return (await import('./hardware-update.js')).updateHardware();
    let types: HardwareType[] = HARDWARE_TYPES;
    if (args.type) {
      const type = TYPE_ALIASES[String(args.type).toLowerCase()];
      if (!type) return fail(`no hardware type \`${args.type}\`: use mfr, dev, fam or plt`);
      types = [type];
    }
    const reg = registry();
    if (!registrySeeded(reg)) {
      console.log(paint('dim', `No hardware lists found at ${reg.dir} (or the directory IFW_REGISTRY names).`));
      return;
    }
    const about = reg.version && reg.version !== '0.0.0' ? ` (version ${reg.version})` : '';
    const query = args.query ? String(args.query) : '';
    if (args.form || args.category) types = ['dev'];
    const found = searchHardware(query, types, reg).filter(
      (r) =>
        (!args.form || r.data.form_factor === String(args.form)) &&
        (!args.category || (Array.isArray(r.data.categories) && r.data.categories.includes(String(args.category)))),
    );

    if (args.json) {
      if (!query && types.length === HARDWARE_TYPES.length) {
        console.log(JSON.stringify(hardwareIndex(reg), null, 2));
        return;
      }
      const ids = new Set(found.map((r) => r.id));
      const index = hardwareIndex(reg);
      const out: Record<string, unknown[]> = {};
      for (const type of types) out[TYPE_DIRS[type]] = index[TYPE_DIRS[type]]!.filter((r) => ids.has(String(r.id)));
      console.log(JSON.stringify(out, null, 2));
      return;
    }

    if (!found.length) {
      console.log(`Nothing in the shared hardware lists matches \`${query}\`${about}. \`ifw hardware update\` gets the newest; to add hardware, open an issue on the spec repo.`);
      return;
    }
    const slug = (id: string | undefined) => (id ? reg.byId.get(id)?.slug : undefined);
    const describe = (record: HardwareRecord): string => {
      const facts: string[] = [];
      if (record.refs.manufacturer) facts.push(`by ${slug(record.refs.manufacturer)}`);
      if (typeof record.data.form_factor === 'string') facts.push(record.data.form_factor);
      if (Array.isArray(record.data.categories)) facts.push(record.data.categories.join(', '));
      if (record.type === 'plt' && typeof record.data.kind === 'string') facts.push(record.data.kind);
      if (typeof record.data.kind === 'string' && record.type === 'mfr') facts.push(record.data.kind);
      if (record.refs.parent) facts.push(`part of ${slug(record.refs.parent)}`);
      if (typeof record.data.series === 'string') facts.push(`${record.data.series} series`);
      if (record.refs.made_with) facts.push(`with ${record.refs.made_with.map(slug).join(', ')}`);
      if (record.refs.variant_of) facts.push(`variant of ${slug(record.refs.variant_of)}`);
      if (record.refs.succeeds) facts.push(`successor to ${slug(record.refs.succeeds)}`);
      if (record.refs.sold_as?.length) facts.push(`also sold as ${record.refs.sold_as.map((s) => `${s.brand} ${s.name}`).join(', ')}`);
      const main = record.type === 'dev' ? mainDeviceOf(record, reg) : undefined;
      if (main) facts.push(`same product as ${main.slug}`);
      if (record.refs.expands) facts.push(`expands ${record.refs.expands.map(slug).join(', ')}`);
      if (record.refs.platform) facts.push(`on ${slug(record.refs.platform)}`);
      if (record.refs.platform_options) facts.push(`on ${record.refs.platform_options.map(slug).join(' or ')}`);
      if (record.refs.processors?.length) {
        const named = record.refs.processors.map((p) => `${p.count ? `${p.count}× ` : ''}${p.platform ? slug(p.platform) : p.name} (${p.role})`);
        facts.push(`processors: ${named.join(', ')}`);
      }
      if (record.refs.based_on) facts.push(`on ${slug(record.refs.based_on)}`);
      const SHARES: Record<string, string> = { firmware: 'shares firmware', plugin: 'shares plugins', rom: 'shares ROMs' };
      if (record.type === 'fam' && typeof record.data.scope === 'string') facts.push(SHARES[record.data.scope] ?? `shares ${record.data.scope}`);
      if (record.refs.members) facts.push(`members: ${record.refs.members.map(slug).join(', ')}`);
      if (record.type === 'plt' && record.data.kind === 'design') {
        const covered = devicesCovered(record, reg);
        if (covered.length) facts.push(`built by: ${covered.map((d) => d.slug).join(', ')}`);
      }
      const families = record.type === 'dev' || record.type === 'plt' ? familiesOf(record, reg) : [];
      if (families.length) facts.push(`in ${families.map((f) => f.slug).join(', ')}`);
      if (record.aliases.length) facts.push(`also: ${record.aliases.join(', ')}`);
      if (record.refs.replaced_by) facts.push(`merged into ${slug(record.refs.replaced_by)}`);
      if (record.status !== 'active') facts.push(record.status);
      return facts.join('; ');
    };
    for (const type of types) {
      const records = found.filter((r) => r.type === type).sort((a, b) => a.slug.localeCompare(b.slug));
      if (!records.length) continue;
      console.log(paint('bold', `${TYPE_NAMES[type]}s`.replace(/ys$/, 'ies')));
      const width = Math.max(...records.map((r) => r.slug.length));
      for (const record of records) {
        console.log(`  ${paint('bold', record.slug.padEnd(width))}  ${record.name}  ${paint('dim', record.id)}`);
        const facts = describe(record);
        if (facts) console.log(`  ${' '.repeat(width)}  ${paint('dim', facts)}`);
      }
    }
    if (types.some((t) => t !== 'mfr')) {
      console.log(paint('dim', '\n`hosts` and `works_with` take a device, family or platform slug (or id). Manufacturers are never hosts.'));
    }
  },
});
