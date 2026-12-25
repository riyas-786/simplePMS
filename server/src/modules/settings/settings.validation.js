const { z } = require('zod');

const update = z
  .object({
    companyName: z.string().min(1).max(150),
    currency: z.string().length(3),
    reminders: z
      .object({
        enabled: z.boolean(),
        daysBefore: z.number().int().min(0).max(30),
        overdueEnabled: z.boolean(),
        overdueEveryDays: z.number().int().min(1).max(30),
        paymentNote: z.string().max(500),
        countryCode: z.string().regex(/^\d{0,4}$/, 'Digits only, for example 971'),
      })
      .partial(),
    billing: z
      .object({
        invoiceLeadDays: z.number().int().min(0).max(90),
        lateFee: z
          .object({
            enabled: z.boolean(),
            mode: z.enum(['flat', 'percent']),
            value: z.number().min(0),
            graceDays: z.number().int().min(0).max(60),
          })
          .partial(),
      })
      .partial(),
  })
  .partial();

module.exports = { update };
