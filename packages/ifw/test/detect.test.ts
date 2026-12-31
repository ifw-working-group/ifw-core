import assert from 'node:assert/strict';
import { basename, join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import { detectProject, fitSummary, githubOwner, recogniseLicense } from '../src/lib/detect.js';
import { withTempDir } from './helpers.js';
import { LICENSE_TEXTS } from './license-texts.js';

const MIT = `MIT License

Copyright (c) 2026 Jane Doe

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction.
`;

const GPL3 = `                    GNU GENERAL PUBLIC LICENSE
                       Version 3, 29 June 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <https://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.
`;

describe('recogniseLicense', () => {
  test('MIT', () => assert.equal(recogniseLicense(MIT), 'MIT'));
  test('GPL-3.0', () => assert.equal(recogniseLicense(GPL3), 'GPL-3.0-only'));
  test('GPL-2.0', () =>
    assert.equal(recogniseLicense('GNU GENERAL PUBLIC LICENSE\n Version 2, June 1991\n'), 'GPL-2.0-only'));
  test('LGPL is not mistaken for GPL', () =>
    assert.equal(recogniseLicense('GNU LESSER GENERAL PUBLIC LICENSE\n Version 3, 29 June 2007\n'), 'LGPL-3.0-only'));

  for (const [name, expected] of [
    ['GPL-3.0', 'GPL-3.0-only'],
    ['GPL-2.0', 'GPL-2.0-only'],
    ['AGPL-3.0', 'AGPL-3.0-only'],
    ['LGPL-3.0', 'LGPL-3.0-only'],
    ['LGPL-2.1', 'LGPL-2.1-only'],
    ['MPL-2.0', 'MPL-2.0'],
    ['Apache-2.0', 'Apache-2.0'],
  ] as const) {
    test(`${name} is known by its title, whatever other licences it names`, () => {
      assert.equal(recogniseLicense(LICENSE_TEXTS[name]), expected);
      assert.equal(recogniseLicense(LICENSE_TEXTS[name].replace(/\n/g, '\r\n')), expected, 'with CRLF line ends');
    });
  }

  test('the licence text may follow a preamble that names licences', () => {
    const preamble = `# FM1 APP license

Company-owned APP sources are licensed under GNU GPL version 3 only, with the linking permission below.
The bundled strings library stays under the GNU Lesser General Public License, version 2.1.

## Additional permission under GNU GPL version 3 section 7

If you modify this Program, the licensors grant you additional permission to convey the resulting work.
`;
    const text = `${preamble}\n## GNU General Public License version 3\n\n~~~text\n${LICENSE_TEXTS['GPL-3.0']}~~~\n`;
    assert.equal(recogniseLicense(text), 'GPL-3.0-only');
    assert.equal(recogniseLicense(`${preamble}\n${LICENSE_TEXTS['GPL-3.0']}`), 'GPL-3.0-only', 'with no heading of its own');
  });

  test('a line of prose that starts with a licence name is not a title', () =>
    assert.equal(
      recogniseLicense(`Plugins may be combined with work under the\nGNU Affero General Public License, version 3, as published by the FSF.\n\n${LICENSE_TEXTS['GPL-3.0']}`),
      'GPL-3.0-only',
    ));

  test('a short notice counts, by the licence it names first', () => {
    const notice = (name: string, version: string) =>
      `This program is free software: you can redistribute it under the terms of the ${name} as published by\nthe Free Software Foundation, either version ${version} of the License.\n`;
    assert.equal(recogniseLicense(notice('GNU General Public License', '3')), 'GPL-3.0-only');
    assert.equal(recogniseLicense(notice('GNU Lesser General Public License', '2.1')), 'LGPL-2.1-only');
    assert.equal(recogniseLicense('Released under version 2 of the GNU General Public License.'), 'GPL-2.0-only');
    assert.equal(recogniseLicense('Licensed under the Apache License, Version 2.0 (the "License");'), 'Apache-2.0');
    assert.equal(recogniseLicense('Subject to the terms of the Mozilla Public License, v. 2.0.'), 'MPL-2.0');
  });

  test('a long text that only mentions a licence is not that licence', () => {
    const secondary = '"Secondary License" means either the GNU General Public License, Version 2.0, or any later versions of that license.\n';
    assert.equal(recogniseLicense(`Eclipse Public License - v 2.0\n\n${'Terms and conditions. '.repeat(200)}\n${secondary}`), undefined);
  });

  test('a permissive licence, with another licence named before or after it', () => {
    assert.equal(recogniseLicense(`${MIT}\nThe manual is under the GNU General Public License, version 3.\n`), 'MIT');
    assert.equal(recogniseLicense(`This firmware is under the GNU General Public License, version 3. It includes:\n\n${MIT}`), 'GPL-3.0-only');
  });

  test('a title with an unknown version is not guessed', () =>
    assert.equal(recogniseLicense('GNU GENERAL PUBLIC LICENSE\nVersion 1, February 1989\n'), undefined));

  test('unrecognised text', () => assert.equal(recogniseLicense('All rights reserved.'), undefined));
});

describe('detectProject', () => {
  test('an empty directory detects nothing useful and does not throw', () =>
    withTempDir(async (dir) => {
      const found = detectProject(dir);
      assert.equal(found.license, undefined);
      assert.equal(found.summary, undefined);
      assert.equal(found.source, undefined);
      assert.equal(found.version, undefined);
      assert.deepEqual(found.name, { value: basename(dir), from: 'directory name' });
    }));

  test('a missing directory does not throw', () => {
    assert.doesNotThrow(() => detectProject('/nonexistent/alts-test-dir'));
  });

  test('reads an MIT LICENSE file', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'LICENSE'), MIT);
      assert.deepEqual(detectProject(dir).license, { value: 'MIT', from: 'LICENSE' });
    }));

  test('reads a GPL-3.0 COPYING file', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'COPYING'), GPL3);
      assert.deepEqual(detectProject(dir).license, { value: 'GPL-3.0-only', from: 'COPYING' });
    }));

  test('LICENSE text wins over package.json license', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'LICENSE'), MIT);
      await writeFile(join(dir, 'package.json'), JSON.stringify({ license: 'Apache-2.0' }));
      assert.equal(detectProject(dir).license?.value, 'MIT');
    }));

  test('package.json name, description and license', () =>
    withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'package.json'),
        JSON.stringify({ name: 'my-firmware', description: 'Does a thing.', license: 'ISC' }),
      );
      const found = detectProject(dir);
      assert.deepEqual(found.name, { value: 'my-firmware', from: 'package.json' });
      assert.deepEqual(found.summary, { value: 'Does a thing.', from: 'package.json' });
      assert.deepEqual(found.license, { value: 'ISC', from: 'package.json' });
    }));

  test('package.json UNLICENSED is not a licence', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'package.json'), JSON.stringify({ license: 'UNLICENSED' }));
      assert.equal(detectProject(dir).license, undefined);
    }));

  test('a broken package.json is ignored', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'package.json'), '{ not json');
      assert.doesNotThrow(() => detectProject(dir));
    }));

  test('README heading and first paragraph', () =>
    withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'README.md'),
        '# My Project\n\n![badge](x.png)\n\nReplacement **firmware** for the\n[Example Synth](https://x.example).\n\nSecond paragraph.\n',
      );
      const found = detectProject(dir);
      assert.deepEqual(found.name, { value: 'My Project', from: 'README.md heading' });
      assert.deepEqual(found.summary, { value: 'Replacement firmware for the Example Synth.', from: 'README.md' });
    }));

  test('README paragraph inside a code fence is skipped', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'README.md'), '# P\n\n```\nnot this\n```\n\nThis one.\n');
      assert.equal(detectProject(dir).summary?.value, 'This one.');
    }));

  test('package.json name wins over the README heading', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'README.md'), '# Heading\n\nText.\n');
      await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'pkg-name' }));
      assert.equal(detectProject(dir).name?.value, 'pkg-name');
    }));

  test('summaryLimit truncates the summary', () =>
    withTempDir(async (dir) => {
      await writeFile(join(dir, 'package.json'), JSON.stringify({ description: 'word '.repeat(100) }));
      const summary = detectProject(dir, { summaryLimit: 50 }).summary!.value;
      assert.ok(summary.length <= 50, String(summary.length));
      assert.ok(summary.endsWith('…'));
    }));
});

describe('detect helpers', () => {
  test('fitSummary leaves short text alone and collapses whitespace', () =>
    assert.equal(fitSummary('a  b\n c', 20), 'a b c'));
  test('githubOwner', () => {
    assert.equal(githubOwner('https://github.com/janedoe/repo'), 'janedoe');
    assert.equal(githubOwner('https://gitlab.com/janedoe/repo'), undefined);
    assert.equal(githubOwner(undefined), undefined);
  });
});
