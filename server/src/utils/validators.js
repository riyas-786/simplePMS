const { z } = require('zod');

// Every record id is a UUID.
const uuid = z.string().uuid('Invalid id');

module.exports = { uuid };
