/**
 * Puts the built site and its Worker where `cf ... --prebuilt` looks for them,
 * .cloudflare/output/ (Cloudflare's Build Output Specification):
 *
 *   tsx scripts/output.ts [--preview]
 *
 * `cf deploy <directory>` does the same, but only for a site with no code, and
 * `cf build` would have Astro build the site as an app of its own. The Worker
 * is one file with no imports, so removing its types is all the build it needs.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanBuildOutputDir, getWorkerBundleDir, readBuildOutput, writeAssets, writeRootConfig, writeWorkerConfig } from '@cloudflare/build-output-utils';
import { loadAndParseConfig } from '@cloudflare/config';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
if (!existsSync(join(dist, 'llms.txt'))) throw new Error('site/dist/ is missing or incomplete: run `pnpm docs:build` first');

const isPreview = process.argv.includes('--preview');
const { config } = await loadAndParseConfig(join(root, 'cloudflare.config.ts'), { isPreview, mode: undefined });
if (!config.worker) throw new Error('site/cloudflare.config.ts defines no Worker');

await cleanBuildOutputDir(root);
await writeRootConfig({ root, buildContext: { isPreview, mode: undefined }, producer: { name: 'ifw-site', version: '0.0.0' } });
await writeAssets({ root, sourceDirectory: dist });

const { outputText } = ts.transpileModule(readFileSync(join(root, 'src/worker.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
});
if (/^\s*import\b/m.test(outputText)) throw new Error('site/src/worker.ts has an import, which this script does not bundle');
mkdirSync(getWorkerBundleDir(root), { recursive: true });
writeFileSync(join(getWorkerBundleDir(root), 'worker.js'), outputText);
await writeWorkerConfig({ root, config: config.worker, manifest: { type: 'complete', mainModule: 'worker.js', modules: { 'worker.js': { type: 'esm' } } } });

await readBuildOutput(root);
console.log(`wrote the ${isPreview ? 'preview' : 'production'} build of ${config.worker.name} to site/.cloudflare/output/`);
