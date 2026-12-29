/**
 * What a JSON Schema failure means, in words, at a JSON pointer. Shared by
 * `ifw check` (which places each finding in the file) and `prune` (which drops
 * the unit holding it), so both say the same thing about the same value.
 */
import type { ErrorObject } from 'ajv';
import type { Severity } from './diagnostics.js';
import { entryFields, specValidator, type JsonSchema } from './schema.js';

export interface SchemaFinding {
  severity: Severity;
  /** JSON pointer of the value. For an unknown key, of the mapping holding it. */
  pointer: string;
  /** The key inside the mapping at `pointer`, for unknown keys. */
  key?: string;
  message: string;
  /** The Ajv keyword that failed: `unevaluatedProperties` and `additionalProperties` are unknown keys. */
  keyword: string;
  fixable?: boolean;
}

export function suggestion(name: string, candidates: string[]): string | undefined {
  const distance = (a: string, b: string): number => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let previous = row[0]!;
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const current = row[j]!;
        row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
        previous = current;
      }
    }
    return row[b.length]!;
  };
  const limit = Math.max(1, Math.floor(name.length / 3));
  return candidates
    .map((candidate) => ({ candidate, d: distance(name.toLowerCase(), candidate.toLowerCase()) }))
    .filter(({ d }) => d <= limit)
    .sort((a, b) => a.d - b.d)[0]?.candidate;
}

/** `Short-Description` -> `short_description`. Keys are case-sensitive (spec §2.5), so this is only a suggestion. */
export const normalizeKey = (key: string): string => key.trim().toLowerCase().replace(/[\s-]+/g, '_');

/** Former field names `ifw fix` renames, because the new field means the same. */
export const RENAMED_FIELDS: Record<string, string> = { targets: 'hosts', runs_on: 'hosts' };

const FORMAT_NAMES: Record<string, string> = { uri: 'URL', date: 'date (YYYY-MM-DD)', 'date-time': 'date-time' };

const annotation = (error: ErrorObject, keyword: string): unknown =>
  (error.parentSchema as JsonSchema | undefined)?.[keyword];

function describe(error: ErrorObject): string {
  const params = error.params as Record<string, unknown>;
  const data = error.data;
  switch (error.keyword) {
    case 'required':
      return `missing required field \`${String(params.missingProperty)}\``;
    case 'enum':
      return `must be one of: ${(params.allowedValues as unknown[]).filter((value) => value !== null).join(', ')}`;
    case 'const':
      return `must be \`${String(params.allowedValue)}\``;
    case 'type': {
      const expected = String(params.type).replace(/,null$/, '');
      if (/string/.test(expected) && (typeof data === 'number' || typeof data === 'boolean')) {
        return 'must be a string (put the value in quotes)';
      }
      if (/array/.test(expected) && typeof data === 'string') return 'must be a list, for example `[value]`';
      return `must be ${/^[aeio]/.test(expected) ? 'an' : 'a'} ${expected.replace(/,/g, ' or ')}`;
    }
    case 'format':
      return `must be a valid ${FORMAT_NAMES[String(params.format)] ?? String(params.format)}`;
    case 'minLength':
      return params.limit === 1 ? 'must not be empty' : `must be at least ${String(params.limit)} characters`;
    case 'maxLength':
      return `must be ${String(params.limit)} characters or fewer (it is ${String((data as string).length)})`;
    case 'minItems':
      return params.limit === 1 ? 'needs at least one item' : `needs at least ${String(params.limit)} items`;
    case 'uniqueItems':
      return 'has duplicate items';
    case 'pattern':
      return `does not match the expected pattern ${String(params.pattern)}`;
    case 'not':
      return 'is not allowed here';
    default:
      return error.message ?? `failed \`${error.keyword}\``;
  }
}

/** Fields an entry may set, for "did you mean" on unknown keys in entries, overrides and defaults. */
const isFieldLevel = (pointer: string): boolean =>
  pointer === '' || pointer === '/defaults' || /^\/versions\/[^/]+$/.test(pointer);

/**
 * What a schema's failures say, at JSON pointers. An error on a schema that
 * carries `errorMessage` replaces the errors raised beneath it; unknown keys
 * and schemas marked `severity: "warning"` are warnings.
 */
