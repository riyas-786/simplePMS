const { z } = require('zod');
const { UNIT_STATUSES: STATUSES, RENT_PERIODS } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

const fields = {
  unitNumber: z.string().min(1).max(30),
  floor: z.number().int(),
  bedrooms: z.number().min(0),
  bathrooms: z.number().min(0),
  areaSqft: z.number().min(0),
  rentAmount: z.number().min(0),
  rentPeriod: z.enum(RENT_PERIODS),
  depositAmount: z.number().min(0),
  status: z.enum(STATUSES),
  amenities: z.array(z.string()),
  notes: z.string().max(2000),
};

const create = z.object({
  property: objectId,
  unitNumber: fields.unitNumber,
  rentAmount: fields.rentAmount,
  rentPeriod: fields.rentPeriod.optional(),
  floor: fields.floor.optional(),
  bedrooms: fields.bedrooms.optional(),
  bathrooms: fields.bathrooms.optional(),
  areaSqft: fields.areaSqft.optional(),
  depositAmount: fields.depositAmount.optional(),
  status: fields.status.optional(),
  amenities: fields.amenities.optional(),
  notes: fields.notes.optional(),
});

// A unit cannot be moved to another property, so `property` is not updatable.
const update = z.object(fields).partial();

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  property: objectId.optional(),
  status: z.enum(STATUSES).optional(),
  bedrooms: z.coerce.number().optional(),
  minRent: z.coerce.number().optional(),
  maxRent: z.coerce.number().optional(),
  search: z.string().optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { create, update, list, idParam };
