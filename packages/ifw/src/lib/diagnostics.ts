/** The shape of a finding, and helpers for placing one in the file. */
import type { InfoDocument } from './document.js';

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  severity: Severity;
  /** Dotted path of the field, empty for the document itself. */
  path: string;
  message: string;
  line?: number;
  col?: number;
  /** `core`, `syntax`, or the `x-<site>` block whose schema or plugin raised it. */
  source: string;
  /** True when `ifw fix` can make the change. */
  fixable?: true;
}

export { isMap, type FieldMap } from './resolve.js';

/** `/authors/0/name` -> `authors[0].name` */
export function dottedPath(pointer: string): string {
  if (pointer === '') return '';
  return pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((path, segment) => {
      if (/^\d+$/.test(segment)) return `${path}[${segment}]`;
      // Keys such as `versions` ranges (`>=1.5`) or file paths are quoted.
      const key = /^[A-Za-z0-9_$-]+$/.test(segment) ? segment : `"${segment}"`;
      return path ? `${path}.${key}` : key;
    }, '');
}

/** A diagnostic located at a JSON pointer (or at `key` inside the mapping there). */
export function at(
  doc: InfoDocument,
  severity: Severity,
  pointer: string,
  message: string,
  source: string,
  extra: { key?: string; fixable?: boolean } = {},
): Diagnostic {
  const position = doc.locate(pointer, extra.key);
  const full = extra.key !== undefined ? `${pointer}/${extra.key}` : pointer;
  return {
    severity,
    path: dottedPath(full),
    message,
    line: position?.line,
    col: position?.col,
    source,
    ...(extra.fixable ? { fixable: true as const } : {}),
  };
}
