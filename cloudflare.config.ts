/**
 * The schema site (https://schema.ifw-wg.org/): an assets-only Worker that
 * serves what `pnpm site:build` writes to dist/site/ (schemas, vocabulary,
 * hardware lists, `_headers`, `_redirects`). Deploy with `pnpm site:deploy`.
 * See schemas/README.md.
 */
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'ifw-schema-site',
    compatibilityDate: '2026-12-17',
    domains: ['schema.ifw-wg.org'],
    workersDev: false,
    assets: {
      // Only JSON files: no HTML pretty URLs, and a plain 404 for anything else.
      htmlHandling: 'none',
      notFoundHandling: 'none',
    },
  },
});
