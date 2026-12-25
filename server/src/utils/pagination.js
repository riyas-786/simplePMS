function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

function buildMeta({ page, limit }, total) {
  return { page, limit, total, pages: Math.ceil(total / limit) || 1 };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// For ILIKE searches: finds the text anywhere, and treats % and _ typed by the person as plain letters.
function likePattern(str) {
  return `%${String(str).replace(/[\\%_]/g, '\\$&')}%`;
}

module.exports = { parsePagination, buildMeta, escapeRegex, likePattern };
