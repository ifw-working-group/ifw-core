import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { specValidator } from '../src/lib/schema.js';
import { checkPaths } from '../src/lib/validate.js';
import { EXAMPLES, FIXTURES, FIRMWARE_EXAMPLE, INVALID_EXAMPLE, MONOREPO_EXAMPLE, TOOL_EXAMPLE, cli, errors, messages, warnings } from './helpers.js';

const only = async (path: string, options = {}) => {
  const results = await checkPaths([path], options);
  assert.equal(results.length, 1, results.map((r) => r.file).join(', '));
  return results[0]!;
};

describe('examples', () => {
  test('examples/firmware has no errors', async () => {
    const r = await only(FIRMWARE_EXAMPLE);
    assert.deepEqual(errors(r), [], messages(r));
    assert.equal(r.valid, true);
    assert.equal(r.kind, 'entry');
  });

  test('examples/firmware shows its main features: hosts with tested runs, all three artifact kinds, a checked extension', async () => {
    const r = await only(FIRMWARE_EXAMPLE);
    const data = r.resolved!;
    assert.equal(data.id, 'ent_5VRP0NJCM9QH9P6XS69T92HEC4');
    assert.equal((data.hosts as { tested: { result: string }[] }[])[0]!.tested[0]!.result, 'works');
    const kinds = (data.artifacts as Record<string, string>[]).map((a) => ['file', 'release_asset', 'url'].find((k) => k in a));
    assert.deepEqual(kinds, ['release_asset', 'file', 'url']);
    assert.deepEqual(r.extensions.map((e) => [e.namespace, e.status]), [['x-examplesite', 'checked']]);
  });

  test('examples/firmware has no warnings that come from the file itself', async () => {
    const r = await only(FIRMWARE_EXAMPLE);
    // Its remote is this repo's, and a release_asset needs a readable forge, so allow what depends on where it is checked.
    assert.deepEqual(warnings(r).filter((d) => !/id|release|no known version|known release/.test(d.message)), [], messages(r));
  });

  test('examples/tool has no errors, a checked-free unsupported extension and works_with entries', async () => {
    const r = await only(TOOL_EXAMPLE);
    assert.deepEqual(errors(r), [], messages(r));
    assert.deepEqual(r.extensions.map((e) => [e.namespace, e.status]), [['x-somesite', 'unsupported']]);
    const works = r.resolved!.works_with as Record<string, unknown>[];
    assert.ok(works.some((w) => 'device' in w) && works.some((w) => 'entry' in w));
  });

  test('examples/monorepo: every entry is valid and gets the defaults', async () => {
    const results = await checkPaths([MONOREPO_EXAMPLE]);
    const entries = results.filter((r) => r.kind === 'entry');
    assert.equal(entries.length, 2);
    for (const r of results) assert.deepEqual(errors(r), [], `${r.file}\n${messages(r)}`);
    for (const r of entries) {
      assert.equal(r.resolved?.license, 'MIT');
      assert.deepEqual(r.resolved?.hosts, ['music-thing-workshop-computer']);
      assert.equal(r.resolved?.kind, 'firmware');
    }
  });

  test('examples/monorepo also checks the .ifw.yaml above the entries', async () => {
    const results = await checkPaths([MONOREPO_EXAMPLE]);
    assert.ok(results.some((r) => r.kind === 'defaults' && r.file.endsWith('.ifw.yaml') && r.valid));
  });

  test('examples/invalid, checked by name, has errors and warnings and fixable findings', async () => {
    const r = await only(INVALID_EXAMPLE);
    assert.equal(r.valid, false);
    assert.ok(errors(r).length >= 8, messages(r));
    assert.ok(warnings(r).length >= 5, messages(r));
    assert.ok(r.diagnostics.some((d) => d.fixable));
  });

  test('examples/invalid shows each kind of finding it was written for', async () => {
    const text = messages(await only(INVALID_EXAMPLE));
    for (const pattern of [
      /error: : missing required field `schema`/,
      /warning: Name: unknown field `Name`/,
      /warning: status: unknown field `status`; core has no status/,
      /warning: targets: unknown field `targets`; renamed `hosts`/,
      /warning: summary: reads as a judgment/,
      /error: license: is not a valid SPDX expression/,
            /error: authors\[0\]: missing required field `name`/,
      /warning: recommended_version: versions are strings: quote it/,
      /warning: superseded_by: only applies with `deprecated: true`/,
      /warning: tool_role: only applies when `kind` is `tool`/,
      /error: artifacts\[0\]: a `url` download needs a `sha256`/,
      /error: artifacts\[1\]: set at most one of `file`, `release_asset`, `url` or `parts`/,
      /warning: .*is both written and preserved/,
      /warning: artifacts\[0\]: a `syx` file can't be installed over `usb-dfu`/,
      /error: artifacts\[1\].file: no file at `build\/missing\.bin`/,
      /error: versions\.">=1\.5": the ranges `>=1\.0 <2\.0` and `>=1\.5` overlap/,
      /error: x-examplesite\.maturity: must be one of/,
      /warning: x-examplesite\.name: repeats the core field `name`/,
    ]) {
      assert.match(text, pattern);
    }
  });

  test('ifw check on each example agrees through the CLI', () => {
    for (const path of ['examples/firmware', 'examples/tool', 'examples/monorepo']) {
      const r = cli(['check', path]);
      assert.equal(r.status, 0, `${path}\n${r.stdout}${r.stderr}`);
    }
    assert.equal(cli(['check', 'examples/invalid/info.yaml']).status, 1);
  });

  test('the examples directory holds just these four', () =>
    assert.deepEqual(readdirSync(EXAMPLES).sort(), ['firmware', 'invalid', 'monorepo', 'tool']));
});

