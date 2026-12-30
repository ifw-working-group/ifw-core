import { readFileSync } from 'node:fs';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';

const GITHUB = 'https://github.com/ifw-working-group/ifw-core';

/** The hardware pages are outside the docs collection, so the link validator can't see them; it is told which exist. */
const hardware = new Set(['/hardware/', ...JSON.parse(readFileSync(new URL('./src/data/hardware.json', import.meta.url), 'utf8')).map((record) => record.path)]);

export default defineConfig({
  site: 'https://ifw-wg.org',
  trailingSlash: 'always',
  // As HTML does it: a line break before a link is a space.
  compressHTML: true,
  integrations: [
    starlight({
      title: 'IFW',
      description: 'IFW is an open format for describing custom firmware and tools for music hardware, in an info.yaml file that sites, installers and other tools can read.',
      logo: { light: './src/assets/ifw-mark-black.svg', dark: './src/assets/ifw-mark-white.svg', alt: 'IFW', replacesTitle: true },
      favicon: '/favicon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: GITHUB }],
      editLink: { baseUrl: `${GITHUB}/edit/main/site/` },
      components: { Hero: './src/components/Hero.astro', SocialIcons: './src/components/SocialIcons.astro' },
      customCss: ['./src/styles/theme.css'],
      head: [
        // Written by scripts/agents.ts, one beside each page.
        { tag: 'link', attrs: { rel: 'alternate', type: 'text/markdown', href: './index.md' } },
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://ifw-wg.org/social.png' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://ifw-wg.org/social.png' } },
      ],
      plugins: [starlightLinksValidator({ exclude: ({ link }) => hardware.has(link) })],
      sidebar: [
        { label: 'About IFW', slug: 'about' },
        {
          label: 'Guides',
          items: [
            { label: 'Brands and device makers', slug: 'guides/brands' },
            { label: 'Firmware and tool authors', slug: 'guides/authors' },
            { label: 'Writing an info.yaml', slug: 'guides/writing-info-yaml' },
            { label: 'Sites, installers and tools', slug: 'guides/consumers' },
            { label: 'Site plugins', slug: 'guides/site-plugins' },
          ],
        },
        { label: 'Hardware lists', link: '/hardware/' },
        {
          label: 'Reference',
          items: ['reference/spec', 'reference/validation', 'reference/features', 'reference/schemas', 'reference/library'],
        },
        {
          label: 'ifw command line',
          items: [{ autogenerate: { directory: 'reference/cli' } }],
        },
      ],
    }),
  ],
});
