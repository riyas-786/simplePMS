// Amounts are stored as Numbers with 2 decimals. Always round after arithmetic.
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

module.exports = { round2 };
