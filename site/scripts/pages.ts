/** Which of the repo's Markdown files the site shows, and where. */
import type { Page, Routes } from './markdown.js';

export const PAGES: Page[] = [
  {
    source: 'packages/ifw/guide/author-guide.md',
    route: '/guides/writing-info-yaml/',
    description: 'The author guide: the facts-only rule, the fields people get wrong, opting out of listings, and monorepos.',
  },
  {
    source: 'plugins/README.md',
    route: '/guides/site-plugins/',
    description: 'How a site that reads info.yaml adds its own fields, publish requests, seeds and checks to ifw.',
  },
  {
    source: 'info-yaml-v1.md',
    route: '/reference/spec/',
    description: 'The info.yaml v1 draft spec: fields, value lists, extensions, files, identity and the hardware lists.',
    title: 'info.yaml v1 (draft spec)',
    label: 'info.yaml spec',
  },
  {
    source: 'docs/validation.md',
    route: '/reference/validation/',
    description: 'What is an error, a warning or an info in an info.yaml, and what every consumer does about each.',
  },
  {
    source: 'schemas/README.md',
    route: '/reference/schemas/',
    description: 'The JSON Schemas for info.yaml, .ifw.yaml, hardware records and the vocabulary, and the URLs that serve them.',
  },
  {
    source: 'vocabulary/TERMS.md',
    route: '/reference/features/',
    description: 'Every term that `features` may use, with its definition.',
    title: 'Features vocabulary',
  },
];

/** Repo paths that aren't pages but that the site covers. */
export const ROUTES: Routes = {
  ...Object.fromEntries(PAGES.map((page) => [page.source, page.route])),
  'schemas/': '/reference/schemas/',
  'plugins/': '/guides/site-plugins/',
  'registry/': '/hardware/',
  'packages/ifw/': '/reference/cli/',
  'packages/ifw/README.md#the-library-instrument-firmwarecore': '/reference/library/',
};
