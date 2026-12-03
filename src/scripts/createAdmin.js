'use strict';
// Replacement for `manage.py createsuperuser`.
// Usage: node src/scripts/createAdmin.js <username> <password> [email]
const M = require('../models');
const { connect, disconnect } = require('../db');
const { makePassword } = require('../lib/password');

(async () => {
  const [username, password, email = ''] = process.argv.slice(2);
  if (!username || !password) {
    console.error('Usage: node src/scripts/createAdmin.js <username> <password> [email]');
    process.exit(1);
  }
  if (password.length < 10) { console.error('Password must be at least 10 characters.'); process.exit(1); }
  await connect();
  const hash = await makePassword(password);
  const existing = await M.AuthUser.findOne({ username });
  if (existing) {
    existing.set({ password: hash, is_staff: true, is_superuser: true, is_active: true });
    await existing.save();
    console.log(`Updated existing user "${username}" (password reset, superuser).`);
  } else {
    await M.AuthUser.create({ username, password: hash, email, is_staff: true, is_superuser: true, is_active: true });
    console.log(`Created superuser "${username}".`);
  }
  await disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
