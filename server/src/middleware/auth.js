const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { verifyAccessToken } = require('../utils/tokens');
const { findById } = require('../modules/users/users.store');
const { uuid } = require('../utils/validators');

const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw ApiError.unauthorized('Missing access token');

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw ApiError.unauthorized('Invalid or expired access token');
  }

  if (!uuid.safeParse(payload.sub).success) throw ApiError.unauthorized('Invalid or expired access token');
  const user = await findById(payload.sub);
  if (!user || !user.isActive) throw ApiError.unauthorized('Account not available');

  req.user = user;
  next();
});

// Usage: authorize('admin', 'manager')
const authorize = (...roles) => (req, res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!roles.includes(req.user.role)) return next(ApiError.forbidden('Insufficient permissions'));
  next();
};

module.exports = { authenticate, authorize };
