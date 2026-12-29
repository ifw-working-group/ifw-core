import { resolveHardware } from 'instrument-firmware/core';

// A slug, an alias or an id.
const found = resolveHardware('nts-1-mk2');

if (found.ok) {
  // 'dev_01M9…', 'korg-nts-1-mk2', 'alias'
  console.log(found.record.id, found.record.slug, found.via);
} else {
  console.log(found.reason, found.suggestions);
}
