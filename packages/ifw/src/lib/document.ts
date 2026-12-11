/**
 * Reading the three kinds of file: an entry (`info.yaml`), shared defaults
 * (`.ifw.yaml`) and a lock (`info-lock.yaml`).
 *
 * Files are read as YAML 1.2 (spec §2.5): a `<<` merge key is an ordinary key
 * (and an error, reported by the checks), a duplicate key is a syntax error,
 * and alias expansion is capped so a small file can't expand into a huge one.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Document, type Node } from 'yaml';

export const ENTRY_FILENAMES = ['info.yaml', 'info.yml'] as const;
export const DEFAULTS_FILENAMES = ['.ifw.yaml', '.ifw.yml'] as const;
export const LOCK_FILENAME = 'info-lock.yaml';

/** README, Consumer behaviour: a limit on alias expansion. */
export const MAX_ALIAS_COUNT = 100;

export type FileKind = 'entry' | 'defaults' | 'lock';

export interface Position {
  line: number;
  col: number;
}

export interface SyntaxProblem extends Partial<Position> {
  message: string;
}

export interface InfoDocument {
  /** Path as given, used in output. */
  file: string;
  kind: FileKind;
  text: string;
  /** Undefined when the text did not parse. */
  data: unknown;
  problems: SyntaxProblem[];
  /** The parsed YAML document, for checks that need to see how a value was written. */
  ast?: Document;
  /**
   * Position of the value at a JSON pointer. With `key`, the position of that
   * key inside the mapping at the pointer. Falls back to the nearest parent.
   */
  locate(pointer: string, key?: string): Position | undefined;
  /**
   * The directory the file is in. Set when the file was read from disk; checks
   * that look at the repository (files, tags, the remote) only run then.
   */
  dir?: string;
}

export function pointerSegments(pointer: string): string[] {
  if (pointer === '') return [];
  return pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

export const pointerOf = (segments: (string | number)[]): string =>
  segments.map((segment) => `/${String(segment).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');

/** What kind of file a name is, by its name alone. */
export function kindFromName(file: string): FileKind {
  const name = basename(file);
  if (name === LOCK_FILENAME || name.endsWith('.lock.yaml')) return 'lock';
  if ((DEFAULTS_FILENAMES as readonly string[]).includes(name) || name.endsWith('.ifw.yaml')) return 'defaults';
  return 'entry';
}

export function parseInfo(file: string, text: string, kind: FileKind = kindFromName(file)): InfoDocument {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, prettyErrors: false, uniqueKeys: true, version: '1.2', merge: false });

  const problems: SyntaxProblem[] = doc.errors.map((error) => {
    const pos = lineCounter.linePos(error.pos[0]);
    return { message: error.message, line: pos.line, col: pos.col };
  });

  let data: unknown;
  if (!problems.length) {
    try {
      data = doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT });
    } catch (error) {
      problems.push({ message: `${(error as Error).message} (aliases expand to more than ${MAX_ALIAS_COUNT} nodes)`, line: 1, col: 1 });
    }
  }

  const position = (node: unknown): Position | undefined => {
    const range = (node as Node | null | undefined)?.range;
    if (!range) return undefined;
    const pos = lineCounter.linePos(range[0]);
    return { line: pos.line, col: pos.col };
  };

  const findPair = (node: unknown, key: string) =>
    isMap(node) ? node.items.find((pair) => isScalar(pair.key) && String(pair.key.value) === key) : undefined;

  const locate = (pointer: string, key?: string): Position | undefined => {
    let node: unknown = doc.contents;
    let anchor: unknown = doc.contents;
    for (const segment of pointerSegments(pointer)) {
      if (isMap(node)) {
        const pair = findPair(node, segment);
        if (!pair) break;
        anchor = pair.key;
        node = pair.value;
      } else if (isSeq(node)) {
        const item = node.items[Number(segment)];
        if (item === undefined) break;
        anchor = item;
        node = item;
      } else {
        break;
      }
    }
    if (key !== undefined) {
      const pair = findPair(node, key);
      if (pair) anchor = pair.key;
    }
    return position(anchor) ?? { line: 1, col: 1 };
  };

  return { file, kind, text, data, problems, ast: problems.length ? undefined : doc, locate };
}

export async function loadInfo(file: string, kind?: FileKind): Promise<InfoDocument> {
  return { ...parseInfo(file, await readFile(file, 'utf8'), kind), dir: dirname(resolve(file)) };
}

/** The entry file in `dir`: `info.yaml` or `info.yml`. Both is reported by the checks. */
export function findInfoFile(dir: string): string | undefined {
  for (const name of ENTRY_FILENAMES) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

export function findDefaultsFile(dir: string): string | undefined {
  for (const name of DEFAULTS_FILENAMES) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

/** Every `<<` key in the document, as JSON pointers to the mapping that holds it. */
export function mergeKeys(doc: InfoDocument): string[] {
  const found: string[] = [];
  const walk = (node: unknown, path: (string | number)[]) => {
    if (isMap(node)) {
      for (const pair of node.items) {
        const key = isScalar(pair.key) ? String(pair.key.value) : undefined;
        if (key === '<<') found.push(pointerOf(path));
        if (key !== undefined) walk(pair.value, [...path, key]);
      }
    } else if (isSeq(node)) {
      node.items.forEach((item, index) => walk(item, [...path, index]));
    }
  };
  walk(doc.ast?.contents, []);
  return found;
}

/** Keys of the mapping at `pointer` that were written as numbers (an unquoted `1.2:`). */
export function numericKeys(doc: InfoDocument, pointer: string): string[] {
  let node: unknown = doc.ast?.contents;
  for (const segment of pointerSegments(pointer)) {
    if (!isMap(node)) return [];
    node = node.items.find((pair) => isScalar(pair.key) && String(pair.key.value) === segment)?.value;
  }
  if (!isMap(node)) return [];
  return node.items
    .filter((pair) => isScalar(pair.key) && typeof pair.key.value === 'number')
    .map((pair) => String((pair.key as { source?: string; value: unknown }).source ?? (pair.key as { value: unknown }).value));
}
