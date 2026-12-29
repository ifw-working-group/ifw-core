/** Licence values (spec §2.2): an SPDX expression, `proprietary` or `unspecified`. */
import parseSpdx from 'spdx-expression-parse';

/** What is wrong with a licence value, or undefined when it is `proprietary`, `unspecified` or an SPDX expression the parser accepts. */
export function spdxProblem(value: string): string | undefined {
  if (value === 'proprietary' || value === 'unspecified') return undefined;
  try {
    parseSpdx(value);
    return undefined;
  } catch {
    return 'is not a valid SPDX expression (for example `MIT`, `GPL-3.0-only` or `MIT OR Apache-2.0`), `proprietary` or `unspecified`';
  }
}
