/**
 * The governed `features` vocabulary and the evaluative-word list.
 *
 * The vocabulary is not seeded yet (README, Planned). Until it is, `features`
 * takes any kebab-case term, as the schema says, and the checks that need it
 * do nothing. When `vocabulary/features.json` appears at the repo root (or
 * `IFW_VOCABULARY` names a file), they start working without a code change.
 */
import { existsSync, readFileSync } from 'node:fs';
import { DATA_DIR, VOCABULARY_FILE } from './paths.js';

export interface FeatureTerm {
  term: string;
  definition: string;
  aliases: string[];
}

interface FeaturesFile {
  terms: FeatureTerm[];
}

let features: FeatureTerm[] | undefined;

export function featureTerms(): FeatureTerm[] {
  if (!features) {
    features = existsSync(VOCABULARY_FILE)
      ? (JSON.parse(readFileSync(VOCABULARY_FILE, 'utf8')) as FeaturesFile).terms
      : [];
  }
  return features;
}

export const vocabularySeeded = (): boolean => featureTerms().length > 0;

/** `Wave Tables` and `wave_tables` -> `wave-tables`. */
export function kebab(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * The vocabulary term a value stands for: the term itself, or the term it is
 * an alias or respelling of. Undefined when it is not in the vocabulary.
 */
export function canonicalFeature(value: string): string | undefined {
  const key = kebab(value);
  for (const entry of featureTerms()) {
    if (entry.term === key || entry.aliases.includes(key)) return entry.term;
  }
  return undefined;
}

let evaluative: string[] | undefined;

function evaluativeWords(): string[] {
  evaluative ??= (JSON.parse(readFileSync(`${DATA_DIR}evaluative.json`, 'utf8')) as { words: string[] }).words;
  return evaluative;
}

/** The evaluative words that appear in `text`, as whole words. */
export function findEvaluative(text: string): string[] {
  const haystack = ` ${text.toLowerCase().replace(/[^a-z0-9-]+/g, ' ')} `;
  return evaluativeWords().filter((word) => haystack.includes(` ${word} `));
}