export function schemaFindings(errors: ErrorObject[], options: { base?: string; keep?: (error: ErrorObject) => boolean } = {}): SchemaFinding[] {
  const base = options.base ?? '';
  const relevant = options.keep ? errors.filter(options.keep) : errors;
  const replaced = errors.filter((error) => annotation(error, 'errorMessage')).map((error) => `${error.schemaPath}/`);
  // An `anyOf` lists a failure per branch. Branches whose type didn't match the
  // value say nothing useful, and the anyOf's own "must match a schema in
  // anyOf" says less than the branch that did apply.
  const noise = new Set<ErrorObject>();
  for (const any of errors.filter((error) => error.keyword === 'anyOf' && !annotation(error, 'errorMessage'))) {
    // Branch errors inside a `$ref` carry the referenced schema's path, so group by the value instead.
    const branches = errors.filter(
      (error) =>
        error !== any &&
        error.instancePath === any.instancePath &&
        error.keyword !== 'unevaluatedProperties' &&
        error.keyword !== 'additionalProperties' &&
        error.keyword !== 'if',
    );
    const typeMisses = branches.filter((error) => error.keyword === 'type');
    if (branches.length > typeMisses.length) {
      noise.add(any);
      for (const miss of typeMisses) noise.add(miss);
    }
  }
  const findings: SchemaFinding[] = [];
  const seen = new Set<string>();

  for (const error of relevant) {
    if (error.keyword === 'if' || noise.has(error)) continue;
    if (replaced.some((prefix) => error.schemaPath.startsWith(prefix))) continue;

    const params = error.params as Record<string, unknown>;
    const pointer = base + error.instancePath;
    let key: string | undefined;
    const custom = annotation(error, 'errorMessage');
    let message = typeof custom === 'string' ? custom : describe(error);
    let severity: Severity = annotation(error, 'severity') === 'warning' ? 'warning' : 'error';
    let fixable = false;

    if (error.keyword === 'unevaluatedProperties' || error.keyword === 'additionalProperties') {
      // Unknown keys are kept and ignored by consumers, so they warn.
      severity = 'warning';
      const name = String(params.unevaluatedProperty ?? params.additionalProperty);
      key = name;
      const own = Object.keys(((error.parentSchema as JsonSchema | undefined)?.properties ?? {}) as Record<string, unknown>);
      const known = isFieldLevel(error.instancePath) ? [...new Set([...own, ...entryFields()])] : own;
      const former = ((error.parentSchema as JsonSchema | undefined)?.formerFields ??
        (isFieldLevel(error.instancePath) ? (specValidator('info').schema as JsonSchema).formerFields : undefined) ??
        {}) as Record<string, string>;
      // A known field reported as unevaluated: a sibling failed, so the branch that
      // knows it didn't count. The real failure is reported on its own.
      if ((known.includes(name) || (isFieldLevel(error.instancePath) && /^x-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))) && !former[name]) continue;
      const respelled = known.find((candidate) => candidate === normalizeKey(name) && candidate !== name);
      const near = respelled ?? suggestion(name, known);
      message = `unknown field \`${name}\``;
      if (former[name]) {
        message += `; ${former[name]}`;
        fixable = name in RENAMED_FIELDS;
      } else if (respelled) {
        message += `; keys are lowercase snake_case and case-sensitive, so use \`${respelled}\``;
        fixable = true;
      } else if (near) message += ` (did you mean \`${near}\`?)`;
      else if (error.instancePath === '' && /^x[-_]/i.test(name)) {
        message += '; extension namespaces are lowercase and look like `x-name`';
      }
    } else if (error.keyword === 'type' && typeof error.data === 'number' && severity === 'warning') {
      fixable = true;
    } else if (error.keyword === 'required' && params.missingProperty === 'schema' && pointer === '') {
      fixable = true;
    }

    const id = `${pointer}|${key ?? ''}|${message}`;
    if (seen.has(id)) continue;
    seen.add(id);
    findings.push({ severity, pointer, message, keyword: error.keyword, ...(key !== undefined ? { key } : {}), ...(fixable ? { fixable } : {}) });
  }
  return findings;
}

