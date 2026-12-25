// A rent can be quoted per day, per month or per year. Billing is separate (see PaymentFrequency).
export type RentPeriod = 'daily' | 'monthly' | 'yearly';

export const RENT_PERIODS: ReadonlyArray<{ value: RentPeriod; label: string }> = [
  { value: 'daily', label: 'Per day' },
  { value: 'monthly', label: 'Per month' },
  { value: 'yearly', label: 'Per year' },
];

// Records saved before rents could be per day or per year have no period: they are monthly rents.
export const rentPeriodOf = (x: { rentPeriod?: RentPeriod } | null | undefined): RentPeriod => x?.rentPeriod ?? 'monthly';

// "per day", "per month", "per year"
export const perText = (period: RentPeriod | string | undefined): string => {
  switch (period) {
    case 'daily':
      return 'per day';
    case 'yearly':
      return 'per year';
    default:
      return 'per month';
  }
};
