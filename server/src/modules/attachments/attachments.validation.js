const { z } = require('zod');
const { ATTACHMENT_OWNER_TYPES: OWNER_TYPES } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

const owner = z.object({ ownerType: z.enum(OWNER_TYPES), owner: objectId });
const upload = owner.extend({ name: z.string().max(255).optional() });
const idParam = z.object({ id: objectId });

module.exports = { owner, upload, idParam };
