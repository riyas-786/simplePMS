import type { BackupInfo } from '../../core/models';

export const kindLabel = (kind: BackupInfo['kind']): string => (kind === 'auto' ? 'Nightly' : 'Made by hand');

// "1,240 records and 12 files"
export function contents(b: Pick<BackupInfo, 'records' | 'uploadFiles'>): string {
  const records = `${b.records.toLocaleString('en')} ${b.records === 1 ? 'record' : 'records'}`;
  const files = `${b.uploadFiles.toLocaleString('en')} ${b.uploadFiles === 1 ? 'file' : 'files'}`;
  return `${records} and ${files}`;
}

// True when there is no recent backup, so the screen can nudge the admin.
export function isStale(list: readonly Pick<BackupInfo, 'createdAt'>[], now: Date, maxDays = 3): boolean {
  if (list.length === 0) return true;
  const newest = Math.max(...list.map((b) => new Date(b.createdAt).getTime()));
  return now.getTime() - newest > maxDays * 24 * 60 * 60 * 1000;
}
