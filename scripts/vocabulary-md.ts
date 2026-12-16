/**
 * Writes vocabulary/TERMS.md, the readable list of the `features` vocabulary,
 * from vocabulary/features.json. `pnpm vocabulary:md` regenerates it;
 * test/vocabulary.test.ts fails when it is out of date.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

interface Term {
  term: string;
  group: string;
  definition: string;
  aliases: string[];
  requires_one_of?: string[];
}
interface Vocabulary {
  version: string;
  terms: Term[];
}

export const VOCABULARY_JSON = new URL('../vocabulary/features.json', import.meta.url);
export const TERMS_MD = new URL('../vocabulary/TERMS.md', import.meta.url);

const code = (value: string): string => `\`${value}\``;
const title = (group: string): string =>
  group === 'midi' ? 'MIDI' : group[0]!.toUpperCase() + group.slice(1).replace(/-/g, ' ');

export function renderTerms(vocabulary: Vocabulary): string {
  const groups = [...new Set(vocabulary.terms.map((t) => t.group))];
  const lines = [
    '<!-- Generated from features.json by `pnpm vocabulary:md`. Do not edit by hand. -->',
    '',
    '# `features` terms',
    '',
    `Version ${vocabulary.version}: ${vocabulary.terms.length} terms in ${groups.length} groups. ` +
      'An entry lists the terms that are true of it under `features`; anything else goes in `tags`. ' +
      'Groups are for browsing only. The rules for terms, where they came from, and how to migrate existing tags are in [README.md](README.md).',
    '',
    `**Groups:** ${groups.map((g) => `[${title(g)}](#${title(g).toLowerCase().replace(/ /g, '-')})`).join(' · ')}`,
  ];
  for (const group of groups) {
    const terms = vocabulary.terms.filter((t) => t.group === group);
    lines.push('', `## ${title(group)}`, '', '| Term | Definition |', '|---|---|');
    for (const t of terms) {
      const notes = [
        t.requires_one_of ? `List with ${t.requires_one_of.map(code).join(' or ')}.` : '',
        t.aliases.length ? `Formerly ${t.aliases.map(code).join(', ')}.` : '',
      ].filter(Boolean);
      lines.push(`| ${code(t.term)} | ${t.definition}${notes.length ? ` *${notes.join(' ')}*` : ''} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export const readVocabulary = (): Vocabulary => JSON.parse(readFileSync(VOCABULARY_JSON, 'utf8')) as Vocabulary;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  writeFileSync(TERMS_MD, renderTerms(readVocabulary()));
  console.log('wrote vocabulary/TERMS.md');
}
