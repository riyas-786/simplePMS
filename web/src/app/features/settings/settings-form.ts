import type { AppSettings, SettingsPatch } from '../../core/models';

export interface SettingsFormValue {
  companyName: string;
  currency: string;
  invoiceLeadDays: number | null;
  lateFeeEnabled: boolean;
  lateFeeMode: 'flat' | 'percent';
  lateFeeValue: number | null;
  lateFeeGraceDays: number | null;
  remindersEnabled: boolean;
  remindersDaysBefore: number | null;
  remindersOverdue: boolean;
  remindersEveryDays: number | null;
  paymentNote: string;
  whatsappCountryCode: string;
}

export const LEAD_DAYS_MAX = 90;
export const GRACE_DAYS_MAX = 60;
export const REMIND_DAYS_MAX = 30;
export const NOTE_MAX = 500;
export const COUNTRY_CODE_RE = /^\d{0,4}$/;

export function formFrom(s: AppSettings): SettingsFormValue {
  return {
    companyName: s.companyName,
    currency: s.currency,
    invoiceLeadDays: s.billing.invoiceLeadDays,
    lateFeeEnabled: s.billing.lateFee.enabled,
    lateFeeMode: s.billing.lateFee.mode,
    lateFeeValue: s.billing.lateFee.value,
    lateFeeGraceDays: s.billing.lateFee.graceDays,
    remindersEnabled: s.reminders.enabled,
    remindersDaysBefore: s.reminders.daysBefore,
    remindersOverdue: s.reminders.overdueEnabled,
    remindersEveryDays: s.reminders.overdueEveryDays,
    paymentNote: s.reminders.paymentNote,
    whatsappCountryCode: s.reminders.countryCode ?? '',
  };
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const hasAtMostTwoDecimals = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
export const isWholeNumber = (n: number): boolean => Number.isInteger(n);

// A currency code is three letters, in any case (the server stores it in capitals).
export const normalizeCurrency = (code: string): string => code.trim().toUpperCase();
export const isCurrencyCode = (code: string): boolean => /^[A-Z]{3}$/.test(normalizeCurrency(code));

// A percentage late fee cannot be more than 100 (the server refuses it too).
export const lateFeeTooHigh = (mode: 'flat' | 'percent', value: number | null): boolean =>
  mode === 'percent' && value !== null && value > 100;

// Only what changed is sent. The late-fee details are sent only while late fees are switched on,
// so a hidden half-typed value can never block or change anything.
export function patchFrom(before: AppSettings, now: SettingsFormValue): SettingsPatch {
  const was = formFrom(before);
  const patch: SettingsPatch = {};
  const billing: NonNullable<SettingsPatch['billing']> = {};
  const lateFee: NonNullable<NonNullable<SettingsPatch['billing']>['lateFee']> = {};

  if (now.companyName.trim() !== was.companyName) patch.companyName = now.companyName.trim();
  if (normalizeCurrency(now.currency) !== was.currency) patch.currency = normalizeCurrency(now.currency);
  if (now.invoiceLeadDays !== null && now.invoiceLeadDays !== was.invoiceLeadDays) {
    billing.invoiceLeadDays = now.invoiceLeadDays;
  }

  if (now.lateFeeEnabled !== was.lateFeeEnabled) lateFee.enabled = now.lateFeeEnabled;
  if (now.lateFeeEnabled) {
    if (now.lateFeeMode !== was.lateFeeMode) lateFee.mode = now.lateFeeMode;
    if (now.lateFeeValue !== null && round2(now.lateFeeValue) !== was.lateFeeValue) lateFee.value = round2(now.lateFeeValue);
    if (now.lateFeeGraceDays !== null && now.lateFeeGraceDays !== was.lateFeeGraceDays) {
      lateFee.graceDays = now.lateFeeGraceDays;
    }
  }
  if (Object.keys(lateFee).length) billing.lateFee = lateFee;
  if (Object.keys(billing).length) patch.billing = billing;

  // Same idea for reminders: the details count only while reminders are on.
  const reminders: NonNullable<SettingsPatch['reminders']> = {};
  if (now.remindersEnabled !== was.remindersEnabled) reminders.enabled = now.remindersEnabled;
  if (now.remindersEnabled) {
    if (now.remindersDaysBefore !== null && now.remindersDaysBefore !== was.remindersDaysBefore) reminders.daysBefore = now.remindersDaysBefore;
    if (now.remindersOverdue !== was.remindersOverdue) reminders.overdueEnabled = now.remindersOverdue;
    if (now.remindersOverdue && now.remindersEveryDays !== null && now.remindersEveryDays !== was.remindersEveryDays) {
      reminders.overdueEveryDays = now.remindersEveryDays;
    }
    if (now.paymentNote.trim() !== was.paymentNote) reminders.paymentNote = now.paymentNote.trim();
  }
  // WhatsApp links work whether or not automatic emails are on, so this one is always sent when changed.
  if (now.whatsappCountryCode.trim() !== was.whatsappCountryCode) reminders.countryCode = now.whatsappCountryCode.trim();
  if (Object.keys(reminders).length) patch.reminders = reminders;
  return patch;
}

export const hasChanges = (patch: SettingsPatch): boolean => Object.keys(patch).length > 0;

// The late-fee rule in a sentence, so it can be checked at a glance.
export function lateFeeSummary(v: SettingsFormValue, money: (n: number) => string): string {
  if (!v.lateFeeEnabled) return 'No late fees are charged.';
  const value = v.lateFeeValue ?? 0;
  if (!(value > 0)) return 'Late fees are on, but the amount is 0, so none are charged.';
  const days = v.lateFeeGraceDays ?? 0;
  const what = v.lateFeeMode === 'percent' ? `${value}% of the rent` : money(value);
  const when = days === 0 ? 'the day after it is due' : `${days} ${days === 1 ? 'day' : 'days'} after it is due`;
  return `A rent invoice that is still unpaid ${when} gets a one-time late fee of ${what}.`;
}

// The reminder rule in a sentence.
export function reminderSummary(v: SettingsFormValue): string {
  if (!v.remindersEnabled) return 'No reminder emails are sent.';
  const before = v.remindersDaysBefore ?? 0;
  const first =
    before === 0
      ? 'On the day rent is due, the tenant gets one email'
      : `${before} ${before === 1 ? 'day' : 'days'} before rent is due, the tenant gets one email`;
  if (!v.remindersOverdue) return `${first}. Nothing is sent once it is late.`;
  const every = v.remindersEveryDays ?? 7;
  return `${first}. If it is still unpaid after the due date, another one follows ${every === 1 ? 'every day' : `every ${every} days`} (at most 8). Tenants without an email address get nothing.`;
}

// ---- currencies ----
export const COMMON_CURRENCIES = ['AED', 'USD', 'EUR', 'GBP', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'EGP', 'INR', 'PKR', 'CAD', 'AUD'];

// Every currency the browser knows, with its name, A to Z. Falls back to the common ones on an old browser.
export function currencyOptions(current: string, intl: { supportedValuesOf?: (key: string) => string[] } = Intl as never): { code: string; label: string }[] {
  let codes: string[];
  try {
    codes = intl.supportedValuesOf ? intl.supportedValuesOf('currency') : COMMON_CURRENCIES;
  } catch {
    codes = COMMON_CURRENCIES;
  }
  const set = new Set([...codes, ...COMMON_CURRENCIES]);
  if (isCurrencyCode(current)) set.add(normalizeCurrency(current)); // never lose the one already saved
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(undefined, { type: 'currency' });
  } catch {
    names = null;
  }
  return [...set]
    .sort((a, b) => a.localeCompare(b))
    .map((code) => {
      let name: string | undefined;
      try {
        name = names?.of(code);
      } catch {
        name = undefined;
      }
      return { code, label: name && name !== code ? `${code} · ${name}` : code };
    });
}
