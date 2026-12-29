import { defineCommand } from 'citty';
import { join, relative } from 'node:path';
import { fail } from '../lib/args.js';
import {
  CORE_REPO,
  availablePlugins,
  chooseRelease,
  createGithubReleaseClient,
  fetchPluginRelease,
  installFetched,
  installedPlugins,
  installedVersion,
  packPlugin,
  parsePluginSpec,
  pluginReleases,
  pluginRepo,
  uninstall,
  type Candidate,
  type FetchedPlugin,
  type ReleaseClient,
} from '../lib/plugin-install.js';
import { currentSchemaUrl, findPlugin, loadSchemaFile, pluginStore, plugins, reloadPlugins, type Plugin } from '../lib/plugins.js';
import { paint } from '../lib/report.js';
import { createAjv, schemaVersion, type JsonSchema } from '../lib/schema.js';
import { compareVersions } from '../lib/versions.js';

const releasedBy = (repo: string): string => (repo === CORE_REPO ? '' : ` from ${repo}`);

/** Where a plugin came from, for `ifw plugins`. */
export function describeSource(plugin: Plugin): string {
  if (plugin.source.kind === 'installed') return `installed ${plugin.source.from.version}${releasedBy(plugin.source.from.repo)}`;
  if (plugin.source.kind === 'path') return `${plugin.version ? `${plugin.version} ` : ''}from IFW_PLUGIN_PATH`;
  return 'bundled with ifw';
}

const list = defineCommand({
  meta: {
    name: 'list',
    description: 'List site plugins: the bundled one, those installed with `ifw plugins add`, and those in IFW_PLUGIN_PATH, with their extension schemas, publish methods and seeds.',
  },
  args: { json: { type: 'boolean', description: 'Print the manifests as JSON.' } },
  run({ args }) {
    const all = plugins();
    if (args.json) {
      console.log(JSON.stringify(all.map(({ dir: _dir, ...manifest }) => manifest), null, 2));
      return;
    }
    const width = Math.max(...all.map((plugin) => plugin.name.length));
    for (const plugin of all) {
      const url = currentSchemaUrl(plugin);
      const extension = plugin.namespace
        ? `${plugin.namespace} ${url ? `(public, ${schemaVersion(url)})` : '(unsupported: no public schema)'}`
        : 'no extension';
      console.log(
        `${paint('bold', plugin.name.padEnd(width))}  ${extension}  ${paint('dim', `publish: ${plugin.publish?.type ?? 'none'}  seed: ${plugin.seed?.type ?? 'none'}`)}`,
      );
      console.log(`${' '.repeat(width)}  ${paint('dim', describeSource(plugin))}`);
      if (plugin.description) console.log(`${' '.repeat(width)}  ${paint('dim', plugin.description)}`);
    }
    console.log('\nUse a name with `ifw publish <name>`, `ifw schema <name>` or `ifw init --for <name>`.');
    console.log('`ifw plugins available` lists the plugins released from ifw-core, and `ifw plugins add <name>` installs one.');
  },
});

interface Finding {
  ok: boolean;
  message: string;
}

/**
 * What the spec asks of a public extension schema (section 1.2). Exported for
 * tests.
 */
export function checkExtensionSchema(schema: JsonSchema): Finding[] {
  const findings: Finding[] = [];
  try {
    // A fresh strict instance: unknown keywords are reported instead of ignored.
    const ajv = createAjv({ strict: true });
    ajv.opts.strictTypes = false;
    ajv.compile({ ...schema, $id: undefined } as JsonSchema);
    findings.push({ ok: true, message: 'compiles as JSON Schema 2020-12' });
  } catch (error) {
    findings.push({ ok: false, message: `does not compile: ${(error as Error).message}` });
    return findings;
  }

  const id = typeof schema.$id === 'string' ? schema.$id : '';
  if (!/^https:\/\//.test(id)) {
    findings.push({ ok: false, message: '`$id` must be the https URL the schema is published at; blocks name it in `schema`' });
  } else if (schemaVersion(id) === 'unversioned') {
    findings.push({ ok: false, message: `\`$id\` (${id}) must carry the major version and end in \`/v<N>.json\`` });
  } else {
    findings.push({ ok: true, message: `is published at a versioned URL (${schemaVersion(id)})` });
  }

  if (schema.type !== 'object') {
    findings.push({ ok: false, message: 'must describe the block itself: `type` should be `object`' });
  } else {
    findings.push({ ok: true, message: 'describes the block (`type: object`)' });
  }

  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const own = properties.schema;
  if (!own) {
    findings.push({ ok: false, message: 'must allow the `schema` key, which is what marks a block as public' });
  } else if (own.const !== undefined && own.const !== id) {
    findings.push({ ok: false, message: `\`schema\` is pinned to ${String(own.const)}, which is not this schema's \`$id\`` });
  } else {
    findings.push({ ok: true, message: 'allows the `schema` key' });
  }

  const outside = Object.keys(properties).filter((key) => key.startsWith('x-'));
  if (outside.length) {
    findings.push({ ok: false, message: `names other namespaces (${outside.join(', ')}); an extension schema covers its own block only` });
  }
  return findings;
}

