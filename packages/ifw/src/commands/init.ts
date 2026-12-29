import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { cancel, confirm, intro, isCancel, multiselect, select, text } from '@clack/prompts';
import { defineCommand } from 'citty';
import { stringify } from 'yaml';
import { collectFlag, fail } from '../lib/args.js';
import { LOGO } from '../lib/banner.js';
import { detectProject, type Detected } from '../lib/detect.js';
import { ENTRY_FILENAMES, findInfoFile, parseInfo } from '../lib/document.js';
import { checkHardwareRef, registrySeeded } from '../lib/hardware.js';
import { pinId, type PinnedId } from '../lib/identity.js';
import { DISCOVERY_TOPIC } from '../lib/paths.js';
import { bundledSchema, currentSchemaUrl, findPlugin, plugins, type Plugin } from '../lib/plugins.js';
import { fetchSeed, type Seed, type SeedOptions } from '../lib/seed.js';
import { paint, report } from '../lib/report.js';
import { spdxProblem } from '../lib/checks.js';
import { defaultsChain, defaultsOf, loadRepo } from '../lib/repo.js';
import { resolveEntry } from '../lib/resolve.js';
import { coreDef, coreSchemaUrl, entryFields, type JsonSchema } from '../lib/schema.js';
import { loadInfo } from '../lib/document.js';
import { detectAgents, installSkills } from '../lib/skills.js';
import { validateDocument } from '../lib/validate.js';
import { parseVersion } from '../lib/versions.js';

type Json = Record<string, unknown>;

/** Raised when the user cancels a prompt. */
class Cancelled extends Error {}

export interface Draft {
  name: string;
  kind?: string;
  summary?: string;
  authors: { name: string; url?: string }[];
  license: string;
  /** What it runs on: for firmware, required; for a tool, boards it runs on as firmware. */
  hosts: string[];
  /** Tools: the devices it is for, as `works_with` items. */
  worksWith: Json[];
  /** Fields a `.ifw.yaml` above already sets, so this file leaves them out. */
  inherited: string[];
  firmwareType?: string;
  toolRole?: string[];
  runtime?: string[];
  /** Pinned entry id. */
  id?: string;
  /** The newest tag, shown as a comment: the default `recommended_version`. */
  newestTag?: string;
  /** False when the directory has no git remote, so the hosting repo is not known yet. */
  hasRemote: boolean;
  /** The repo has other entries, so this one claims its releases with `release_tags`. */
  monorepo?: boolean;
  /** Field -> the site whose seed gave its value. Written with a `# from <site>: check` mark. */
  seeded: Map<string, string>;
  /** Other core fields a seed gave, written as they came. */
  extra: Json;
  /** The seeds used, for the header comment and the site's prose next to `summary`. */
  seeds: Seed[];
}

const obj = (value: unknown): Json => (value && typeof value === 'object' ? (value as Json) : {});
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** The allowed values of an entry field (or of its list items), from the spec's schema. */
function enumOf(field: string): string[] {
  if (field === 'kind') return list(obj(coreDef('kind')).enum);
  const property = obj(obj(obj(coreDef('overridable')).properties)[field]);
  return list(property.enum ?? obj(property.items).enum).filter((value) => value !== 'null');
}

const HARDWARE_REF = new RegExp(String(obj(coreDef('hardwareRef')).pattern ?? '.'));

const scalar = (value: unknown): string => stringify(value, { lineWidth: 0 }).trimEnd();
const flow = (values: string[]): string => `[${values.map(scalar).join(', ')}]`;
const flowItem = (item: Json): string =>
  `{ ${Object.entries(item).map(([key, value]) => `${key}: ${Array.isArray(value) ? flow(value.map(String)) : scalar(value)}`).join(', ')} }`;
const devicesOf = (items: Json[]): string[] => items.flatMap((item) => (typeof item.device === 'string' ? [item.device] : []));

