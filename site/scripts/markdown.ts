/**
 * Turns the repo's Markdown files into Starlight pages: the title moves into
 * frontmatter, and links between the files become links between the site's
 * pages, or links to GitHub for files the site doesn't show.
 */
import { existsSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

export const GITHUB = 'https://github.com/ifw-working-group/ifw-core';

export interface Page {
  /** The file in the repo, relative to its root. */
  source: string;
  /** Where the site shows it. */
  route: string;
  description: string;
  /** Overrides the file's own heading. */
  title?: string;
  /** Sidebar label, when the title is too long for it. */
  label?: string;
}

/** Repo paths the site has a page for, besides the pages themselves. */
export type Routes = Record<string, string>;

/**
 * Where a link in the repo file `source` points on the site. Throws when a
 * relative link points at nothing, since that is broken on GitHub too.
 */
export function rewriteTarget(target: string, source: string, routes: Routes, root: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return target;
  const [path = '', hash = ''] = target.split(/(?=#)/);
  const file = posix.normalize(posix.join(posix.dirname(source), path));
  const route = routes[`${file}${hash}`] ?? (routes[file] && `${routes[file]}${hash}`);
  if (route) return route;
  const absolute = join(root, file);
  if (file.startsWith('..') || !existsSync(absolute)) throw new Error(`${source}: the link ${target} points at nothing`);
  return `${GITHUB}/${statSync(absolute).isDirectory() ? 'tree' : 'blob'}/main/${file.replace(/\/$/, '')}${hash}`;
}

/** Rewrites every link outside code fences and inline code. */
export function rewriteLinks(text: string, rewrite: (target: string) => string): string {
  let fence: string | undefined;
  return text
    .split('\n')
    .map((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
        return line;
      }
      if (fence) return line;
      return line
        .replace(/(`+)[^`]*?\1|\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (whole, _ticks, target?: string, title?: string) =>
          target === undefined ? whole : `](${rewrite(target)}${title ?? ''})`,
        )
        .replace(/^(\[[^\]]+\]:\s+)(\S+)/, (_whole, label: string, target: string) => `${label}${rewrite(target)}`);
    })
    .join('\n');
}

export function frontmatter(fields: Record<string, unknown>): string {
  // JSON is YAML, so nothing needs escaping by hand.
  const lines = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  return `---\n${lines.join('\n')}\n---\n`;
}

export const plain = (markdown: string): string => markdown.replace(/`/g, '');

/** A repo file as a page of the site. */
export function toPage(text: string, page: Page, routes: Routes, root: string): string {
  const body = text.replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  const heading = /^# (.+)\n/.exec(body);
  if (!heading) throw new Error(`${page.source}: expected the file to start with a \`# \` heading`);
  const head = frontmatter({
    title: page.title ?? plain(heading[1]!),
    description: page.description,
    editUrl: `${GITHUB}/edit/main/${page.source}`,
    sidebar: page.label ? { label: page.label } : undefined,
  });
  return head + rewriteLinks(body.slice(heading[0].length), (target) => rewriteTarget(target, page.source, routes, root));
}
