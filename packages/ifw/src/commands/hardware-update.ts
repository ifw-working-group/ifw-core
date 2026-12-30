/** `ifw hardware update`: install the newest release of the hardware lists. */
import { fail } from '../lib/args.js';
import { TYPE_DIRS } from '../lib/hardware.js';
import { REGISTRY_DIR, VERSION } from '../lib/paths.js';
import { CORE_REPO, createGithubReleaseClient, pluginRepo, type ReleaseClient } from '../lib/plugin-install.js';
import { installRegistry, newestCompatible, registryReleases } from '../lib/registry-install.js';
import { chooseRegistryDir, installedRegistry, registryStore, registryVersion, usesInstalled } from '../lib/registry-store.js';
import { paint } from '../lib/report.js';
import { HARDWARE_TYPES } from '../lib/schema.js';
import { compareVersions } from '../lib/versions.js';

/** The client, whether installed lists are used here, and the version are parameters for tests. */
export async function updateHardware(
  client: ReleaseClient = createGithubReleaseClient(),
  { bundledDir = REGISTRY_DIR, replaces = usesInstalled(), ifwVersion = VERSION } = {},
): Promise<void> {
  const repo = pluginRepo();
  try {
    const releases = registryReleases(await client.releases(repo));
    if (!releases.length) return console.log(`No hardware lists have been released from ${repo} yet.`);

    const installed = installedRegistry();
    const inUse = replaces && chooseRegistryDir(bundledDir, ifwVersion) === bundledDir ? registryVersion(bundledDir) : installed?.version;
    // Lists from another repo (IFW_PLUGIN_REPO) are always replaced: their versions say nothing about this one's.
    const sameRepo = !installed || installed.repo.toLowerCase() === repo.toLowerCase();
    const newer = sameRepo && inUse ? releases.filter(({ version }) => (compareVersions(version, inUse) ?? 1) > 0) : releases;
    if (!newer.length) return console.log(`${paint('dim', '·')} hardware lists ${inUse} are the newest release`);

    const { candidate: newest, tooNew } = await newestCompatible(client, repo, newer, ifwVersion);
    const updateIfw = tooNew && `hardware lists ${tooNew.version} need ifw ${tooNew.ifw}, and this is ifw ${ifwVersion}. Update ifw to get them.`;
    // Not a failure: a CI job that runs this first shouldn't start failing because newer lists came out.
    if (!newest) return console.log(`${paint('yellow', '·')} nothing newer for this version: ${updateIfw}`);

    const lists = await installRegistry(client, repo, newest, ifwVersion);
    const was = inUse && inUse !== newest.version ? ` (was ${inUse})` : '';
    console.log(`${paint('green', '✔')} hardware lists ${newest.version}${was}${repo === CORE_REPO ? '' : ` from ${repo}`}`);
    console.log(paint('dim', `  ${HARDWARE_TYPES.map((type) => `${(lists[TYPE_DIRS[type]] as unknown[]).length} ${TYPE_DIRS[type]}`).join(', ')}`));
    if (updateIfw) console.log(paint('yellow', `  Newer ${updateIfw}`));
    if (!replaces) console.log(paint('yellow', `  This ifw reads the lists in ${bundledDir}, not the installed ones.`));
    else if (chooseRegistryDir(bundledDir, ifwVersion) !== registryStore()) console.log(paint('dim', `  ifw's own copy (${registryVersion(bundledDir)}) is as new, so it is the one used.`));
  } catch (error) {
    return fail(`could not update the hardware lists: ${(error as Error).message}`);
  }
}