/** `text` with the mark of the site that seeded `field`, if one did. */
function seededMark(draft: Draft, field: string, text: string): string {
  const site = draft.seeded.get(field);
  return site ? `${text}  # from ${site}: check` : text;
}

/** Words of `text` as comment lines of at most `width` characters. */
function wrap(text: string, prefix: string, width = 78): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (line && prefix.length + line.length + 1 + word.length > width) {
      lines.push(`${prefix}${line}`);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(`${prefix}${line}`);
  return lines;
}

function mark(text: string, todo?: string): string {
  return todo ? `${text}  # TODO: ${todo}` : text;
}

function comment(text: string, prefix = '# '): string[] {
  return text
    .replace(/`/g, '')
    .split('\n')
    .map((line) => `${prefix}${line}`.trimEnd());
}

/** A commented stub of a site's `x-<site>` block, built from its public schema. */
function pluginStub(plugin: Plugin, schema: JsonSchema): string[] {
  const namespace = plugin.namespace!;
  const properties = obj(schema.properties);
  const required = new Set(list(schema.required));
  const title = plugin.title ?? plugin.name;
  const lines = [
    '',
    `# ${title}${plugin.illustrative ? ' (illustrative site)' : ''}: optional. Remove the leading "# " from the block and the fields you use.`,
    `# ${namespace}:`,
  ];
  for (const [key, raw] of Object.entries(properties)) {
    const property = obj(raw);
    if (key === 'schema' && typeof property.const === 'string') {
      lines.push(`#   schema: ${property.const}  # marks the block as a public extension, so tools check it`);
      continue;
    }
    const notes: string[] = [];
    if (typeof property.description === 'string') notes.push(property.description);
    const choices = list(property.enum);
    if (choices.length) notes.push(`One of: ${choices.join(', ')}.`);
    for (const note of notes) lines.push(...comment(note, '#   # '));
    lines.push(mark(`#   ${key}:`, required.has(key) ? 'required when the block is used' : undefined));
  }
  return lines;
}

