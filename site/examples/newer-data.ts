import { ingest, loadRegistry, loadVocabulary, parseInfo } from 'instrument-firmware/core';

// A folder holding the registry.json you downloaded.
const hardware = loadRegistry('./hardware');
// An error here can mean that the lists need a newer version of the package.
for (const { severity, message } of hardware.problems) if (severity === 'error') throw new Error(message);

// A folder holding features.json and manifest.json. Throws if they need a newer version of the package.
const vocabulary = loadVocabulary('./vocabulary');

export const read = (text: string) => ingest({ entry: parseInfo('info.yaml', text) }, { hardware, vocabulary });
