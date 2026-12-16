/**
 * The governed `features` vocabulary and the evaluative-word list.
 *
 * `features` takes only the terms, spelled exactly. A term's `aliases` are its
 * former names, kept after a rename or merge so files that use them still
 * resolve. Anything else matches nothing: ifw may suggest the nearest term by
 * spelling, but never rewrites to it.
 *
 * The vocabulary is `vocabulary/features.json` at the repo root (copied into
 * the package by `prepack`), or the file `IFW_VOCABULARY` names. With no file,
 * `features` takes any kebab-case term, as the schema says, and the checks
 * that need the vocabulary do nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { DATA_DIR, VOCABULARY_FILE } from './paths.js';

export interface FeatureTerm {
  term: string;
  definition: string;
  /** Former names of the term. */
  aliases: string[];
  group?: string;
  /** Terms of which an entry with this one lists at least one. */
  requires_one_of?: string[];
}

/** How a value matched a term: as the term itself or a former name of it. */
export interface FeatureMatch {
  term: string;
  via: 'term' | 'former';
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
 * The vocabulary term a value stands for, and how: the term itself or a former
 * name of it, after kebab-casing. Undefined when it is not in the vocabulary.
 */
export function matchFeature(value: string): FeatureMatch | undefined {
  const key = kebab(value);
  const terms = featureTerms();
  for (const entry of terms) if (entry.term === key) return { term: entry.term, via: 'term' };
  for (const entry of terms) if (entry.aliases.includes(key)) return { term: entry.term, via: 'former' };
  return undefined;
}

/** Edit distance between two strings, counting an adjacent swap as one edit. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/**
 * The term a value that matches nothing is probably a misspelling of: the
 * closest term within one edit per four characters (at least one), when only
 * one term is that close. Values under three characters get no suggestion
 * (`fx` is not `fm`). Catches plurals and British spellings (`wavetables`,
 * `quantiser`, `physical-modelling`), not synonyms. A suggestion only: nothing
 * rewrites to it.
 */
export function suggestFeature(value: string): string | undefined {
  const key = kebab(value);
  if (!key || matchFeature(key)) return undefined;
  if (key.length < 3) return undefined;
  const limit = Math.max(1, Math.floor(key.length / 4));
  let best: string | undefined;
  let bestDistance = Infinity;
  let tied = false;
  for (const { term } of featureTerms()) {
    const d = distance(key, term);
    if (d < bestDistance) [best, bestDistance, tied] = [term, d, false];
    else if (d === bestDistance) tied = true;
  }
  return bestDistance <= limit && !tied ? best : undefined;
}

/**
 * Listed terms whose `requires_one_of` is unmet (none of its terms is listed),
 * with the terms one of which is needed, in list order. Values that aren't
 * terms are skipped.
 */
export function unmetRequirements(listed: string[]): { term: string; oneOf: string[] }[] {
  const have = new Set(listed);
  const unmet: { term: string; oneOf: string[] }[] = [];
  for (const value of listed) {
    const oneOf = featureTerms().find((t) => t.term === value)?.requires_one_of;
    if (oneOf?.length && !oneOf.some((term) => have.has(term))) unmet.push({ term: value, oneOf });
  }
  return unmet;
}

/** `a`, `a` or `b`, `a`, `b` or `c`: terms in backticks, joined with "or". */
export const orList = (terms: string[]): string => {
  const quoted = terms.map((term) => `\`${term}\``);
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1)}` : (quoted[0] ?? '');
};

/** The vocabulary term a value stands for (`matchFeature`), or undefined. */
export const canonicalFeature = (value: string): string | undefined => matchFeature(value)?.term;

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
