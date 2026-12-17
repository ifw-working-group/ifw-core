/**
 * Checks the JSON Schemas in schemas/ against the fixtures in test/fixtures/:
 *   valid/*    no errors and no warnings
 *   warning/*  warnings only
 *   invalid/*  at least one error
 * Info files are checked as written, then as resolved entries (unless *.file-only.*).
 * Fixture names end in .info.yaml, .ifw.yaml, or .mfr/.dev/.fam/.plt.yaml (the
 * hardware list records) to pick the schema.
 *
 * Failures are sorted into errors and warnings the way `ifw check` does it: a
 * failure is a warning when its schema says `severity: "warning"`, or when it is an
 * unknown key; an `errorMessage` replaces the failures raised beneath it.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('..', import.meta.url));
const BASE = new URL(JSON.parse(readFileSync(join(root, 'schemas/info/v1.json'), 'utf8')).$id).origin;

/** Keywords `ifw` reads from a schema; other validators ignore them. */
const IFW_KEYWORDS = ['errorMessage', 'severity', 'vocabulary', 'formerFields'];

// ajv-formats is CommonJS with both `module.exports` and `exports.default`.
const addFormats = ((addFormatsModule as unknown as { default?: unknown }).default ??
  addFormatsModule) as (ajv: Ajv2020) => void;

// Strict, as for a schema's own author: unknown keywords are reported. strictRequired
// and strictTypes are Ajv-only lints that reject ordinary 2020-12 patterns (`required`
// inside `oneOf`, `properties` inside `if`).
const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: true, strictRequired: false, strictTypes: false });
addFormats(ajv);
for (const keyword of IFW_KEYWORDS) ajv.addKeyword(keyword);
for (const name of ['info', 'ifw', 'hardware', 'mfr', 'dev', 'fam', 'plt']) {
  ajv.addSchema(JSON.parse(readFileSync(join(root, 'schemas', name, 'v1.json'), 'utf8')));
}

function getSchema(ref: string): ValidateFunction {
  const fn = ajv.getSchema(`${BASE}/${ref}`);
  assert.ok(fn, `schema not found: ${ref}`);
  return fn;
}

const KINDS = ['info', 'ifw', 'mfr', 'dev', 'fam', 'plt'] as const;
type Kind = (typeof KINDS)[number];
const schemas = Object.fromEntries(KINDS.map((kind) => [kind, getSchema(`${kind}/v1.json`)])) as Record<Kind, ValidateFunction>;
const resolved = getSchema('info/v1.json#/$defs/resolved');

interface Finding {
  severity: 'error' | 'warning';
  text: string;
}

const annotation = (error: ErrorObject, keyword: string): unknown =>
  (error.parentSchema as Record<string, unknown> | undefined)?.[keyword];

function classify(errors: ErrorObject[] | null | undefined): Finding[] {
  const all = errors ?? [];
  const replaced = all.filter((e) => annotation(e, 'errorMessage')).map((e) => `${e.schemaPath}/`);
  const findings = new Map<string, Finding>();
  for (const error of all) {
    if (error.keyword === 'if') continue;
    if (replaced.some((prefix) => error.schemaPath.startsWith(prefix))) continue;
    const unknownKey = error.keyword === 'unevaluatedProperties' || error.keyword === 'additionalProperties';
    const severity = unknownKey || annotation(error, 'severity') === 'warning' ? 'warning' : 'error';
    const message = String(annotation(error, 'errorMessage') ?? error.message);
    const text = `${severity}: ${error.instancePath || '/'} ${message}`;
    findings.set(text, { severity, text });
  }
  return [...findings.values()];
}

function check(kind: Kind, file: string, data: unknown): Finding[] {
  const findings = schemas[kind](data) ? [] : classify(schemas[kind].errors);
  if (kind === 'info' && !file.includes('.file-only.') && !resolved(data)) {
    // The resolved schema includes the file schema: keep only what it adds.
    const seen = new Set(findings.map((f) => f.text));
    findings.push(...classify(resolved.errors).filter((f) => !seen.has(f.text)));
  }
  return findings;
}

const report = (findings: Finding[]) => findings.map((f) => f.text).join('\n');

for (const expect of ['valid', 'warning', 'invalid'] as const) {
  const dir = join(root, 'test', 'fixtures', expect);
  describe(`${expect} fixtures`, () => {
    for (const file of readdirSync(dir).sort()) {
      const kind = /\.(info|ifw|mfr|dev|fam|plt)\.yaml$/.exec(file)?.[1] as Kind | undefined;
      if (!kind) continue;
      test(file, (t) => {
        // YAML 1.2 core schema: `<<` is an ordinary key and dates stay strings, as the spec requires.
        const data: unknown = parse(readFileSync(join(dir, file), 'utf8'), { version: '1.2', maxAliasCount: 100 });
        const findings = check(kind, file, data);
        const errors = findings.filter((f) => f.severity === 'error');
        const warnings = findings.filter((f) => f.severity === 'warning');
        if (findings.length) t.diagnostic(report(findings));
        if (expect === 'invalid') {
          assert.ok(errors.length > 0, `expected an error\n${report(findings)}`);
        } else {
          assert.equal(errors.length, 0, report(errors));
          if (expect === 'valid') assert.equal(warnings.length, 0, report(warnings));
          else assert.ok(warnings.length > 0, 'expected a warning');
        }
      });
    }
  });
}
