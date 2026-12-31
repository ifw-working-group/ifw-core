import { ingest, parseInfo, type ReleaseInput } from 'instrument-firmware/core';

// Fetched by you: each file's text by its path in the repo, and the releases.
declare const files: Map<string, string>;
declare const releases: ReleaseInput[];

const result = ingest({
  entry: parseInfo('cards/looper/info.yaml', files.get('cards/looper/info.yaml')!),
  // Every .ifw.yaml from the repo root down to the entry's folder, root first.
  defaults: [parseInfo('.ifw.yaml', files.get('.ifw.yaml')!)],
  releases,
  // With several entries, each gets only the releases its `release_tags` match.
  entries: 2,
});
