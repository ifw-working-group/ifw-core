/**
 * Reads the `ifw` commands' own definitions (the ones `--help` prints) and
 * writes them as Markdown, so the CLI reference can't fall behind the CLI.
 */
import type { ArgDef, CommandDef } from 'citty';

export interface Command {
  /** As typed: `ifw plugins add`. */
  name: string;
  description: string;
  args: [name: string, def: ArgDef][];
  subCommands: Command[];
  /** The subcommand that runs when none is given. */
  default?: string;
}

const resolve = async <T>(value: T | (() => T) | (() => Promise<T>) | Promise<T> | undefined): Promise<T | undefined> =>
  typeof value === 'function' ? (value as () => T | Promise<T>)() : value;

export async function readCommand(def: CommandDef<any>, parent = 'ifw'): Promise<Command> {
  const meta = await resolve(def.meta);
  if (!meta?.name || !meta.description) throw new Error(`a command under \`${parent}\` has no name or description`);
  const name = `${parent} ${meta.name}`;
  const args = Object.entries((await resolve(def.args)) ?? {}) as [string, ArgDef][];
  for (const [arg, { description }] of args) if (!description) throw new Error(`\`${name}\`: \`${arg}\` has no description`);
  const subCommands: Command[] = [];
  for (const sub of Object.values((await resolve(def.subCommands)) ?? {})) subCommands.push(await readCommand((await resolve(sub as any)) as CommandDef<any>, name));
  return { name, description: meta.description, args, subCommands, default: await resolve(def.default as string | undefined) };
}

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** `--at <version>`, `-y`, `--yes`, `--format <pretty\|json\|github>`. */
export function flag(name: string, def: ArgDef): string {
  const aliases = 'alias' in def && def.alias ? [def.alias].flat() : [];
  const names = [...aliases.map((alias) => (alias.length === 1 ? `-${alias}` : `--${alias}`)), `--${name}`];
  const hint = def.type === 'boolean' ? '' : ` <${def.type === 'enum' ? def.options?.join('|') : ('valueHint' in def && def.valueHint) || name}>`;
  return names.map((n, i) => `\`${n}${i === names.length - 1 ? hint : ''}\``).join(', ');
}

/** Puts bare flags in code, so that Markdown doesn't turn their two hyphens into a dash. */
const flags = (text: string): string => text.replace(/(`[^`]*`)|(?<![\w-])--[a-z][\w-]*(?: <[^>]+>)?/g, (match, code?: string) => code ?? `\`${match}\``);

/** A command's usage line, arguments and options, then its subcommands'. */
export function commandReference(command: Command, level = 2): string {
  const positional = command.args.filter(([, def]) => def.type === 'positional');
  const options = command.args.filter(([, def]) => def.type !== 'positional');
  const out: string[] = [];
  if (command.subCommands.length) {
    out.push(`\`\`\`sh\n${command.name} <${command.subCommands.map((sub) => sub.name.split(' ').at(-1)).join('|')}>\n\`\`\``);
    if (command.default) out.push(`With no subcommand, \`${command.name}\` runs \`${command.name} ${command.default}\`.`);
    for (const sub of command.subCommands) out.push(`${'#'.repeat(level)} \`${sub.name}\``, sub.description, commandReference(sub, level + 1));
    return out.join('\n\n');
  }
  const usage = [command.name, ...(options.length ? ['[options]'] : []), ...positional.map(([name, def]) => (def.required ? `<${name}>` : `[${name}]`))];
  out.push(`\`\`\`sh\n${usage.join(' ')}\n\`\`\``);
  if (positional.length) out.push(['| Argument | |', '|---|---|', ...positional.map(([name, def]) => `| \`${name}\` | ${cell(flags(def.description!))} |`)].join('\n'));
  if (options.length) {
    const rows = options.map(([name, def]) => {
      const fallback = def.default === undefined || def.default === false ? '' : ` Default: \`${String(def.default)}\`.`;
      return `| ${cell(flag(name, def))} | ${cell(flags(def.description!))}${fallback} |`;
    });
    out.push(['| Option | |', '|---|---|', ...rows].join('\n'));
  }
  return out.join('\n\n');
}
