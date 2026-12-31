import { ingest, parseInfo } from 'instrument-firmware/core';

const repo = 'https://raw.githubusercontent.com/janedoe/example-firmware/main';
const text = await (await fetch(`${repo}/info.yaml`)).text();

const result = ingest({
  entry: parseInfo('info.yaml', text),
  // The repo's releases, as you fetched them from the forge.
  releases: [{ tag: 'v1.3.0', date: '2026-03-01', assets: ['example-1.3.0.bin'] }],
});

if (result.optedOut) {
  // The author asks not to be listed. Take down any listing you have.
} else if (result.entry) {
  // The entry to list, with invalid parts already removed.
  console.log(result.entry.name, result.version);
} else {
  // The file can't be used. Say why.
  for (const { pointer, reason } of result.rejected) console.error(pointer, reason);
}

// Tell the author what you left out.
for (const { pointer, reason } of result.dropped) console.warn(pointer, reason);
