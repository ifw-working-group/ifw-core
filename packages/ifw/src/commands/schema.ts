import { defineCommand } from 'citty';
import { fail } from '../lib/args.js';
import { bundledSchema, currentSchemaUrl, findPlugin, plugins } from '../lib/plugins.js';
import { SPEC_FILES, loadSpecSchema, type SpecFile } from '../lib/schema.js';

const ALIASES: Record<string, SpecFile> = {
  info: 'info',
  'info.yaml': 'info',
  ifw: 'ifw',
  '.ifw.yaml': 'ifw',
  defaults: 'ifw',
  lock: 'info-lock',
  'info-lock': 'info-lock',
  'info-lock.yaml': 'info-lock',
};

export default defineCommand({
  meta: {
    name: 'schema',
    description: "Print a JSON Schema: the spec's (info.yaml, .ifw.yaml or info-lock.yaml), or a bundled extension's.",
  },
  args: {
    name: {
      type: 'positional',
      required: false,
      description: `\`info\` (default), \`ifw\` or \`lock\`; or a bundled extension by namespace or plugin name (\`x-examplesite\`).`,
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
      return fail(`no schema called \`${name}\`. The spec's: ${SPEC_FILES.join(', ')}. Bundled extensions: ${known || 'none'}.`);
    }
    console.log(JSON.stringify(bundledSchema(url), null, 2));
  },
});
