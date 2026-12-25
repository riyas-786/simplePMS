const { z } = require('zod');
const { ID_TYPES } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

const fields = {
  name: z.string().min(1).max(150),
  email: z.string().email(),
  phone: z.string().min(3).max(30),
  idType: z.enum(ID_TYPES),
  idNumber: z.string().max(50),
  nationality: z.string().max(60),
  dateOfBirth: z.coerce.date(),
  emergencyContact: z.object({
    name: z.string().optional(),
    phone: z.string().optional(),
    relation: z.string().optional(),
  }),
  notes: z.string().max(2000),
  user: objectId,
};

const create = z.object({
  name: fields.name,
  phone: fields.phone,
  email: fields.email.optional(),
  idType: fields.idType.optional(),
  idNumber: fields.idNumber.optional(),
  nationality: fields.nationality.optional(),
  dateOfBirth: fields.dateOfBirth.optional(),
  emergencyContact: fields.emergencyContact.optional(),
  notes: fields.notes.optional(),
  user: fields.user.optional(),
});

// null clears an optional detail (the email, ID type, birth date or portal login).
const update = z
  .object({
    ...fields,
    email: fields.email.nullable(),
    idType: fields.idType.nullable(),
    dateOfBirth: fields.dateOfBirth.nullable(),
    user: fields.user.nullable(),
    isActive: z.boolean(),
  })
  .partial();

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  search: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { create, update, list, idParam };
