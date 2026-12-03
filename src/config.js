'use strict';
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });

const TRUE = new Set(['1', 'true', 't', 'yes', 'y', 'on', 'ok']);
const bool = (name, dflt) => {
  const v = process.env[name];
  if (v === undefined || v === '') return dflt;
  return TRUE.has(String(v).trim().toLowerCase());
};
const int = (name, dflt) => {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) ? n : dflt;
};
const list = (name, dflt) =>
  (process.env[name] ?? dflt).split(',').map((s) => s.trim()).filter(Boolean);

const DEFAULT_SECRET = 'dev-only-insecure-key-change-me';
const DEBUG = bool('DEBUG', false);
const CLOUDINARY_URL = process.env.CLOUDINARY_URL || '';

const config = {
  ROOT,
  DEBUG,
  PORT: int('PORT', 8000),
  SECRET_KEY: process.env.SECRET_KEY || DEFAULT_SECRET,
  USING_DEFAULT_SECRET: !process.env.SECRET_KEY || process.env.SECRET_KEY === DEFAULT_SECRET,
  // Keep Vercel hosts and the production frontend allowed even when deployment env vars
  // provide additional values (or still contain an older list).
  ALLOWED_HOSTS: [...new Set([...list('ALLOWED_HOSTS', 'localhost,127.0.0.1'), '.vercel.app'])],
  CORS_ALLOWED_ORIGINS: [...new Set([
    ...list('CORS_ALLOWED_ORIGINS', 'http://localhost:5173'),
    'https://rajmala-infotech.vercel.app',
  ])],
  TRUST_PROXY: process.env.TRUST_PROXY ?? '1',

  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/rajmala',
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME || 'rajmala',
  MONGODB_DNS_SERVERS: list('MONGODB_DNS_SERVERS', ''),

  MEDIA_ROOT: process.env.MEDIA_ROOT || path.join(ROOT, 'media'),
  MEDIA_URL: '/media/',
  CLOUDINARY_URL,
  CLOUDINARY_ENABLED: Boolean(CLOUDINARY_URL),
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5173',

  FORCE_HTTPS: !DEBUG && bool('FORCE_HTTPS', true),
  SECURE_HSTS_SECONDS: int('SECURE_HSTS_SECONDS', DEBUG ? 0 : 31536000),
  SECURE_HSTS_INCLUDE_SUBDOMAINS: bool('SECURE_HSTS_INCLUDE_SUBDOMAINS', !DEBUG),
  SECURE_HSTS_PRELOAD: bool('SECURE_HSTS_PRELOAD', false),
  REFRESH_COOKIE_SAMESITE: process.env.REFRESH_COOKIE_SAMESITE || 'Lax',

  ACCESS_TOKEN_LIFETIME: 20 * 60, // seconds
  REFRESH_TOKEN_LIFETIME: 7 * 24 * 60 * 60, // seconds

  PAGE_SIZE: 12,
  MAX_PAGE_SIZE: 200,
  // Mutable on purpose so tests can lower the limits.
  THROTTLE: { windowMs: 60 * 60 * 1000, anon: 2000, user: 5000, enquiry: 10, login: 20 },
  // Asia/Kolkata has no DST; used for the enquiry from_date / to_date filters.
  TZ_OFFSET: '+05:30',
};

module.exports = config;
