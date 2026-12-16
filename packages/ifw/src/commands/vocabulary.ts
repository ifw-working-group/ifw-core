import { defineCommand } from 'citty';
import { VOCABULARY_FILE } from '../lib/paths.js';
import { paint } from '../lib/report.js';
import { featureTerms, vocabularySeeded } from '../lib/vocabulary.js';

export default defineCommand({
  meta: { name: 'vocabulary', description: 'List the `features` vocabulary: each term, its definition and its former names.' },
  args: { json: { type: 'boolean', description: 'Print the terms as JSON.' } },
  run({ args }) {
    const terms = featureTerms();
    if (args.json) {
      console.log(JSON.stringify({ seeded: vocabularySeeded(), terms }, null, 2));
      return;
    }
    if (!vocabularySeeded()) {
      console.log(
        [
          'No `features` vocabulary was found, so `features` takes any kebab-case term, and nothing',
          'checks or moves terms between `features` and `tags`.',
          paint('dim', `ifw reads it from ${VOCABULARY_FILE || 'nowhere: IFW_VOCABULARY is empty'} (or from the file IFW_VOCABULARY names).`),
        ].join('\n'),
      );
      return;
    }
    const width = Math.max(...terms.map((entry) => entry.term.length));
    for (const entry of terms) {
      const aliases = entry.aliases.length ? paint('dim', `  (formerly: ${entry.aliases.join(', ')})`) : '';
      const needs = entry.requires_one_of?.length ? paint('dim', `  (list with one of: ${entry.requires_one_of.join(', ')})`) : '';
      console.log(`${paint('bold', entry.term.padEnd(width))}  ${entry.definition}${aliases}${needs}`);
    }
    console.log(paint('dim', '\nAnything that is not a term here goes in `tags`.'));
  },
});
