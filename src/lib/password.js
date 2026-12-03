'use strict';
/**
 * Django-compatible password hashing (pbkdf2_sha256$iterations$salt$base64hash), so users created
 * by the old Django backend can still sign in, and users created here can be read by Django.
 */
const crypto = require('crypto');
const { promisify } = require('util');

const pbkdf2 = promisify(crypto.pbkdf2);
const ITERATIONS = 870000; // Django 5.1 default
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function randomSalt(len = 22) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

async function makePassword(raw) {
  const salt = randomSalt();
  const hash = (await pbkdf2(String(raw), salt, ITERATIONS, 32, 'sha256')).toString('base64');
  return `pbkdf2_sha256$${ITERATIONS}$${salt}$${hash}`;
}

async function checkPassword(raw, encoded) {
  if (typeof raw !== 'string' || !encoded || encoded.startsWith('!')) return false;
  const [algo, iterations, salt, hash] = encoded.split('$');
  if (algo !== 'pbkdf2_sha256' || !iterations || !salt || !hash) return false;
  const derived = (await pbkdf2(raw, salt, parseInt(iterations, 10), 32, 'sha256')).toString('base64');
  const a = Buffer.from(derived);
  const b = Buffer.from(hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Burn comparable CPU time when the username doesn't exist (mirrors Django's ModelBackend). */
async function dummyCheck(raw) {
  await pbkdf2(String(raw ?? ''), 'dummy-salt-for-timing', ITERATIONS, 32, 'sha256');
  return false;
}

module.exports = { makePassword, checkPassword, dummyCheck, ITERATIONS };
