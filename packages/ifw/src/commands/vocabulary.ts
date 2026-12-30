import { defineCommand } from 'citty';
import { currentVocabularyFile } from '../lib/paths.js';
import { paint } from '../lib/report.js';
import { vocabulary, vocabularySeeded } from '../lib/vocabulary.js';

export default defineCommand({
  meta: { name: 'vocabulary', description: 'List the `features` vocabulary: each term, its definition and its former names. `ifw vocabulary update` installs its newest release.' },
  args: { json: { type: 'boolean', description: 'Print the terms as JSON.' } },
  async run({ args }) {
    // Dispatched here, as in `ifw hardware`, so the two commands work the same way.
    if (args._.length === 1 && args._[0] === 'update') return (await import('./vocabulary-update.js')).updateVocabulary();
    const { version, terms } = vocabulary();
    if (args.json) {
      console.log(JSON.stringify({ seeded: vocabularySeeded(), version, terms }, null, 2));
      return;
    }
    if (!vocabularySeeded()) {
      console.log(
        [
          'No `features` vocabulary was found, so `features` takes any kebab-case term, and nothing',
          'checks or moves terms between `features` and `tags`.',
          paint('dim', `ifw reads it from ${currentVocabularyFile() || 'nowhere: IFW_VOCABULARY is empty'} (or from the file IFW_VOCABULARY names).`),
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
    console.log(paint('dim', `\n${version ? `Version ${version}. ` : ''}Anything that is not a term here goes in \`tags\`.`));
  },
});
