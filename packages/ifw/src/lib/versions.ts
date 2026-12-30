/**
 * Versions, ranges and patterns (spec §2.6).
 *
 * A version parses when it is an optional leading `v`, dot-separated numbers,
 * an optional `-prerelease` and an optional `+build`. Missing numbers count as
 * 0. A version that does not parse is still a valid version, but no range
 * matches it.
 */

export interface Parsed {
  numbers: number[];
  prerelease: string[];
}

const VERSION = /^[vV]?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(text: string): Parsed | undefined {
  const match = VERSION.exec(text.trim());
  if (!match) return undefined;
  return { numbers: match[1]!.split('.').map(Number), prerelease: match[2] ? match[2].split('.') : [] };
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return a.length === 0 ? (b.length === 0 ? 0 : 1) : -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function compareParsed(a: Parsed, b: Parsed): number {
  for (let i = 0; i < Math.max(a.numbers.length, b.numbers.length); i++) {
    const x = a.numbers[i] ?? 0;
    const y = b.numbers[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return comparePrerelease(a.prerelease, b.prerelease);
}

/** Compares two versions; undefined when either does not parse. */
export function compareVersions(a: string, b: string): number | undefined {
  const x = parseVersion(a);
  const y = parseVersion(b);
  return x && y ? compareParsed(x, y) : undefined;
}

/** Same version: equal text, or equal when both parse (`1.2` and `1.2.0`). */
export function sameVersion(a: string, b: string): boolean {
  return a === b || compareVersions(a, b) === 0;
}

export type Operator = '<' | '<=' | '>' | '>=' | '=';

export interface Comparator {
  op: Operator;
  version: Parsed;
  text: string;
}

const COMPARATOR = /(<=|>=|<|>|=)?\s*([0-9A-Za-z][0-9A-Za-z.+-]*)/g;

/** A range's comparators, or undefined when it is not a range of parsing versions. */
export function parseRange(text: string): Comparator[] | undefined {
  const comparators: Comparator[] = [];
  const rest = text.replace(COMPARATOR, (_whole, op: string | undefined, version: string) => {
    const parsed = parseVersion(version);
    if (parsed) comparators.push({ op: (op ?? '=') as Operator, version: parsed, text: version });
    else comparators.push({ op: 'bad' as Operator, version: { numbers: [], prerelease: [] }, text: version });
    return ' ';
  });
  if (rest.trim() !== '' || comparators.length === 0 || comparators.some((c) => (c.op as string) === 'bad')) return undefined;
  return comparators;
}

/** True when a key is a range rather than an exact version: it has an operator or more than one part. */
export function isRangeKey(key: string): boolean {
  return /[<>=]/.test(key) || key.trim().split(/\s+/).length > 1;
}

export function satisfies(version: string, range: Comparator[]): boolean {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  return range.every(({ op, version: bound }) => {
    const order = compareParsed(parsed, bound);
    switch (op) {
      case '<':
        return order < 0;
      case '<=':
        return order <= 0;
      case '>':
        return order > 0;
      case '>=':
        return order >= 0;
      default:
        return order === 0;
    }
  });
}

interface Bound {
  at: Parsed;
  inclusive: boolean;
}

/** A range as an interval; undefined ends are open. */
function interval(range: Comparator[]): { lo?: Bound; hi?: Bound } {
  let lo: Bound | undefined;
  let hi: Bound | undefined;
  const raise = (b: Bound) => {
    if (!lo) lo = b;
    else {
      const order = compareParsed(b.at, lo.at);
      if (order > 0 || (order === 0 && !b.inclusive)) lo = b;
    }
  };
  const lower = (b: Bound) => {
    if (!hi) hi = b;
    else {
      const order = compareParsed(b.at, hi.at);
      if (order < 0 || (order === 0 && !b.inclusive)) hi = b;
    }
  };
  for (const { op, version } of range) {
    if (op === '>' || op === '>=' || op === '=') raise({ at: version, inclusive: op !== '>' });
    if (op === '<' || op === '<=' || op === '=') lower({ at: version, inclusive: op !== '<' });
  }
  return { lo, hi };
}

/** True when some version could satisfy both ranges. */
export function rangesOverlap(a: Comparator[], b: Comparator[]): boolean {
  const x = interval(a);
  const y = interval(b);
  const lo = !x.lo ? y.lo : !y.lo ? x.lo : compareParsed(x.lo.at, y.lo.at) > 0 ? x.lo : compareParsed(x.lo.at, y.lo.at) < 0 ? y.lo : { at: x.lo.at, inclusive: x.lo.inclusive && y.lo.inclusive };
  const hi = !x.hi ? y.hi : !y.hi ? x.hi : compareParsed(x.hi.at, y.hi.at) < 0 ? x.hi : compareParsed(x.hi.at, y.hi.at) > 0 ? y.hi : { at: x.hi.at, inclusive: x.hi.inclusive && y.hi.inclusive };
  if (!lo || !hi) return true;
  const order = compareParsed(lo.at, hi.at);
  return order < 0 || (order === 0 && lo.inclusive && hi.inclusive);
}

/** Newest first; versions that do not parse sort after the rest, in their given order. */
export function sortNewestFirst(versions: string[]): string[] {
  return versions
    .map((version, index) => ({ version, index, parsed: parseVersion(version) }))
    .sort((a, b) => {
      if (a.parsed && b.parsed) return compareParsed(b.parsed, a.parsed) || a.index - b.index;
      if (a.parsed || b.parsed) return a.parsed ? -1 : 1;
      return a.index - b.index;
    })
    .map(({ version }) => version);
}

const escape = (text: string): string => text.replace(/[.+^$(){}|[\]\\]/g, '\\$&');

/**
 * A minimal glob (spec §2.6) as a regular expression over the whole name.
 * `*`: any run of characters except `/`. `?`: one character. `**` (in
 * `entries` only): any number of whole path segments.
 */
export function globToRegExp(pattern: string, options: { segments?: boolean } = {}): RegExp {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*' && pattern[i + 1] === '*' && options.segments) {
      const slash = pattern[i + 2] === '/';
      out += slash ? '(?:[^/]+/)*' : '.*';
      i += slash ? 2 : 1;
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += escape(c);
  }
  return new RegExp(`^${out}$`);
}

export const globMatch = (pattern: string, name: string): boolean => globToRegExp(pattern).test(name);

/**
 * A release's version (spec §2.6): what `release_tags`' `*` matches, or, with
 * no `release_tags`, the whole tag with one leading `v` or `V` removed.
 * Undefined when the tag is not this entry's.
 */
export function versionFromTag(tag: string, releaseTags?: string): string | undefined {
  if (!releaseTags) return tag.replace(/^[vV](?=.)/, '');
  const star = releaseTags.indexOf('*');
  if (star === -1) return undefined;
  const before = releaseTags.slice(0, star);
  const after = releaseTags.slice(star + 1);
  if (!tag.startsWith(before) || !tag.endsWith(after) || tag.length <= before.length + after.length) return undefined;
  const middle = tag.slice(before.length, tag.length - after.length);
  return middle.includes('/') ? undefined : middle;
}

/**
 * Releases newest first: by date, newest first, then by version where dates tie
 * (several tags on one commit). Versions that don't parse keep their place, so
 * the order works for any tag scheme.
 */
export function sortReleasesNewestFirst<T extends { version: string; date?: string }>(releases: T[]): T[] {
  return releases
    .map((release, index) => ({ release, index, parsed: parseVersion(release.version) }))
    .sort((a, b) => {
      const byDate = (b.release.date ?? '').localeCompare(a.release.date ?? '');
      if (byDate) return byDate;
      if (a.parsed && b.parsed) return compareParsed(b.parsed, a.parsed) || a.index - b.index;
      return a.index - b.index;
    })
    .map(({ release }) => release);
}

/** Whether a version of `ifw` is in an `ifw` range, if there is one. A range that doesn't parse takes none. */
export function worksWith(range: string | undefined, ifwVersion: string): boolean {
  if (!range) return true;
  const parsed = parseRange(range);
  return !!parsed && satisfies(ifwVersion, parsed);
}
