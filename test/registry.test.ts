/**
 * Checks the shared hardware lists in registry/: every record against its
 * schema, and the rules across records (hardware.ts `loadRegistry`): file
 * name is the slug, ids and names are unique, references resolve to the
 * right type, `variant_of` / `based_on` / `replaced_by` don't loop. Any
 * problem, warning or error, fails.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOST_TYPES, loadRegistry, resolveHardware } from '../packages/ifw/src/lib/hardware.js';

const dir = fileURLToPath(new URL('../registry/', import.meta.url));
const registry = loadRegistry(dir);

describe('registry/', () => {
  test('has records of every type', () => {
    for (const type of ['mfr', 'dev', 'plt'] as const) {
      assert.ok(registry.records.some((r) => r.type === type), `no ${type} records`);
    }
  });

  test('has no problems', () => {
    const report = registry.problems.map((p) => `${p.severity}: ${p.file}: ${p.message}`).join('\n');
    assert.equal(registry.problems.length, 0, report);
  });

  test('every device names a manufacturer that resolves', () => {
    for (const record of registry.records.filter((r) => r.type === 'dev')) {
      assert.ok(record.refs.manufacturer, `${record.file} has no resolvable manufacturer`);
    }
  });

  test('the hosts used in the spec, examples and fixtures resolve', () => {
    for (const slug of ['korg-nts-1', 'korg-nts-1-mk2', 'novation-launchpad-x', 'music-thing-workshop-computer', 'raspberry-pi-pico', 'daisy-seed', 'm5stack-cardputer']) {
      const result = resolveHardware(slug, HOST_TYPES, registry);
      assert.ok(result.ok && result.via === 'slug', `\`${slug}\` does not resolve by slug`);
    }
    const stlink = resolveHardware('st-link', ['dev'], registry);
    assert.ok(stlink.ok, '`st-link` (install.requires_hardware) does not resolve to a device');
  });
});
