'use strict';
const config = require('../config');
const M = require('../models');
const tokens = require('../lib/tokens');
const { cleanText } = require('../lib/text');
const { checkPassword, makePassword, dummyCheck } = require('../lib/password');
const { staffRoles, requirePermission, isAdminUser } = require('../lib/permissions');
const { displayName } = require('../lib/auth');

const REFRESH_COOKIE = 'rt';
const REFRESH_COOKIE_PATH = '/api/auth/';
const REFRESH_MARKER_COOKIE = 'rps';
const MAX_AGE_MS = config.REFRESH_TOKEN_LIFETIME * 1000;

const sameSite = () => config.REFRESH_COOKIE_SAMESITE.toLowerCase(); // lax | strict | none
// Browsers require Secure when SameSite=None, even during local testing.
const secure = () => !config.DEBUG || sameSite() === 'none';

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE, token, {
    maxAge: MAX_AGE_MS, httpOnly: true, secure: secure(), sameSite: sameSite(), path: REFRESH_COOKIE_PATH,
  });
  // Readable marker lets the frontend skip the refresh call for visitors who have never signed in,
  // while the token itself remains httpOnly.
  res.cookie(REFRESH_MARKER_COOKIE, '1', {
    maxAge: MAX_AGE_MS, httpOnly: false, secure: secure(), sameSite: sameSite(), path: '/',
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH, httpOnly: true, secure: secure(), sameSite: sameSite() });
  res.clearCookie(REFRESH_MARKER_COOKIE, { path: '/', httpOnly: false, secure: secure(), sameSite: sameSite() });
}

const sessionExpired = (res) => {
  clearRefreshCookie(res);
  return res.status(401).json({ detail: 'Session expired. Please sign in again.' });
};

function mountAuth(router, { limiters }) {
  router.post('/auth/login/', limiters.login, async (req, res) => {
    const body = req.body ?? {};
    const username = cleanText(body.username ?? '', 150);
    const password = body.password ?? '';
    const user = await M.AuthUser.findOne({ where: { username } });
    const valid = user ? await checkPassword(password, user.password) : await dummyCheck(password);
    if (!user || !valid || !user.is_active || !user.is_staff) {
      return res.status(401).json({ detail: 'Invalid admin credentials.' });
    }
    const refresh = await tokens.createRefreshToken(user.id);
    res.json({
      access: tokens.createAccessToken(user.id),
      user: { id: user.id, username: user.username, name: displayName(user), roles: [...(await staffRoles(user))].sort() },
    });
    return setRefreshCookie(res, refresh);
  });

  router.post('/auth/refresh/', async (req, res) => {
    if (req.get('X-Refresh-Request') !== '1') return res.status(400).json({ detail: 'Invalid refresh request.' });
    const value = req.cookies && req.cookies[REFRESH_COOKIE];
    if (!value) return sessionExpired(res);
    let payload;
    try {
      payload = tokens.verify(value, 'refresh');
      if (await tokens.isBlacklisted(payload.jti)) throw new Error('blacklisted');
    } catch (e) {
      return sessionExpired(res);
    }
    setRefreshCookie(res, value);
    return res.json({ access: tokens.createAccessToken(payload.user_id) });
  });

  router.post('/auth/logout/', async (req, res) => {
    const value = req.cookies && req.cookies[REFRESH_COOKIE];
    if (value) {
      try {
        const payload = tokens.verify(value, 'refresh');
        await tokens.blacklist(value, payload);
      } catch (e) { /* already invalid - nothing to blacklist */ }
    }
    clearRefreshCookie(res);
    res.json({ detail: 'Signed out.' });
  });

  router.get('/auth/me/', requirePermission(isAdminUser), async (req, res) => {
    const u = req.user;
    res.json({
      id: u.id, username: u.username, name: displayName(u), email: u.email,
      is_staff: u.is_staff, roles: [...(await staffRoles(u))].sort(),
    });
  });

  router.post('/auth/password/', requirePermission(isAdminUser), async (req, res) => {
    const body = req.body ?? {};
    const current = body.current_password ?? '';
    const next = body.new_password ?? '';
    if (!(await checkPassword(current, req.user.password))) {
      return res.status(400).json({ current_password: 'Incorrect password.' });
    }
    if (typeof next !== 'string' || next.length < 10) {
      return res.status(400).json({ new_password: 'Use at least 10 characters.' });
    }
    req.user.password = await makePassword(next);
    await req.user.save();
    return res.json({ detail: 'Password updated.' });
  });
}

module.exports = { mountAuth };
