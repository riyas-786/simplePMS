import {
  COMMON_CURRENCIES,
  currencyOptions,
  formFrom,
  hasAtMostTwoDecimals,
  hasChanges,
  isCurrencyCode,
  lateFeeSummary,
  reminderSummary,
  lateFeeTooHigh,
  normalizeCurrency,
  patchFrom,
} from './settings-form';
import type { AppSettings } from '../../core/models';

const saved: AppSettings = {
  companyName: 'Palm Court Properties',
  currency: 'AED',
  billing: { invoiceLeadDays: 15, lateFee: { enabled: false, mode: 'flat', value: 0, graceDays: 5 } },
  reminders: { enabled: false, daysBefore: 3, overdueEnabled: true, overdueEveryDays: 7, paymentNote: '', countryCode: '' },
};
const money = (n: number) => `AED ${n}`;

describe('settings form', () => {
  it('starts from what is saved', () => {
    expect(formFrom(saved)).toEqual({
      companyName: 'Palm Court Properties',
      currency: 'AED',
      invoiceLeadDays: 15,
      lateFeeEnabled: false,
      lateFeeMode: 'flat',
      lateFeeValue: 0,
      lateFeeGraceDays: 5,
      remindersEnabled: false,
      remindersDaysBefore: 3,
      remindersOverdue: true,
      remindersEveryDays: 7,
      paymentNote: '',
      whatsappCountryCode: '',
    });
  });

  it('sends nothing when nothing changed', () => {
    expect(patchFrom(saved, formFrom(saved))).toEqual({});
    expect(hasChanges(patchFrom(saved, formFrom(saved)))).toBe(false);
  });

  it('sends only what changed, trimmed and with the currency in capitals', () => {
    const now = { ...formFrom(saved), companyName: '  simplePMS Realty ', currency: ' usd ', invoiceLeadDays: 30 };
    expect(patchFrom(saved, now)).toEqual({
      companyName: 'simplePMS Realty',
      currency: 'USD',
      billing: { invoiceLeadDays: 30 },
    });
  });

  it('turns late fees on with their details', () => {
    const now = { ...formFrom(saved), lateFeeEnabled: true, lateFeeMode: 'percent' as const, lateFeeValue: 5.005, lateFeeGraceDays: 7 };
    expect(patchFrom(saved, now)).toEqual({
      billing: { lateFee: { enabled: true, mode: 'percent', value: 5.01, graceDays: 7 } },
    });
  });

  it('ignores late-fee details while late fees are off', () => {
    const now = { ...formFrom(saved), lateFeeValue: 999, lateFeeMode: 'percent' as const, lateFeeGraceDays: 40 };
    expect(patchFrom(saved, now)).toEqual({});
  });

  it('can switch late fees off again without touching the rest', () => {
    const on: AppSettings = { ...saved, billing: { ...saved.billing, lateFee: { enabled: true, mode: 'flat', value: 50, graceDays: 5 } } };
    expect(patchFrom(on, { ...formFrom(on), lateFeeEnabled: false })).toEqual({ billing: { lateFee: { enabled: false } } });
  });

  it('keeps a blank number from being sent', () => {
    expect(patchFrom(saved, { ...formFrom(saved), invoiceLeadDays: null })).toEqual({});
  });
});