function yamlFile(draft: Draft, schemaUrl: string, stubs: string[][]): string {
  const kinds = enumOf('kind');
  const has = (field: string) => draft.inherited.includes(field);
  const out: string[] = [`# yaml-language-server: $schema=${schemaUrl}`, `schema: ${schemaUrl}`];
  if (draft.id) out.push(`id: ${draft.id}  # permanent; never edit`);
  const seededSites = [...new Set(draft.seeded.values())];
  for (const seed of draft.seeds.filter((candidate) => seededSites.includes(candidate.site))) {
    out.push(
      ...wrap(
        `Started from ${seed.site}'s listing${seed.url ? ` (${seed.url})` : ''}. A value marked "from ${seed.site}" is the site's, not yet yours: check it, then delete the mark.`,
        '# ',
      ),
    );
  }
  out.push(seededMark(draft, 'name', `name: ${scalar(draft.name)}`));
  if (!has('kind')) out.push(draft.kind ? seededMark(draft, 'kind', `kind: ${scalar(draft.kind)}`) : mark('kind: ""', `set to ${kinds.join(' or ')}`));
  if (!has('summary')) {
    for (const seed of draft.seeds.filter((candidate) => candidate.description)) {
      out.push(...wrap(`${seed.site} describes it as follows. That is the site's prose, for reference only: summary is yours.`, '# '), ...wrap(seed.description!, '#   '));
    }
    out.push(
      draft.summary
        ? seededMark(draft, 'summary', `summary: ${scalar(draft.summary)}`)
        : mark('summary: ""', 'what it does, in one plain sentence; describe, do not judge'),
    );
  }
  if (!has('authors')) {
    out.push(seededMark(draft, 'authors', 'authors:'));
    if (draft.authors.length) {
      for (const author of draft.authors) {
        out.push(`  - name: ${scalar(author.name)}`);
        if (author.url) out.push(`    url: ${scalar(author.url)}`);
      }
    } else {
      out.push(mark('  - name: ""', "your name or your project's"));
    }
  }
  if (!has('license')) {
    out.push(
      draft.license === 'unspecified'
        ? mark('license: unspecified', 'an SPDX expression such as MIT or GPL-3.0-only, or proprietary')
        : seededMark(draft, 'license', `license: ${scalar(draft.license)}`),
    );
  }

  const slugs = 'device, variant or platform slugs in kebab-case, for example korg-nts-1';
  if (draft.kind === 'tool') {
    if (!has('works_with')) {
      out.push(
        draft.worksWith.length
          ? seededMark(draft, 'works_with', `works_with: [${draft.worksWith.map(flowItem).join(', ')}]`)
          : mark('works_with: []', `the devices it is for, as { device: <slug> }: ${slugs}`),
      );
    }
    if (!has('hosts')) {
      out.push(draft.hosts.length ? seededMark(draft, 'hosts', `hosts: ${flow(draft.hosts)}`) : '# hosts: []  # only boards the tool itself runs on as firmware');
    }
  } else {
    if (!has('hosts')) {
      out.push(draft.hosts.length ? seededMark(draft, 'hosts', `hosts: ${flow(draft.hosts)}`) : mark('hosts: []', `${slugs}; the one you first wrote for goes first`));
    }
    // Only a seed gives firmware `works_with`.
    if (!has('works_with') && draft.worksWith.length) out.push(seededMark(draft, 'works_with', `works_with: [${draft.worksWith.map(flowItem).join(', ')}]`));
  }

  if (draft.kind === 'firmware' && !has('firmware_type')) {
    out.push(
      draft.firmwareType
        ? seededMark(draft, 'firmware_type', `firmware_type: ${scalar(draft.firmwareType)}`)
        : `# firmware_type: ${enumOf('firmware_type').join(' | ')}`,
    );
  } else if (draft.kind === 'tool') {
    if (!has('tool_role')) {
      out.push(draft.toolRole?.length ? seededMark(draft, 'tool_role', `tool_role: ${flow(draft.toolRole)}`) : `# tool_role: [${enumOf('tool_role').join(' | ')}]`);
    }
    if (!has('runtime')) {
      out.push(draft.runtime?.length ? seededMark(draft, 'runtime', `runtime: ${flow(draft.runtime)}`) : `# runtime: [${enumOf('runtime').join(' | ')}]`);
    }
  } else if (!draft.kind) {
    out.push('# Once `kind` is set, add firmware_type (firmware), or tool_role and runtime (tool).');
  }

  // Other core fields a seed gave, each marked on its first line.
  for (const [field, value] of Object.entries(draft.extra)) {
    if (has(field)) continue;
    const [first, ...rest] = stringify({ [field]: value }, { lineWidth: 0 }).trimEnd().split('\n');
    out.push(seededMark(draft, field, first!), ...rest);
  }

  if (draft.monorepo) {
    const slug = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'entry';
    out.push(mark(`# release_tags: "${slug}-v*"`, 'this repo has other entries, so this one gets only the releases whose tag matches; the * is the version'));
  }
  out.push('');
  if (draft.inherited.length) out.push(`# From .ifw.yaml defaults, so not repeated here: ${draft.inherited.join(', ')}.`);
  out.push(
    '# Not written here, because consumers read them from the repo and its forge: the repo',
    `# URL, releases, asset hashes and activity. The recommended version is the newest release`,
    `# that isn't a pre-release${draft.newestTag && !parseVersion(draft.newestTag)?.prerelease.length ? ` (now ${draft.newestTag})` : ''};`,
    '# set `recommended_version` only when it should be another one.',
  );
  if (!draft.hasRemote && draft.extra.source === undefined) {
    out.push('# This directory has no git remote yet. If the code will live somewhere other than', '# the repo that holds this file, set `source`.');
  }

  const shown = new Set([
    'schema', 'id', 'name', 'kind', 'summary', 'authors', 'license', 'hosts', 'works_with', 'firmware_type', 'tool_role', 'runtime',
    ...draft.inherited,
    ...Object.keys(draft.extra),
  ]);
  const more = entryFields().filter((key) => !shown.has(key));
  out.push(`# More you can add (see \`ifw schema\`): ${more.join(', ')}.`);

  for (const stub of stubs) out.push(...stub);
  return `${out.join('\n')}\n`;
}