/**
 * The repo's own schema test (test/schemas.test.ts) decides what each fixture
 * must give: valid/ no errors and no warnings, warning/ warnings only,
 * invalid/ an error. `ifw` must agree, with the repository around the file left out.
 */
describe('fixtures', () => {
  for (const expect of ['valid', 'warning', 'invalid'] as const) {
    describe(`${expect} fixtures`, () => {
      for (const file of readdirSync(join(FIXTURES, expect)).sort()) {
        if (!/\.(info|ifw)\.yaml$/.test(file)) continue;
        if (file === 'monorepo-entry.file-only.info.yaml') continue;
        test(file, async () => {
          const r = await only(join(FIXTURES, expect, file), { local: false });
          if (expect === 'invalid') assert.ok(errors(r).length > 0, `expected an error\n${messages(r)}`);
          else {
            assert.deepEqual(errors(r), [], messages(r));
            if (expect === 'valid') assert.deepEqual(warnings(r), [], messages(r));
            else assert.ok(warnings(r).length > 0, 'expected a warning');
          }
        });
      }
    });
  }

  // Hardware list records: the same verdict from ifw's own Ajv setup as from the spec's tests.
  for (const expect of ['valid', 'warning', 'invalid'] as const) {
    for (const file of readdirSync(join(FIXTURES, expect)).sort()) {
      const type = /\.(mfr|dev|fam|plt)\.yaml$/.exec(file)?.[1] as 'mfr' | 'dev' | 'fam' | 'plt' | undefined;
      if (!type) continue;
      test(`${expect}/${file}`, () => {
        const validate = specValidator(type);
        const ok = validate(parse(readFileSync(join(FIXTURES, expect, file), 'utf8'), { version: '1.2' }));
        const unknownKeysOnly = (validate.errors ?? []).every((e) => e.keyword === 'unevaluatedProperties' || e.keyword === 'additionalProperties');
        if (expect === 'valid') assert.ok(ok, JSON.stringify(validate.errors));
        else if (expect === 'warning') assert.ok(!ok && unknownKeysOnly, JSON.stringify(validate.errors));
        else assert.ok(!ok && !unknownKeysOnly, 'expected an error');
      });
    }
  }

  test('every fixture file is covered by one of the lists above', () => {
    for (const expect of ['valid', 'warning', 'invalid']) {
      for (const file of readdirSync(join(FIXTURES, expect))) assert.match(file, /\.(info|ifw|mfr|dev|fam|plt)\.yaml$/, file);
    }
  });

  test('valid/monorepo-entry.file-only: checked without its .ifw.yaml, only the fields the defaults would give are missing', async () => {
    const r = await only(join(FIXTURES, 'valid/monorepo-entry.file-only.info.yaml'), { local: false });
    assert.deepEqual(
      errors(r).map((d) => d.message).sort(),
      ['missing required field `authors`', 'missing required field `kind`'],
      messages(r),
    );
    assert.equal(errors(r).length, 2);
  });
});
