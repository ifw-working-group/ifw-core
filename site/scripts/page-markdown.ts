/** Turns a built page into Markdown, for tools that ask for it instead of HTML. */
import type { Element, Nodes, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toMdast } from 'hast-util-to-mdast';
import { toString } from 'hast-util-to-string';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown } from 'mdast-util-to-markdown';
import { SKIP, visit } from 'unist-util-visit';

export interface PageMarkdown {
  title: string;
  description: string;
  url: string;
  /** The page's content, from its `# ` heading on. */
  body: string;
}

/** The first element that `test` accepts. */
export function find(tree: Nodes, test: (element: Element) => boolean): Element | undefined {
  let found: Element | undefined;
  visit(tree, 'element', (element) => {
    if (found || !test(element)) return undefined;
    found = element;
    return false;
  });
  return found;
}

export const hasClass = (element: Element, name: string): boolean => Array.isArray(element.properties.className) && element.properties.className.includes(name);

/** Parts of a page that only make sense on screen. */
const SKIPPED_TAGS = new Set(['script', 'style', 'link', 'svg', 'form', 'button', 'footer']);
const skipped = (element: Element): boolean =>
  SKIPPED_TAGS.has(element.tagName) ||
  element.properties.hidden !== undefined ||
  element.properties.ariaHidden === 'true' ||
  element.properties.role === 'status' ||
  ['sr-only', 'sl-anchor-link'].some((name) => hasClass(element, name));

/** Highlighted code keeps each line in an element of its own, with no line break between them. */
const isLine = (element: Element): boolean => hasClass(element, 'ec-line') || hasClass(element, 'line');

function plainCode(pre: Element): void {
  const lines: string[] = [];
  visit(pre, 'element', (element) => {
    if (!isLine(element)) return undefined;
    lines.push(toString(element).replace(/\n$/, ''));
    return SKIP;
  });
  const language = pre.properties.dataLanguage;
  pre.children = [
    {
      type: 'element',
      tagName: 'code',
      properties: typeof language === 'string' ? { className: [`language-${language}`] } : {},
      children: [{ type: 'text', value: lines.length ? lines.join('\n') : toString(pre) }],
    },
  ];
}

/** A list of facts, one `- Name: value` line each. */
function factList(dl: Element): void {
  const items: Element[] = [];
  visit(dl, 'element', (element) => {
    if (element.tagName === 'dt') items.push({ type: 'element', tagName: 'li', properties: {}, children: [...element.children, { type: 'text', value: ': ' }] });
    if (element.tagName === 'dd') items.at(-1)!.children.push(...element.children);
  });
  dl.tagName = 'ul';
  dl.children = items;
}

/** Reads a built page. `site` is the address that its links are relative to. */
export function pageMarkdown(html: string, path: string, site: string): PageMarkdown {
  const tree: Root = fromHtml(html);
  const url = new URL(path, site).href;
  const title = find(tree, (element) => element.tagName === 'h1');
  const description = find(tree, (element) => element.tagName === 'meta' && element.properties.name === 'description');
  const main = find(tree, (element) => element.tagName === 'main');
  if (!main || !title || typeof description?.properties.content !== 'string') throw new Error(`${path}: expected a \`main\`, an \`h1\` and a description`);

  visit(main, 'element', (element, index, parent) => {
    if (skipped(element)) {
      parent!.children.splice(index!, 1);
      return [SKIP, index!];
    }
    if (element.tagName === 'pre') {
      plainCode(element);
      return SKIP;
    }
    if (element.tagName === 'dl') factList(element);
    // A button's icon leaves a space behind.
    if (hasClass(element, 'sl-link-button')) element.children = [{ type: 'text', value: toString(element).trim() }];
    // Absolute, so that a link works wherever the text ends up.
    if (typeof element.properties.href === 'string') element.properties.href = new URL(element.properties.href, url).href;
    if (typeof element.properties.src === 'string') element.properties.src = new URL(element.properties.src, url).href;
    return undefined;
  });

  const markdown = toMarkdown(toMdast(main) as Parameters<typeof toMarkdown>[0], { bullet: '-', rule: '-', extensions: [gfmToMarkdown({ tablePipeAlign: false })] });
  // `&` needs no escape in an address, and one would end up in what a tool copies.
  const body = markdown.replace(/\]\(\S+\)/g, (link) => link.replaceAll('\\&', '&'));
  return { title: toString(title).trim(), description: description.properties.content, url, body };
}
