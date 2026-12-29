import { defineCommand } from 'citty';
import { fail } from '../lib/args.js';
import { bundledSchema, currentSchemaUrl, findPlugin, plugins } from '../lib/plugins.js';
import { SCHEMA_NAMES, loadSpecSchema, type SchemaName } from '../lib/schema.js';

const ALIASES: Record<string, SchemaName> = {
  info: 'info',
  'info.yaml': 'info',
  ifw: 'ifw',
  '.ifw.yaml': 'ifw',
  defaults: 'ifw',
  hardware: 'hardware',
  mfr: 'mfr',
  manufacturer: 'mfr',
  dev: 'dev',
  device: 'dev',
  fam: 'fam',
  family: 'fam',
  plt: 'plt',
  platform: 'plt',
};

export default defineCommand({
  meta: {
    name: 'schema',
    description: "Print a JSON Schema: the spec's (info.yaml, .ifw.yaml or a hardware list record), or a bundled extension's.",
  },
  args: {
    name: {
      type: 'positional',
      required: false,
      description: `\`info\` (default), \`ifw\`, a hardware record type (\`mfr\`, \`dev\`, \`fam\`, \`plt\`) or \`hardware\`; or a bundled extension by namespace or plugin name (\`x-examplesite\`).`,
    },
  },
  run({ args }) {
    const name = args.name ? String(args.name) : 'info';
    const spec = ALIASES[name];
    if (spec) {
      console.log(JSON.stringify(loadSpecSchema(spec), null, 2));
      return;
    }
    const plugin = findPlugin(name);
    const url = plugin && currentSchemaUrl(plugin);
    if (!plugin || !url) {
      const known = plugins()
        .filter((candidate) => currentSchemaUrl(candidate))
        .map((candidate) => candidate.namespace)
        .join(', ');
      return fail(`no schema called \`${name}\`. The spec's: ${SCHEMA_NAMES.join(', ')}. Extensions ifw has: ${known || 'none'}. \`ifw plugins available\` lists the plugins you can install.`);
    }
    console.log(JSON.stringify(bundledSchema(url), null, 2));
  },
});