async function ask<T>(prompt: Promise<T>): Promise<Exclude<T, symbol>> {
  const answer = await prompt;
  if (isCancel(answer)) throw new Cancelled();
  return answer as Exclude<T, symbol>;
}

const options = (values: string[]) => values.map((value) => ({ value, label: value }));

const slugList = (value: string): string[] => [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))];

function checkSlugs(value: string | undefined, required: boolean): string | undefined {
  const items = slugList(value ?? '');
  if (required && !items.length) return 'At least one is required.';
  const bad = items.find((item) => !HARDWARE_REF.test(item));
  if (bad) return `\`${bad}\` is not a kebab-case slug such as korg-nts-1.`;
  if (!registrySeeded()) return undefined;
  for (const item of items) {
    const finding = checkHardwareRef(item);
    // An alias is fine here: `ifw fix` turns it into the slug later.
    if (finding?.severity === 'error') return finding.message.replace(/; to add hardware.*$/, '.');
  }
  return undefined;
}

/**
 * Runs the prompts and fills `draft` in place. `origin` names where a field's
 * default came from (a file in the repo, or a site's seed). A seeded value the
 * author has been asked about loses its mark: they have checked it.
 */
async function prompts(draft: Draft, summaryLimit: number, kindGiven: boolean, origin: (field: string) => string | undefined): Promise<void> {
  const has = (field: string) => draft.inherited.includes(field);
  const from = (field: string, message: string): string => {
    const source = origin(field);
    return source ? `${message} ${paint('dim', `(default from ${source})`)}` : message;
  };
  const asked = (field: string) => draft.seeded.delete(field);

  draft.name = (await ask(text({ message: from('name', 'Project name'), initialValue: draft.name, validate: (v) => (!v?.trim() ? 'Required.' : undefined) }))).trim();
  asked('name');

  if (!kindGiven && !has('kind')) {
    draft.kind = await ask(
      select({ message: from('kind', 'Kind: does it run on the device (firmware), or support one from elsewhere (tool)?'), options: options(enumOf('kind')), initialValue: draft.kind }),
    );
    asked('kind');
  }

  if (!has('summary')) {
    for (const seed of draft.seeds.filter((candidate) => candidate.description)) {
      console.log(paint('dim', `${seed.site} describes it as: "${seed.description}"\nThat is the site's prose: write your own.`));
    }
    draft.summary = (
      await ask(
        text({
          message: from('summary', `Summary: what it does, in plain words, without judging it (up to ${summaryLimit} characters)`),
          initialValue: draft.summary ?? '',
          validate: (v) => (!v?.trim() ? 'Required.' : v.length > summaryLimit ? `${summaryLimit} characters or fewer.` : undefined),
        }),
      )
    ).trim();
    asked('summary');
  }

  if (draft.kind === 'tool') {
    if (!has('works_with')) {
      const before = devicesOf(draft.worksWith);
      const devices = slugList(
        await ask(
          text({
            message: from('works_with', 'Works with: the devices it is for, comma-separated slugs (for example korg-nts-1)'),
            placeholder: 'korg-nts-1',
            initialValue: before.join(', '),
            validate: (v) => checkSlugs(v, false),
          }),
        ),
      );
      // Unchanged: keep the items as they were, with any `role` or `entry`.
      if (devices.join() !== before.join()) draft.worksWith = devices.map((device) => ({ device }));
      asked('works_with');
    }
    if (!has('hosts')) {
      draft.hosts = slugList(
        await ask(
          text({
            message: from('hosts', 'Hosts: boards it runs on as firmware itself, if any (blank for none)'),
            initialValue: draft.hosts.join(', '),
            validate: (v) => checkSlugs(v, false),
          }),
        ),
      );
      asked('hosts');
    }
  } else if (!has('hosts')) {
    draft.hosts = slugList(
      await ask(
        text({
          message: from('hosts', 'Hosts: devices, variants or platforms it runs on, comma-separated slugs, the one you first wrote for first'),
          placeholder: 'korg-nts-1',
          initialValue: draft.hosts.join(', '),
          validate: (v) => checkSlugs(v, true),
        }),
      ),
    );
    asked('hosts');
  }

  if (!has('license')) {
    draft.license = (
      await ask(
        text({
          message: from('license', 'License: an SPDX expression (MIT, GPL-3.0-only), or proprietary / unspecified'),
          initialValue: draft.license,
          validate: (v) => (v?.trim() ? spdxProblem(v.trim()) : 'Required.'),
        }),
      )
    ).trim();
    asked('license');
  }

  if (!draft.authors.length && !has('authors')) {
    const author = (await ask(text({ message: 'Author name (blank to fill in later)', initialValue: '' }))).trim();
    if (author) draft.authors.push({ name: author });
  }
  if (draft.kind === 'firmware' && !has('firmware_type')) {
    draft.firmwareType = await ask(
      select({ message: from('firmware_type', 'Firmware type'), options: options(enumOf('firmware_type')), initialValue: draft.firmwareType }),
    );
    asked('firmware_type');
  } else if (draft.kind === 'tool') {
    if (!has('tool_role')) {
      draft.toolRole = await ask(
        multiselect({ message: from('tool_role', 'Tool role (space to select)'), options: options(enumOf('tool_role')), initialValues: draft.toolRole, required: true }),
      );
      asked('tool_role');
    }
    if (!has('runtime')) {
      draft.runtime = await ask(
        multiselect({ message: from('runtime', 'Runtime: where it runs'), options: options(enumOf('runtime')), initialValues: draft.runtime, required: true }),
      );
      asked('runtime');
    }
  }
}

