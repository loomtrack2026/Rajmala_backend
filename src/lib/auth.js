'use strict';
const { ApiError } = require('./errors');
const tokens = require('./tokens');
const M = require('../models');

const fullName = (u) => `${u.first_name || ''} ${u.last_name || ''}`.trim();
const displayName = (u) => fullName(u) || u.username;

/**
 * Port of rest_framework_simplejwt JWTAuthentication: no header -> anonymous; a malformed or invalid
 * Bearer token -> 401 (even on public endpoints, like DRF).
 */
async function authenticate(req, res, next) {
  req.user = null;
  const header = req.headers.authorization;
  if (!header) return next();
  const parts = header.split(/\s+/).filter(Boolean);
  if (!parts.length || parts[0] !== 'Bearer') return next();
  const challenge = { 'WWW-Authenticate': 'Bearer realm="api"' };
  if (parts.length !== 2) {
    throw new ApiError(401, 'Authorization header must contain two space-delimited values', challenge);
  }
  let payload;
  try {
    payload = tokens.verify(parts[1], 'access');
  } catch (e) {
    throw new ApiError(401, 'Given token not valid for any token type', challenge);
  }
  const user = await M.AuthUser.findById(payload.user_id);
  if (!user) throw new ApiError(401, 'User not found', challenge);
  if (!user.is_active) throw new ApiError(401, 'User is inactive', challenge);
  req.user = user;
  return next();
}

module.exports = { authenticate, fullName, displayName };