const check = defineCommand({
  meta: {
    name: 'check',
    description: 'Check an extension schema file: that it compiles and has what a public extension needs.',
  },
  args: {
    file: { type: 'positional', required: true, description: 'Path of the extension schema.' },
  },
  async run({ args }) {
    let loaded;
    try {
      loaded = await loadSchemaFile(String(args.file));
    } catch (error) {
      return fail((error as Error).message);
    }
    const findings = checkExtensionSchema(loaded.schema);
    console.log(paint('bold', String(args.file)));
    for (const finding of findings) {
      console.log(`  ${finding.ok ? paint('green', '✔') : paint('red', '✖')} ${finding.message}`);
    }
    if (findings.some((finding) => !finding.ok)) process.exitCode = 1;
  },
});


/** Overridable for tests. */
let releaseClient: () => ReleaseClient = createGithubReleaseClient;
export function setReleaseClient(make: () => ReleaseClient): void {
  releaseClient = make;
}

function report(fetched: FetchedPlugin, repo: string, previous: string | undefined): void {
  const { manifest } = fetched;
  const change = previous && previous !== manifest.version ? ` (was ${previous})` : '';
  console.log(`${paint('green', '✔')} ${manifest.name} ${manifest.version}${change}${releasedBy(repo)}`);
  const url = currentSchemaUrl({ ...manifest, dir: '', source: { kind: 'bundled' } });
  const extension = manifest.namespace ? `${manifest.namespace}${url ? ` (${schemaVersion(url)})` : ''}` : 'no extension';
  console.log(paint('dim', `  ${extension}  publish: ${manifest.publish?.type ?? 'none'}  seed: ${manifest.seed?.type ?? 'none'}${manifest.checks ? '  checks: yes' : ''}`));
}

const available = defineCommand({
  meta: { name: 'available', description: 'List the plugins released from ifw-core, with their newest versions.' },
  args: { json: { type: 'boolean', description: 'Print them as JSON.' } },
  async run({ args }) {
    const repo = pluginRepo();
    try {
      const newest = availablePlugins(pluginReleases(await releaseClient().releases(repo)));
      if (args.json) {
        console.log(JSON.stringify(newest.map(({ name, version, release }) => ({ name, version, tag: release.tag })), null, 2));
        return;
      }
      if (!newest.length) return console.log(`No plugins have been released from ${repo} yet.`);
      const installed = new Map(installedPlugins().map((plugin) => [plugin.name, plugin.from.version]));
      const width = Math.max(...newest.map((candidate) => candidate.name.length));
      for (const { name, version } of newest) {
        const have = installed.get(name);
        const state = have === undefined ? '' : have === version ? '  installed' : `  installed: ${have}`;
        console.log(`${paint('bold', name.padEnd(width))}  ${version}${paint('dim', state)}`);
      }
      console.log('\nInstall one with `ifw plugins add <name>`.');
    } catch (error) {
      return fail(`could not read ${repo}'s releases: ${(error as Error).message}`);
    }
  },
});

const add = defineCommand({
  meta: { name: 'add', description: 'Install a plugin released from ifw-core: the newest version, or the one named.' },
  args: {
    plugin: { type: 'positional', required: true, description: '`<name>`, or `<name>@<version>`. See `ifw plugins available`.' },
  },
  async run({ args }) {
    const spec = parsePluginSpec(String(args.plugin));
    if (!spec) return fail(`\`${String(args.plugin)}\` is not a plugin name, or \`<name>@<version>\`. See \`ifw plugins available\`.`);
    const repo = pluginRepo();
    const client = releaseClient();
    try {
      const candidate = chooseRelease(pluginReleases(await client.releases(repo)), repo, spec);
      const current = installedVersion(candidate.name);
      if (current && current.repo.toLowerCase() !== repo.toLowerCase()) {
        return fail(`${candidate.name} is installed from ${current.repo}'s releases. Remove it first: \`ifw plugins remove ${candidate.name}\`.`);
      }
      const fetched = await fetchPluginRelease(client, repo, candidate);
      await installFetched(repo, fetched);
      reloadPlugins();
      report(fetched, repo, current?.version);
      if (findPlugin(candidate.name)?.source.kind === 'path') {
        console.log(paint('yellow', `  IFW_PLUGIN_PATH has its own ${candidate.name}, which is the one ifw uses while it is set.`));
      }
    } catch (error) {
      return fail((error as Error).message);
    }
  },
});

