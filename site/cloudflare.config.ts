/**
 * The docs site (https://ifw-wg.org/): an assets-only Worker that serves what
 * `pnpm docs:build` writes to site/dist/. .github/workflows/site.yml deploys it
 * on each push to main, with `pnpm docs:deploy`, and gives each pull request a
 * preview of its own. The schema site is a separate Worker: see
 * ../cloudflare.config.ts.
 */
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'ifw-site',
    compatibilityDate: '2026-12-17',
    domains: ['ifw-wg.org'],
    workersDev: false,
    // Pull request previews, at https://pr-<number>-ifw-site.<account>.workers.dev/.
    previewUrls: true,
    assets: {
      // Astro writes <page>/index.html, and links end in a slash.
      htmlHandling: 'force-trailing-slash',
      notFoundHandling: '404-page',
    },
  },
});
