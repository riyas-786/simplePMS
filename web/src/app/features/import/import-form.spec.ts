import { KIND_OPTIONS, canImport, checkFile, cleanText, groupByRow, kindLabel, reportHeadline, templateFileName } from './import-form';
import type { ImportReport } from '../../core/models';

const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  kind: 'units',
  total: 10,
  willCreate: 8,
  skipped: [],
  errors: [],
  ignoredColumns: [],
  notes: [],
  preview: [],
  ...over,
});

describe('import files', () => {
  it('accepts CSV files and explains how to get one from Excel', () => {
    expect(checkFile({ name: 'units.csv', size: 500 })).toBe(null);
    expect(checkFile({ name: 'UNITS.CSV', size: 500 })).toBe(null);
    expect(checkFile({ name: 'units.xlsx', size: 500 })).toContain('Save As');
    expect(checkFile({ name: 'units.xls', size: 500 })).toContain('Excel file');
    expect(checkFile({ name: 'photo.png', size: 500 })).toContain('.csv');
    expect(checkFile({ name: 'a.csv', size: 0 })).toBe('The file is empty.');
    expect(checkFile({ name: 'a.csv', size: 3 * 1024 * 1024 })).toContain('too big');
  });

  it('drops the invisible mark Excel sometimes adds', () => {
    expect(cleanText('﻿Name,Phone')).toBe('Name,Phone');
    expect(cleanText('Name')).toBe('Name');
  });

  it('lists the kinds in the order they must be imported', () => {
    expect(KIND_OPTIONS.map((k) => k.kind)).toEqual(['properties', 'units', 'tenants', 'leases']);
    expect(kindLabel('leases')).toBe('Leases');
    expect(templateFileName('units')).toBe('simplePMS-units-template.csv');
  });
});

describe('the check result', () => {
  it('lets the import go ahead only when clean and there is something to add', () => {
    expect(canImport(null)).toBe(false);
    expect(canImport(report())).toBe(true);
    expect(canImport(report({ errors: [{ row: 2, message: 'x' }] }))).toBe(false);
    expect(canImport(report({ willCreate: 0 }))).toBe(false);
  });

  it('says what happened in one sentence', () => {
    expect(reportHeadline(report())).toBe('8 of 10 rows will be added.');
    expect(reportHeadline(report({ willCreate: 1, total: 1 }))).toBe('1 of 1 row will be added.');
    expect(reportHeadline(report({ skipped: [{ row: 3, message: 'dup' }, { row: 4, message: 'dup' }] }))).toBe('8 of 10 rows will be added; 2 already exist and will be skipped.');
    expect(reportHeadline(report({ willCreate: 0, skipped: [{ row: 2, message: 'dup' }] }))).toContain('already in simplePMS');
    expect(reportHeadline(report({ errors: [{ row: 2, message: 'a' }, { row: 2, message: 'b' }, { row: 5, message: 'c' }] }))).toBe('3 problems found. Nothing has been saved. Fix the file and check again.');
    expect(reportHeadline(report({ errors: [{ row: 2, message: 'a' }] }))).toContain('1 problem found');
  });

  it('groups messages by row, in row order', () => {
    expect(groupByRow([{ row: 5, message: 'c' }, { row: 2, message: 'a' }, { row: 2, message: 'b' }])).toEqual([
      { row: 2, messages: ['a', 'b'] },
      { row: 5, messages: ['c'] },
    ]);
  });
});
