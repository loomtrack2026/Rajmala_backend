'use strict';
/** JWTs: HS256 with claims token_type / exp / iat / jti / user_id (same shape simplejwt issued). */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');
const M = require('../models');

function sign(type, userId, lifetimeSeconds) {
  const jti = crypto.randomBytes(16).toString('hex');
  return jwt.sign({ token_type: type, jti, user_id: userId }, config.SECRET_KEY, {
    algorithm: 'HS256',
    expiresIn: lifetimeSeconds,
  });
}

/** Returns the payload or throws an Error('invalid'). */
function verify(token, type) {
  let payload;
  try {
    payload = jwt.verify(token, config.SECRET_KEY, { algorithms: ['HS256'] });
  } catch (e) {
    throw new Error('invalid');
  }
  if (payload.token_type !== type || payload.user_id === undefined) throw new Error('invalid');
  return payload;
}

const createRefreshToken = async (userId) => sign('refresh', userId, config.REFRESH_TOKEN_LIFETIME);
const createAccessToken = (userId) => sign('access', userId, config.ACCESS_TOKEN_LIFETIME);

const isBlacklisted = async (jti) => Boolean(await M.BlacklistedToken.exists({ _id: jti }));

async function blacklist(token, payload) {
  await M.BlacklistedToken.updateOne(
    { _id: payload.jti },
    { $setOnInsert: { expires_at: new Date(payload.exp * 1000), blacklisted_at: new Date() } },
    { upsert: true },
  );
}

module.exports = { verify, createAccessToken, createRefreshToken, isBlacklisted, blacklist };