describe('settings rules', () => {
  it('knows when a percentage late fee is too high', () => {
    expect(lateFeeTooHigh('percent', 100)).toBe(false);
    expect(lateFeeTooHigh('percent', 100.5)).toBe(true);
    expect(lateFeeTooHigh('flat', 500)).toBe(false);
    expect(lateFeeTooHigh('percent', null)).toBe(false);
  });

  it('accepts cents but not fractions of a cent', () => {
    expect(hasAtMostTwoDecimals(12.5)).toBe(true);
    expect(hasAtMostTwoDecimals(12.345)).toBe(false);
  });

  it('checks currency codes', () => {
    expect(normalizeCurrency(' aed ')).toBe('AED');
    expect(isCurrencyCode('aed')).toBe(true);
    expect(isCurrencyCode('AE')).toBe(false);
    expect(isCurrencyCode('AED1')).toBe(false);
    expect(isCurrencyCode('12A')).toBe(false);
  });

  it('describes the late-fee rule in words', () => {
    const base = formFrom(saved);
    expect(lateFeeSummary(base, money)).toBe('No late fees are charged.');
    expect(lateFeeSummary({ ...base, lateFeeEnabled: true }, money)).toBe('Late fees are on, but the amount is 0, so none are charged.');
    expect(lateFeeSummary({ ...base, lateFeeEnabled: true, lateFeeValue: 50, lateFeeGraceDays: 5 }, money)).toBe(
      'A rent invoice that is still unpaid 5 days after it is due gets a one-time late fee of AED 50.',
    );
    expect(lateFeeSummary({ ...base, lateFeeEnabled: true, lateFeeMode: 'percent', lateFeeValue: 10, lateFeeGraceDays: 1 }, money)).toBe(
      'A rent invoice that is still unpaid 1 day after it is due gets a one-time late fee of 10% of the rent.',
    );
    expect(lateFeeSummary({ ...base, lateFeeEnabled: true, lateFeeValue: 50, lateFeeGraceDays: 0 }, money)).toContain('the day after it is due');
  });
});

describe('currency list', () => {
  it('lists the common ones with names, A to Z', () => {
    const list = currencyOptions('AED', {});
    const codes = list.map((c) => c.code);
    for (const c of COMMON_CURRENCIES) expect(codes).toContain(c);
    expect([...codes].sort((a, b) => a.localeCompare(b))).toEqual(codes);
    expect(list.find((c) => c.code === 'AED')?.label.startsWith('AED')).toBe(true);
  });

  it('never loses a saved currency the browser does not list', () => {
    expect(currencyOptions('XYZ', { supportedValuesOf: () => ['USD'] }).map((c) => c.code)).toContain('XYZ');
  });

  it('copes with a browser that throws', () => {
    const list = currencyOptions('AED', {
      supportedValuesOf: () => {
        throw new Error('no');
      },
    });
    expect(list.length > 5).toBe(true);
  });
});

describe('reminder settings', () => {
  it('sends the WhatsApp country code on its own, even with reminders off', () => {
    expect(patchFrom(saved, { ...formFrom(saved), whatsappCountryCode: ' 971 ' })).toEqual({ reminders: { countryCode: '971' } });
  });

  const on = { ...formFrom(saved), remindersEnabled: true };

  it('switching reminders on sends just that', () => {
    expect(patchFrom(saved, on)).toEqual({ reminders: { enabled: true } });
  });

  it('sends the details that changed, with the note trimmed', () => {
    const now = { ...on, remindersDaysBefore: 5, remindersEveryDays: 3, paymentNote: '  Pay at the office. ' };
    expect(patchFrom(saved, now)).toEqual({ reminders: { enabled: true, daysBefore: 5, overdueEveryDays: 3, paymentNote: 'Pay at the office.' } });
  });

  it('ignores hidden details while reminders are off, or while overdue emails are off', () => {
    expect(patchFrom(saved, { ...formFrom(saved), remindersDaysBefore: 9, paymentNote: 'x' })).toEqual({});
    const overdueOff = { ...on, remindersOverdue: false, remindersEveryDays: 2 };
    expect(patchFrom(saved, overdueOff)).toEqual({ reminders: { enabled: true, overdueEnabled: false } });
  });

  it('describes the rule in a sentence', () => {
    expect(reminderSummary(formFrom(saved))).toBe('No reminder emails are sent.');
    expect(reminderSummary({ ...on, remindersDaysBefore: 3, remindersEveryDays: 7 })).toBe(
      '3 days before rent is due, the tenant gets one email. If it is still unpaid after the due date, another one follows every 7 days (at most 8). Tenants without an email address get nothing.',
    );
    expect(reminderSummary({ ...on, remindersDaysBefore: 1, remindersEveryDays: 1 })).toContain('1 day before rent is due');
    expect(reminderSummary({ ...on, remindersDaysBefore: 0, remindersOverdue: false })).toBe(
      'On the day rent is due, the tenant gets one email. Nothing is sent once it is late.',
    );
    expect(reminderSummary({ ...on, remindersEveryDays: 1 })).toContain('every day');
  });
});
