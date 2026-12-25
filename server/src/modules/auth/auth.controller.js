const asyncHandler = require('../../utils/asyncHandler');
const env = require('../../config/env');
const service = require('./auth.service');

const COOKIE_NAME = 'refreshToken';

const cookieOptions = {
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: 'lax',
  path: '/api/auth',
  maxAge: env.refreshTtlDays * 24 * 60 * 60 * 1000,
};

const respond = (res, { user, accessToken, refreshToken }) => {
  res.cookie(COOKIE_NAME, refreshToken, cookieOptions);
  res.json({ user, accessToken });
};

exports.login = asyncHandler(async (req, res) => {
  respond(res, await service.login(req.body.email, req.body.password));
});

exports.refresh = asyncHandler(async (req, res) => {
  respond(res, await service.refresh(req.cookies[COOKIE_NAME]));
});

exports.logout = asyncHandler(async (req, res) => {
  await service.logout(req.cookies[COOKIE_NAME]);
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.status(204).end();
});

exports.me = (req, res) => res.json({ user: req.user });

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  respond(res, await service.changePassword(req.user.id, currentPassword, newPassword));
});
