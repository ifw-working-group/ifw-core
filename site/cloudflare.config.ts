/**
 * The docs site (https://ifw-wg.org/): the static files that `pnpm docs:build`
 * writes to site/dist/, and a small Worker (src/worker.ts) that serves a page
 * as Markdown when asked. scripts/output.ts puts the two together. .github/workflows/site.yml deploys it
 * on each push to main, with `pnpm docs:deploy`, and gives each pull request a
 * preview of its own. The schema site is a separate Worker: see
 * ../cloudflare.config.ts.
 */
import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'ifw-site',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-17',
    env: { ASSETS: bindings.assets() },
    domains: ['ifw-wg.org'],
    workersDev: false,
    // Pull request previews, at https://pr-<number>-ifw-site.<account>.workers.dev/.
    previewUrls: true,
    assets: {
      // Astro writes <page>/index.html, and links end in a slash.
      htmlHandling: 'force-trailing-slash',
      notFoundHandling: '404-page',
      // Only pages go through the Worker: scripts, styles and images are served without it.
      runWorkerFirst: ['/', '/*/'],
    },
  },
});