const update = defineCommand({
  meta: { name: 'update', description: 'Update installed plugins to their newest release.' },
  args: {
    names: { type: 'positional', required: false, description: 'Plugins to update (default: every installed one).' },
  },
  async run({ args }) {
    const installed = installedPlugins();
    const wanted = (args._ as string[]).length ? (args._ as string[]) : installed.map((plugin) => plugin.name);
    if (!wanted.length) return console.log('No plugins are installed. See `ifw plugins available`.');
    const client = releaseClient();
    const releases = new Map<string, Promise<Candidate[]>>();
    let failed = false;
    for (const name of wanted) {
      const plugin = installed.find((candidate) => candidate.name === name);
      if (!plugin) {
        console.error(paint('red', `✖ ${name} is not installed with \`ifw plugins add\`, so there is nothing to update.`));
        failed = true;
        continue;
      }
      const { from } = plugin;
      try {
        if (!releases.has(from.repo)) releases.set(from.repo, client.releases(from.repo).then(pluginReleases));
        const candidate = chooseRelease(await releases.get(from.repo)!, from.repo, { name });
        if (compareVersions(candidate.version, from.version)! <= 0) {
          console.log(`${paint('dim', '·')} ${name} ${from.version} is the newest release`);
          continue;
        }
        const fetched = await fetchPluginRelease(client, from.repo, candidate);
        await installFetched(from.repo, fetched);
        report(fetched, from.repo, from.version);
      } catch (error) {
        console.error(paint('red', `✖ ${name}: ${(error as Error).message}`));
        failed = true;
      }
    }
    reloadPlugins();
    if (failed) process.exitCode = 1;
  },
});

const remove = defineCommand({
  meta: { name: 'remove', description: 'Remove a plugin installed with `ifw plugins add`.' },
  args: { name: { type: 'positional', required: true, description: 'The plugin.' } },
  async run({ args }) {
    const name = String(args.name);
    if (await uninstall(name)) {
      reloadPlugins();
      console.log(`${paint('green', '✔')} removed ${name}`);
      const still = findPlugin(name);
      if (still) console.log(paint('dim', `  ${name} is still available: ${describeSource(still)}.`));
      return;
    }
    const other = findPlugin(name);
    if (other) return fail(`${name} is ${describeSource(other)}, not installed with \`ifw plugins add\`, so it can't be removed here.`);
    return fail(`no plugin named ${name} is installed (${pluginStore()}).`);
  },
});

const pack = defineCommand({
  meta: {
    name: 'pack',
    description: "Lay a plugin folder out as the assets of its release, flat, with the package's version written in. Bumpy's publish step runs it.",
  },
  args: {
    dir: { type: 'positional', required: false, default: '.', description: 'The plugin folder (default: the current one).' },
    out: { type: 'string', description: 'Where to write the assets (default: `.release/` in the plugin folder). Emptied first.' },
  },
  async run({ args }) {
    const dir = String(args.dir);
    const out = args.out ? String(args.out) : join(dir, '.release');
    try {
      const result = await packPlugin(dir, out);
      let bad = false;
      for (const [url, file] of Object.entries(result.manifest.schemas ?? {})) {
        const { schema } = await loadSchemaFile(join(out, file));
        if (schema.$id !== url) {
          console.error(paint('red', `✖ ${file}: its \`$id\` is ${String(schema.$id)}, but plugin.json lists it as ${url}`));
          bad = true;
        }
        for (const finding of checkExtensionSchema(schema).filter((f) => !f.ok)) {
          console.error(paint('red', `✖ ${file}: ${finding.message}`));
          bad = true;
        }
      }
      if (bad) {
        process.exitCode = 1;
        return console.error('Fix the schema before it is released.');
      }
      const shown = relative(process.cwd(), out) || '.';
      console.log(`${paint('green', '✔')} ${result.tag}: ${result.assets.length} asset${result.assets.length === 1 ? '' : 's'} in ${shown}/`);
      for (const asset of result.assets) console.log(paint('dim', `  ${asset}`));
    } catch (error) {
      return fail((error as Error).message);
    }
  },
});

export default defineCommand({
  meta: { name: 'plugins', description: 'List, install, update or remove site plugins, lay one out for release, or check an extension schema.' },
  default: 'list',
  subCommands: { list, available, add, update, remove, pack, check },
});
