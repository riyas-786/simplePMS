import type { ImportKind, ImportReport } from '../../core/models';

export interface KindOption {
  kind: ImportKind;
  label: string;
  step: number;
  blurb: string;
}

// The order matters: units need properties, and leases need units and tenants.
export const KIND_OPTIONS: readonly KindOption[] = [
  { kind: 'properties', label: 'Properties', step: 1, blurb: 'Your buildings.' },
  { kind: 'units', label: 'Units', step: 2, blurb: 'Flats, shops or rooms. The properties must be in simplePMS first.' },
  { kind: 'tenants', label: 'Tenants', step: 3, blurb: 'The people who rent from you.' },
  { kind: 'leases', label: 'Leases', step: 4, blurb: 'Who rents which unit. Units and tenants must be in simplePMS first.' },
];

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export const kindLabel = (kind: ImportKind): string => KIND_OPTIONS.find((k) => k.kind === kind)?.label ?? kind;
export const templateFileName = (kind: ImportKind): string => `simplePMS-${kind}-template.csv`;

// null = fine; otherwise a sentence. Excel files must be saved as CSV first.
export function checkFile(file: { name: string; size: number }): string | null {
  if (/\.xlsx?$/i.test(file.name)) return 'This is an Excel file. In Excel choose File, Save As, "CSV (Comma delimited)", then pick that file.';
  if (!/\.(csv|txt)$/i.test(file.name)) return 'Please choose a .csv file (in Excel: File, Save As, "CSV (Comma delimited)").';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_FILE_BYTES) return 'The file is too big (2 MB limit). Split it into smaller files.';
  return null;
}

// Cuts Excel's byte-order mark (an invisible character some programs add) so the first column name still matches.
export const cleanText = (text: string): string => text.replace(/^﻿/, '');

export const canImport = (report: ImportReport | null): boolean => !!report && report.errors.length === 0 && report.willCreate > 0;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function reportHeadline(report: ImportReport): string {
  if (report.errors.length > 0) {
    return `${plural(report.errors.length, 'problem')} found. Nothing has been saved. Fix the file and check again.`;
  }
  if (report.willCreate === 0) return report.skipped.length > 0 ? 'Everything in this file is already in simplePMS. Nothing to add.' : 'Nothing to import.';
  const base = `${report.willCreate} of ${plural(report.total, 'row')} will be added`;
  return report.skipped.length > 0 ? `${base}; ${report.skipped.length} already exist and will be skipped.` : `${base}.`;
}

// Problems grouped by row, so each row is listed once with all its messages.
export function groupByRow(items: readonly { row: number; message: string }[]): { row: number; messages: string[] }[] {
  const map = new Map<number, string[]>();
  for (const i of items) map.set(i.row, [...(map.get(i.row) ?? []), i.message]);
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([row, messages]) => ({ row, messages }));
}

export const levelIcon = (level: 'error' | 'warning' | 'info'): string => (level === 'error' ? 'error' : level === 'warning' ? 'warning' : 'info');
