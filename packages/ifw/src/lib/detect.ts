/**
 * Prefill for `ifw init`: what can be read from a repository without asking.
 * Every detector is tolerant. A missing or unreadable file is "not detected".
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { latestTag, remoteUrl, userName } from './git.js';

export interface Detected<T> {
  value: T;
  /** Where it came from, for messages such as "from git remote". */
  from: string;
}

export interface DetectedVersion {
  version: string;
  date?: string;
  url?: string;
}

export interface Detection {
  name?: Detected<string>;
  summary?: Detected<string>;
  license?: Detected<string>;
  source?: Detected<string>;
  author?: Detected<{ name: string; url?: string }>;
  version?: Detected<DetectedVersion>;
}

export interface DetectOptions {
  /** Longest summary to produce. Default 280, the core limit. */
  summaryLimit?: number;
}

function readText(file: string): string | undefined {
  try {
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

function readJson(file: string): Record<string, unknown> | undefined {
  const text = readText(file);
  if (!text) return undefined;
  try {
    const data = JSON.parse(text) as unknown;
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** A licence as named in text: its name as a regex, and the SPDX id of each version. */
interface NamedLicense {
  name: string;
  versions: Record<string, string>;
}

const NAMED_LICENSES: NamedLicense[] = [
  { name: 'GNU Affero General Public Licen[cs]e', versions: { 3: 'AGPL-3.0-only' } },
  { name: 'GNU (?:Lesser|Library) General Public Licen[cs]e', versions: { 2: 'LGPL-2.0-only', 2.1: 'LGPL-2.1-only', 3: 'LGPL-3.0-only' } },
  { name: 'GNU General Public Licen[cs]e', versions: { 2: 'GPL-2.0-only', 3: 'GPL-3.0-only' } },
  { name: 'Mozilla Public Licen[cs]e', versions: { 2: 'MPL-2.0' } },
  { name: 'Apache Licen[cs]e', versions: { 2: 'Apache-2.0' } },
];

/** Licences known by a sentence of their own, which other licences don't quote. */
const LICENSE_SENTENCES: { sentence: string; id: (text: string) => string }[] = [
  { sentence: 'This is free and unencumbered software released into the public domain', id: () => 'Unlicense' },
  { sentence: 'Permission is hereby granted, free of charge', id: () => 'MIT' },
  { sentence: 'Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee', id: () => 'ISC' },
  {
    sentence: 'Redistribution and use in source and binary forms',
    id: (text) => (/Neither\s+the\s+name\s+of/i.test(text) ? 'BSD-3-Clause' : 'BSD-2-Clause'),
  },
];

const VERSION = String.raw`\bv(?:ersion|\.)? ?(\d+(?:\.\d+)?)`;

/** What Markdown and centring put around a title. */
const MARKUP = String.raw`[#*_\t\x20]*`;

/** A name alone on its line, or with a version and date: `## GNU General Public License v3.0`. */
const titleLine = (name: string) => String.raw`^${MARKUP}(?:The )?${name}(?:,? \(?${VERSION}\)?(?:, (?:\d+ )?[a-z]+ \d{4})?)?${MARKUP}$`;

/** Longer than any notice ("licensed under the …"): the text is a licence, and one it only mentions is not its own. */
const NOTICE_LIMIT = 3000;

/** A pattern from the tables above, where a space matches any run of whitespace. */
const spaced = (pattern: string, flags = 'i') => new RegExp(pattern.replace(/ /g, '\\s+'), flags);

const licenseOf = (license: NamedLicense, version: string | undefined): string | undefined =>
  version === undefined ? undefined : license.versions[version.replace(/\.0$/, '')];

/** The licence a short notice names first, such as "licensed under the GNU General Public License, version 3". */
function licenseInNotice(text: string): string | undefined {
  if (text.length > NOTICE_LIMIT) return undefined;
  const first = NAMED_LICENSES.flatMap((license) => {
    const match = spaced(`(?:${VERSION} of (?:the )?)?${license.name}`).exec(text);
    return match ? [{ license, match }] : [];
  }).sort((a, b) => a.match.index - b.match.index)[0];
  if (!first) return /CC0\s+1\.0\s+Universal/i.test(text) ? 'CC0-1.0' : undefined;
  const after = text.slice(first.match.index + first.match[0].length);
  return licenseOf(first.license, first.match[1] ?? spaced(VERSION).exec(after)?.[1]);
}

/**
 * Recognise a licence by its text: the first title or sentence that belongs to
 * a licence, wherever it is in the file. Licences name each other (GPL-3.0
 * names the Affero GPL, MPL-2.0 all three GNU licences), so a name in running
 * text counts only in a short notice, or ahead of a bundled permissive licence.
 */
export function recogniseLicense(input: string): string | undefined {
  const text = input.replace(/\r\n?/g, '\n').trim();
  const found: { index: number; id: () => string | undefined }[] = [];
  for (const license of NAMED_LICENSES) {
    const title = spaced(titleLine(license.name), 'im').exec(text);
    if (!title) continue;
    // The version is in the title, or the first one given after it.
    const rest = text.slice(title.index);
    found.push({ index: title.index, id: () => licenseOf(license, spaced(VERSION).exec(rest)?.[1]) });
  }
  const cc0 = spaced(String.raw`^${MARKUP}(?:Creative Commons )?CC0 1\.0 Universal`, 'im').exec(text);
  if (cc0) found.push({ index: cc0.index, id: () => 'CC0-1.0' });
  for (const { sentence, id } of LICENSE_SENTENCES) {
    const match = spaced(sentence).exec(text);
    if (match) found.push({ index: match.index, id: () => licenseInNotice(text.slice(0, match.index)) ?? id(text) });
  }
  const first = found.sort((a, b) => a.index - b.index)[0];
  return first ? first.id() : licenseInNotice(text);
}

const LICENSE_FILES = [
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'LICENCE',
  'LICENCE.md',
  'LICENSE-MIT',
  'COPYING',
  'COPYING.md',
  'COPYING.txt',
  'UNLICENSE',
];

function detectLicense(dir: string, pkg: Record<string, unknown> | undefined): Detected<string> | undefined {
  for (const file of LICENSE_FILES) {
    const text = readText(join(dir, file));
    const id = text ? recogniseLicense(text) : undefined;
    if (id) return { value: id, from: file };
  }
  const field = pkg?.license;
  if (typeof field === 'string' && /^[A-Za-z0-9.+-]+(?: (?:AND|OR|WITH) [A-Za-z0-9.+-]+)*$/.test(field)) {
    if (field !== 'UNLICENSED' && field !== 'SEE LICENSE IN LICENSE') return { value: field, from: 'package.json' };
  }
  return undefined;
}

function plainText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_]{1,3}([^`*_]+)[`*_]{1,3}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first `# Heading` and the first plain paragraph after it. */
function readmeParts(dir: string): { heading?: string; paragraph?: string } {
  let text: string | undefined;
  for (const file of ['README.md', 'readme.md', 'Readme.md', 'README']) {
    text = readText(join(dir, file));
    if (text) break;
  }
  if (!text) return {};
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const headingAt = lines.findIndex((line) => /^#\s+\S/.test(line));
  const heading = headingAt >= 0 ? plainText(lines[headingAt]!.replace(/^#\s+/, '')) || undefined : undefined;

  let paragraph: string | undefined;
  let inFence = false;
  let current: string[] = [];
  const flush = () => {
    if (!paragraph && current.length) {
      const first = current[0]!.trim();
      const skip = /^(?:!\[|\[!\[|<|\||>|[-*+] |\d+\. |#|---|===)/.test(first);
      const candidate = skip ? '' : plainText(current.join(' '));
      if (candidate) paragraph = candidate;
    }
    current = [];
  };
  for (const line of lines.slice(headingAt + 1)) {
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^\s*$/.test(line)) flush();
    else if (/^#{1,6}\s/.test(line)) {
      flush();
      if (paragraph) break;
    } else current.push(line);
    if (paragraph) break;
  }
  flush();
  return { heading, paragraph };
}

/** One line, at most `limit` characters, cut at a word boundary. */
export function fitSummary(text: string, limit: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= limit) return line;
  const cut = line.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > limit / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

export function githubOwner(source: string | undefined): string | undefined {
  return source ? /^https:\/\/github\.com\/([^/]+)\//.exec(`${source}/`)?.[1] : undefined;
}

export function detectProject(dirInput: string, options: DetectOptions = {}): Detection {
  const dir = resolve(dirInput);
  const limit = options.summaryLimit ?? 280;
  const found: Detection = {};
  const pkg = readJson(join(dir, 'package.json'));
  const readme = readmeParts(dir);

  const url = remoteUrl(dir);
  if (url) found.source = { value: url, from: 'git remote' };

  found.license = detectLicense(dir, pkg);

  if (typeof pkg?.name === 'string' && pkg.name.trim()) {
    found.name = { value: pkg.name.trim(), from: 'package.json' };
  } else if (readme.heading) {
    found.name = { value: readme.heading, from: 'README.md heading' };
  } else if (basename(dir)) {
    found.name = { value: basename(dir), from: 'directory name' };
  }

  if (typeof pkg?.description === 'string' && pkg.description.trim()) {
    found.summary = { value: fitSummary(pkg.description, limit), from: 'package.json' };
  } else if (readme.paragraph) {
    found.summary = { value: fitSummary(readme.paragraph, limit), from: 'README.md' };
  }

  const user = userName(dir);
  if (user) {
    const owner = githubOwner(found.source?.value);
    found.author = {
      value: { name: user, ...(owner ? { url: `https://github.com/${owner}` } : {}) },
      from: owner ? 'git config user.name and the remote owner' : 'git config user.name',
    };
  }

  const tag = latestTag(dir);
  if (tag) {
    const source = found.source?.value;
    const github = source && /^https:\/\/github\.com\//.test(source);
    found.version = {
      value: {
        version: tag.tag.replace(/^v(?=\d)/, ''),
        ...(tag.date ? { date: tag.date } : {}),
        ...(github ? { url: `${source}/releases/tag/${encodeURIComponent(tag.tag)}` } : {}),
      },
      from: 'latest git tag',
    };
  }
  return found;
}