/** What happened to one field a seed offered, when it was not used. */
export interface Passed {
  site: string;
  field: string;
  why: string;
}

/**
 * Fills the gaps in `draft` from `seeds`, in order: the first site to give a
 * field wins. `fixed` holds the fields already settled by the repo or a flag;
 * those win over any seed. Each field taken is recorded in `draft.seeded`.
 */
export function applySeeds(draft: Draft, seeds: Seed[], fixed: Set<string>): Passed[] {
  const passed: Passed[] = [];
  for (const seed of seeds) {
    draft.seeds.push(seed);
    for (const [field, value] of Object.entries(seed.fields)) {
      const why = draft.inherited.includes(field)
        ? 'set by .ifw.yaml defaults'
        : fixed.has(field)
          ? 'found in the repo'
          : draft.seeded.has(field)
            ? `${draft.seeded.get(field)} gave it first`
            : undefined;
      if (why) {
        passed.push({ site: seed.site, field, why });
        continue;
      }
      if (field === 'name') draft.name = String(value);
      else if (field === 'kind') draft.kind = String(value);
      else if (field === 'summary') draft.summary = String(value);
      else if (field === 'authors') draft.authors = value as Draft['authors'];
      else if (field === 'license') draft.license = String(value);
      else if (field === 'hosts') draft.hosts = list(value);
      else if (field === 'works_with') draft.worksWith = (value as unknown[]).map(obj);
      else if (field === 'firmware_type') draft.firmwareType = String(value);
      else if (field === 'tool_role') draft.toolRole = list(value);
      else if (field === 'runtime') draft.runtime = list(value);
      else draft.extra[field] = value;
      draft.seeded.set(field, seed.site);
    }
  }
  return passed;
}

