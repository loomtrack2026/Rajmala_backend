'use strict';
// Must run before anything requires ../src/config
process.env.DEBUG = 'true';
process.env.SECRET_KEY = 'test-secret-key';
process.env.CLOUDINARY_URL = '';
process.env.MEDIA_ROOT = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'rajmala-media-'));

const config = require('../src/config');
const M = require('../src/models');
const { connect, disconnect, mongoose } = require('../src/db');
const { createApp } = require('../src/app');
const { makePassword } = require('../src/lib/password');

let memoryServer = null;

/** Uses TEST_MONGODB_URI if set (it will be WIPED), else an in-memory MongoDB (downloads mongod on first run). */
async function connectDb() {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    const { MongoMemoryServer } = require('mongodb-memory-server'); // eslint-disable-line global-require
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('rajmala_test');
  }
  await connect(uri);
}

async function closeDb() {
  await disconnect();
  if (memoryServer) await memoryServer.stop();
}

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function reset() {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(M.registry).map((m) => m.syncIndexes()));
  const staff = await M.AuthUser.create({ username: 'admin', password: await makePassword('Admin@12345'), is_staff: true, is_superuser: true });
  const customer = await M.AuthUser.create({ username: 'customer', password: await makePassword('Customer@12345') });
  return { staff, customer };
}

async function roleUser(username, role) {
  return M.AuthUser.create({ username, password: await makePassword('Role@12345'), is_staff: true, roles: [role] });
}

/** Starts the app on an ephemeral port and returns a tiny cookie-aware client. */
async function start() {
  config.THROTTLE.enquiry = 10;
  const app = createApp();
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = {};
  const client = {
    base, jar, token: null,
    async req(method, path, { json, form, headers = {}, auth = true } = {}) {
      const h = { ...headers };
      if (auth && client.token) h.Authorization = `Bearer ${client.token}`;
      const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      if (cookie) h.Cookie = cookie;
      let body;
      if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
      if (form) body = form;
      const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
      for (const sc of res.headers.getSetCookie()) {
        const [pair, ...attrs] = sc.split('; ');
        const [k, v] = pair.split('=');
        const expired = attrs.some((a) => /^max-age=0$/i.test(a)) || attrs.some((a) => /^expires=Thu, 01 Jan 1970/i.test(a));
        if (expired || v === '') delete jar[k]; else jar[k] = v;
        (client.rawCookies ||= {})[k] = sc;
      }
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
      return { status: res.status, data, headers: res.headers };
    },
    get: (p, o) => client.req('GET', p, o),
    post: (p, json, o = {}) => client.req('POST', p, { json, ...o }),
    put: (p, json, o = {}) => client.req('PUT', p, { json, ...o }),
    patch: (p, json, o = {}) => client.req('PATCH', p, { json, ...o }),
    async login(username = 'admin', password = 'Admin@12345') {
      const r = await client.post('/api/auth/login/', { username, password });
      if (r.status === 200) client.token = r.data.access;
      return r;
    },
    close: () => new Promise((r) => server.close(r)),
  };
  return client;
}

module.exports = { M, config, PNG, connectDb, closeDb, reset, roleUser, start };
