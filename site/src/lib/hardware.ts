import raw from '../data/hardware.json?raw';
import type { SiteRecord } from '../../scripts/hardware.js';
import { fold } from './fold';

export type { Ref, SiteRecord } from '../../scripts/hardware.js';

/** Every live record, written by scripts/generate.ts. */
export const records = JSON.parse(raw) as SiteRecord[];

export const TYPES = [
  { type: 'dev', one: 'Device', many: 'Devices' },
  { type: 'mfr', one: 'Manufacturer', many: 'Manufacturers' },
  { type: 'fam', one: 'Family', many: 'Families' },
  { type: 'plt', one: 'Platform', many: 'Platforms' },
] as const;

export const typeName = (record: SiteRecord): string => TYPES.find(({ type }) => type === record.type)!.one;

/** Search text: as written, and with the separators removed, so `nts1` finds `NTS-1`. */
export function searchText(record: SiteRecord): string {
  const text = fold([record.name, record.slug, record.maker, record.id, ...record.aliases, ...record.soldAs.map((s) => `${s.brand} ${s.name}`)].filter(Boolean).join(' '));
  return `${text} ${text.replace(/[^a-z0-9 ]/g, '')}`;
}

const GITHUB = 'https://github.com/ifw-working-group/ifw-core';

export const editUrl = (record: SiteRecord): string => `${GITHUB}/edit/main/${record.file}`;

/** The hardware issue form, with the record's name filled in. */
export function reportUrl(record?: SiteRecord): string {
  const params = new URLSearchParams({ template: 'hardware-record.yml' });
  if (record) {
    params.set('title', `Hardware: ${record.name}`);
    params.set('request', 'Fix a record');
    params.set('name', `${record.name} (${record.slug})`);
  }
  return `${GITHUB}/issues/new?${params}`;
}

export const mailUrl = (record: SiteRecord): string => `mailto:hello@ifw-wg.org?subject=${encodeURIComponent(`Hardware: ${record.name} (${record.slug})`)}`;