/** Asks each `--for` site that offers a seed for its listing, and says what came of it. */
export async function seedsFor(sites: Plugin[], pinned: PinnedId, options: SeedOptions): Promise<Seed[]> {
  const seeds: Seed[] = [];
  for (const plugin of sites.filter((site) => site.seed)) {
    const result = await fetchSeed(plugin, pinned, options);
    if (result.status === 'found') seeds.push(result.seed);
    else if (result.status === 'not-listed') console.log(paint('dim', `${plugin.name} does not list this project, so there is nothing to start from.`));
    else if (result.status === 'skipped') console.log(paint('dim', `Not asking ${plugin.name} for its listing: ${result.reason}.`));
    else console.log(paint('yellow', `Could not read ${plugin.name}'s listing (${result.reason}). Carrying on without it.`));
  }
  return seeds;
}

export default defineCommand({
  meta: {
    name: 'init',
    description: 'Create an info.yaml for a firmware or tool repo, prefilled from git and package files.',
  },
  args: {
    dir: { type: 'positional', required: false, description: 'Directory to write the file in. Default: the current directory.' },
    kind: { type: 'string', valueHint: 'firmware|tool', description: 'Whether this is firmware or a tool.' },
    for: {
      type: 'string',
      valueHint: 'site',
      description: "Add a commented stub of this site's `x-<site>` block, and start from its listing of the project when it offers one (see `ifw plugins`). Repeatable.",
    },
    offline: { type: 'boolean', description: 'Contact nothing: mint an entry id instead of asking the forge for the repository id, and ask no --for site for its listing.' },
    yes: { type: 'boolean', alias: 'y', description: 'No prompts: take what was detected and mark the rest with TODO.' },
    force: { type: 'boolean', description: 'Overwrite an existing file.' },
    skills: { type: 'boolean', description: 'Install the agent skill (--no-skills to skip it). Default: ask, or skip with --yes.' },
  },
  async run({ args, rawArgs }) {
    const dir = resolve(String(args.dir ?? process.cwd()));
    const kinds = enumOf('kind');
    if (args.kind !== undefined && !kinds.includes(String(args.kind))) {
      return fail(`--kind must be one of: ${kinds.join(', ')}.`);
    }

    const existing = existsSync(dir) ? findInfoFile(dir) : undefined;
    if (existing && !args.force) {
      return fail(`${relative(process.cwd(), existing) || existing} already exists. Edit it, run \`ifw check\`, or pass --force to overwrite.`);
    }

    const stubs: string[][] = [];
    const sites: Plugin[] = [];
    for (const name of [...new Set(collectFlag(rawArgs, 'for'))]) {
      const plugin = findPlugin(name);
      if (!plugin) {
        return fail(`unknown site \`${name}\`. Known: ${plugins().map((candidate) => candidate.name).join(', ')}. \`ifw plugins available\` lists the plugins you can install.`);
      }
      sites.push(plugin);
      const url = currentSchemaUrl(plugin);
      const schema = url ? bundledSchema(url) : undefined;
      if (schema) stubs.push(pluginStub(plugin, schema));
      else console.log(paint('dim', `${plugin.name} publishes no extension schema, so no block was added for it.`));
    }

    const summaryLimit = Number(obj(obj(obj(coreDef('overridable')).properties).summary).maxLength ?? 280);

    // What `.ifw.yaml` files above this directory already set (spec §4.2).
    // The directory may not exist yet: find the repo from its nearest existing parent, and
    // compare paths the way git reports them (symlinks resolved).
    let anchor = dir;
    while (!existsSync(anchor) && dirname(anchor) !== anchor) anchor = dirname(anchor);
    const realDir = join(realpathSync(anchor), relative(anchor, dir));
    const repo = await loadRepo(anchor);
    const layers = await Promise.all(defaultsChain(repo, realDir).map((path) => loadInfo(path, 'defaults')));
    const inheritedEntry = resolveEntry({}, layers.map(defaultsOf)).entry;
    const monorepo = repo.isGit && repo.entries.some((entry) => entry.dir !== realDir);

    const detected = existsSync(dir) ? detectProject(dir, { summaryLimit }) : {};
    const draft: Draft = {
      name: detected.name?.value ?? '',
      kind: args.kind ? String(args.kind) : typeof inheritedEntry.kind === 'string' ? inheritedEntry.kind : undefined,
      summary: detected.summary?.value,
      authors: detected.author ? [{ ...detected.author.value }] : [],
      license: detected.license?.value ?? 'unspecified',
      hosts: [],
      worksWith: [],
      seeded: new Map(),
      extra: {},
      seeds: [],
      inherited: Object.keys(inheritedEntry).filter((key) => !key.startsWith('x-')),
      // In a repo with other entries, the repo's newest tag is not this entry's: it needs `release_tags`.
      newestTag: monorepo ? undefined : detected.version?.value.version,
      monorepo,
      hasRemote: Boolean(detected.source),
    };

    const sources: [string, Detected<unknown> | undefined][] = [
      ['name', detected.name],
      ['summary', detected.summary],
      ['license', detected.license],
      ['repository', detected.source],
      ['authors', detected.author],
      ['newest tag', detected.version],
    ];
    const found = sources.filter((entry): entry is [string, Detected<unknown>] => Boolean(entry[1]));

    const interactive = !args.yes;
    const offline = Boolean(args.offline) || process.env.IFW_OFFLINE === '1';
    const skillsWanted = rawArgs.includes('--no-skills') ? false : rawArgs.includes('--skills') || args.skills === true ? true : undefined;

    try {
      if (interactive) {
        if (!process.stdin.isTTY) return fail('no terminal to ask questions in. Pass --yes to take the detected values.');
        console.log(`\n${LOGO}\n`);
        intro(paint('bold', 'ifw init'));
      }
      if (found.length) {
        const show = (value: unknown): string => {
          if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 57)}…` : value;
          const fields = obj(value);
          return String(fields.name ?? fields.version ?? '');
        };
        const lines = found.map(([field, hit]) => `  ${field}: ${show(hit.value)}  ${paint('dim', `(from ${hit.from})`)}`);
        console.log(`Detected:\n${lines.join('\n')}`);
      } else {
        console.log('Nothing detected in this directory.');
      }
      if (draft.inherited.length) console.log(`From .ifw.yaml defaults: ${draft.inherited.join(', ')}`);

      // An id from the start, so the entry keeps it wherever the repo moves. A site lists the project by it.
      const pinned = await pinId(existsSync(dir) ? dir : process.cwd(), { offline });
      draft.id = pinned.id;
      console.log(
        pinned.how === 'computed'
          ? `Entry id ${pinned.id}: computed from the repository, the value every site would compute.`
          : `Entry id ${pinned.id}: newly minted, because ${pinned.reason}.`,
      );

      // Only `--for` contacts a site, and only after the id is known.
      const seeds = await seedsFor(sites, pinned, { offline });
      const fixed = new Set<string>([
        // A name guessed from the directory is no fact: a site's listing fills it.
        ...(detected.name && detected.name.from !== 'directory name' ? ['name'] : []),
        ...(detected.summary ? ['summary'] : []),
        ...(detected.license ? ['license'] : []),
        ...(detected.author ? ['authors'] : []),
        ...(detected.source ? ['source'] : []),
        ...(args.kind ? ['kind'] : []),
      ]);
      const passed = applySeeds(draft, seeds, fixed);
      for (const seed of seeds) {
        const taken = [...draft.seeded].filter(([, site]) => site === seed.site).map(([field]) => field);
        const where = seed.url ? ` (${seed.url})` : '';
        console.log(
          taken.length
            ? `Seeded from ${seed.site}'s listing${where}: ${taken.join(', ')}. ${interactive ? 'The prompts offer them as defaults; check each.' : `Each is marked "# from ${seed.site}: check" in the file.`}`
            : `${seed.site}'s listing${where} has nothing to add.`,
        );
        const notes = [
          ...passed.filter((item) => item.site === seed.site).map((item) => `${item.field}: kept, ${item.why}`),
          ...seed.dropped.map((item) => `${item.field}: not taken, ${item.why}`),
        ];
        for (const note of notes) console.log(paint('dim', `  ${note}`));
        if (seed.description && !interactive) console.log(paint('dim', `  ${seed.site} describes it as: "${seed.description}" (its prose, written as a comment; summary is yours)`));
      }

      if (interactive) await prompts(draft, summaryLimit, Boolean(args.kind), (field) => {
        const site = draft.seeded.get(field);
        if (site) return `${site}: check it`;
        return found.find(([name]) => name === field)?.[1].from;
      });

      // A seeded field for the other kind is not written.
      const applies = draft.kind === 'firmware' ? ['firmware_type'] : draft.kind === 'tool' ? ['tool_role', 'runtime'] : [];
      for (const field of ['firmware_type', 'tool_role', 'runtime']) {
        const site = draft.seeded.get(field);
        if (!site || applies.includes(field)) continue;
        draft.seeded.delete(field);
        console.log(paint('dim', `  ${field}: not taken from ${site}, it does not apply ${draft.kind ? `to a ${draft.kind} entry` : 'until `kind` is set'}`));
      }

      // Seeded slugs are checked like typed ones; the prompts check what the author was asked about.
      for (const field of ['hosts', 'works_with'] as const) {
        const site = draft.seeded.get(field);
        if (!site) continue;
        for (const slug of field === 'hosts' ? draft.hosts : devicesOf(draft.worksWith)) {
          const problem = checkSlugs(slug, false);
          if (problem) console.log(paint('yellow', `${site}'s ${field}: ${problem.replace(/\.$/, '')}. \`ifw check\` reports it until it is fixed.`));
        }
      }
    } catch (error) {
      if (error instanceof Cancelled) {
        cancel('Cancelled. Nothing was written.');
        process.exitCode = 1;
        return;
      }
      throw error;
    }
    if (!draft.name) draft.name = resolve(dir).split('/').pop() ?? '';

    const schemaUrl = coreSchemaUrl();
    const fileName = 'info.yaml';
    const file = join(dir, fileName);
    const shown = relative(process.cwd(), file) || fileName;
    const body = yamlFile(draft, schemaUrl, stubs);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, body);
    const others = ENTRY_FILENAMES.filter((name) => name !== fileName && existsSync(join(dir, name)));
    console.log(`\n${paint('green', 'Wrote')} ${shown}`);
    if (others.length) console.log(paint('yellow', `Note: ${others.join(', ')} is also in this directory. Keep only one.`));

    const result = await validateDocument({ ...parseInfo(shown, body, 'entry'), dir });
    console.log(`\n${report([result], 'pretty')}`);
    if (!result.valid) {
      console.log(
        paint(
          'yellow',
          `\n${shown} is not finished: it does not validate yet. Fill in the TODO lines, then run \`ifw check\`.`,
        ),
      );
      // Not a failure: the file was written. `ifw check` is the gate.
    }

    let wantSkills = skillsWanted;
    if (wantSkills === undefined && interactive) {
      try {
        wantSkills = await ask(
          confirm({ message: 'Install the ifw skill so coding agents can keep this file up to date?', initialValue: true }),
        );
      } catch {
        wantSkills = false;
      }
    }
    if (wantSkills) {
      try {
        const installs = await installSkills({ cwd: dir, agents: detectAgents(dir) });
        for (const install of installs) {
          const why = install.reason ? ` (${install.reason})` : '';
          console.log(`skill ${install.agent}: ${install.action} ${install.path}${why}`);
        }
      } catch (error) {
        console.log(paint('yellow', `Could not install the agent skill: ${(error as Error).message}. Carrying on.`));
      }
    }

    const site = sites.find((plugin) => plugin.publish)?.name ?? '<site>';
    console.log(
      [
        '',
        'Next steps:',
        '  1. ifw check   (and `ifw fix` for the changes it can make itself)',
        `  2. Commit and push ${shown}.`,
        `  3. ifw publish   adds the \`${DISCOVERY_TOPIC}\` topic, so every crawler finds it`,
        `  4. ifw publish ${site}   asks one site directly (\`ifw plugins\` lists them)`,
      ].join('\n'),
    );
  },
});
