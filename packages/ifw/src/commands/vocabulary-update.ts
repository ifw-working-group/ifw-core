/** `ifw vocabulary update`: install the newest release of the `features` vocabulary. */
import { fail } from '../lib/args.js';
import { VERSION, VOCABULARY_FILE } from '../lib/paths.js';
import { CORE_REPO, createGithubReleaseClient, pluginRepo, type ReleaseClient } from '../lib/plugin-install.js';
import { paint } from '../lib/report.js';
import { compareVersions } from '../lib/versions.js';
import { installVocabulary, vocabularyReleases } from '../lib/vocabulary-install.js';
import { chooseVocabularyFile, installedVocabulary, usesInstalledVocabulary, versionBeside } from '../lib/vocabulary-store.js';

/** The client, whether an installed vocabulary is used here, and the version of `ifw` are parameters for tests. */
export async function updateVocabulary(
  client: ReleaseClient = createGithubReleaseClient(),
  { bundledFile = VOCABULARY_FILE, replaces = usesInstalledVocabulary(), ifwVersion = VERSION } = {},
): Promise<void> {
  const repo = pluginRepo();
  try {
    const releases = vocabularyReleases(await client.releases(repo));
    if (!releases.length) return console.log(`No \`features\` vocabulary has been released from ${repo} yet.`);

    const installed = installedVocabulary();
    const inUse = replaces && chooseVocabularyFile(bundledFile, ifwVersion) === bundledFile ? versionBeside(bundledFile) : installed?.version;
    // One from another repo (IFW_PLUGIN_REPO) is always replaced: its version says nothing about this one's.
    const sameRepo = !installed || installed.repo.toLowerCase() === repo.toLowerCase();
    const newer = sameRepo && inUse ? releases.filter(({ version }) => (compareVersions(version, inUse) ?? 1) > 0) : releases;
    if (!newer.length) return console.log(`${paint('dim', '·')} vocabulary ${inUse} is the newest release`);

    const { installed: now, skipped } = await installVocabulary(client, repo, newer, ifwVersion);
    if (now) {
      const was = inUse && inUse !== now.version ? ` (was ${inUse})` : '';
      console.log(`${paint('green', '✔')} vocabulary ${now.version}${was}${repo === CORE_REPO ? '' : ` from ${repo}`}: ${now.terms} terms`);
    } else {
      console.log(`${paint('dim', '·')} ${inUse ? `vocabulary ${inUse} is the newest this ifw can read` : 'no release of the vocabulary works with this ifw'}`);
    }
    if (skipped[0]) console.log(paint('yellow', `  Vocabulary ${skipped[0].version} needs ifw ${skipped[0].ifw}, and this is ifw ${ifwVersion}. Update ifw to get it.`));
    if (!now) return;
    if (!replaces) console.log(paint('yellow', `  This ifw reads ${bundledFile || 'no vocabulary (IFW_VOCABULARY is empty)'}, not the installed one.`));
    else if (chooseVocabularyFile(bundledFile, ifwVersion) === bundledFile) console.log(paint('dim', `  ifw's own copy (${versionBeside(bundledFile)}) is as new, so it is the one used.`));
  } catch (error) {
    return fail(`could not update the vocabulary: ${(error as Error).message}`);
  }
}
