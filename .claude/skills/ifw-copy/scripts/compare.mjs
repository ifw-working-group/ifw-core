#!/usr/bin/env node
// Lists what a copy edit added to or removed from a file, other than its wording:
// code blocks, inline code, links, numbers and headings.
// Usage: compare.mjs [--base <ref>] <file>...
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const args = process.argv.slice(2);
let base = 'HEAD';
const at = args.indexOf('--base');
if (at !== -1) base = args.splice(at, 2)[1];
if (!args.length || !base) {
  console.error('Usage: compare.mjs [--base <ref>] <file>...');
  process.exit(2);
}

const git = (...params) => execFileSync('git', params, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const root = git('rev-parse', '--show-toplevel').trim();
git('rev-parse', '--verify', `${base}^{commit}`);

const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match.slice(1).find((group) => group !== undefined).trim());

/** The parts of a text that a copy edit should keep. */
function parts(source, name) {
  let text = source.replace(/\r\n/g, '\n');
  const found = {};
  if (name.endsWith('.astro')) {
    // The styles hold no copy, and their numbers would drown the rest.
    text = text.replace(/<style[\s\S]*?<\/style>/g, '');
    found['code block'] = [];
  } else {
    const blocks = [];
    text = text.replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, (block) => (blocks.push(block.trim()), ''));
    found['code block'] = blocks;
  }
  found.link = all(text, /\]\(([^)\s]+)[^)]*\)|\b(?:href|src)=["']([^"']+)["']|\bhref: '([^']+)'|(?<![("'=])(https?:\/\/[^\s)<>"'`]+)/g);
  // Links are listed above, so their digits don't count as numbers.
  const prose = text.replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/[^\s)<>"'`]+/g, 'URL').replace(/\b(?:href|src)=["'][^"']*["']|\bhref: '[^']*'/g, '');
  found['inline code'] = all(prose, /`([^`\n]+)`|<code[^>]*>([^<]*)<\/code>/g);
  found.number = all(prose.replace(/`[^`\n]+`/g, ''), /(?<![\w#&])(\d[\d.,]*\d|\d)(?!\w)/g);
  found.heading = all(text, /^(#{1,6} .+)$|<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gm);
  return found;
}

/** Items in `a` that `b` has fewer of. */
function missing(a, b) {
  const left = new Map();
  for (const item of b) left.set(item, (left.get(item) ?? 0) + 1);
  const gone = new Map();
  for (const item of a) {
    if (left.get(item)) left.set(item, left.get(item) - 1);
    else gone.set(item, (gone.get(item) ?? 0) + 1);
  }
  return gone;
}

let differences = 0;
for (const file of args) {
  const path = relative(root, resolve(file));
  let before;
  try {
    before = git('show', `${base}:${path}`);
  } catch {
    console.log(`${file}: not in ${base}, nothing to compare`);
    continue;
  }
  const old = parts(before, file);
  const now = parts(readFileSync(file, 'utf8'), file);
  const lines = [];
  for (const kind of Object.keys(old)) {
    for (const [sign, items, other] of [['-', missing(old[kind], now[kind]), now[kind]], ['+', missing(now[kind], old[kind]), old[kind]]]) {
      for (const [item, count] of items) {
        // "fewer" and "more" mean that the other version still has it somewhere.
        const note = other.includes(item) ? (sign === '-' ? '  (fewer)' : '  (more)') : '';
        lines.push(`  ${sign} ${kind}: ${item.replace(/\n/g, '\n      ')}${count > 1 ? ` ×${count}` : ''}${note}`);
      }
    }
  }
  differences += lines.length;
  console.log(lines.length ? `${file}\n${lines.join('\n')}` : `${file}: same code, links, numbers and headings`);
}
console.log(`\n${differences} ${differences === 1 ? 'difference' : 'differences'} to explain.`);
