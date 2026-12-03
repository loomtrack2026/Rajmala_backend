'use strict';
const { test, before, after, beforeEach, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { M, config, PNG, connectDb, closeDb, reset, roleUser, start } = require('./helpers');
const { ROLE_CATALOGUE, ROLE_CONTENT, ROLE_ENQUIRY, ALL_ROLES } = require('../src/lib/permissions');

let c; let staff;
before(async () => { await connectDb(); c = await start(); });
after(async () => { await c.close(); await closeDb(); });
beforeEach(async () => {
  ({ staff } = await reset());
  c.token = null;
  for (const k of Object.keys(c.jar)) delete c.jar[k];
  config.THROTTLE.enquiry = 10;
});

const payload = (o = {}) => ({
  name: 'Rohit Sharma', mobile: '9876543210', email: 'rohit@example.com', location: 'Jaipur',
  message: 'Please share a rooftop solar quote.', preferred_contact: 'call', ...o,
});

describe('public API', () => {
  test('health, public reads and sitemap', async () => {
    const cat = await M.Category.create({ name: 'Solar', slug: 'solar', kind: 'product' });
    const product = await M.Product.create({ category_id: cat.id, name: 'Solar Panel', slug: 'solar-panel', status: 'published' });
    await M.Product.create({ category_id: cat.id, name: 'Hidden Panel', slug: 'hidden-panel', status: 'draft' });
    await M.Service.create({ name: 'Installation', slug: 'installation', status: 'published' });
    await M.Project.create({ title: 'Rooftop Project', slug: 'rooftop-project', status: 'published' });
    await M.SolarScheme.create({ name: 'Rooftop Scheme', slug: 'rooftop-scheme', status: 'published' });
    await M.FAQ.create({ question: 'Is it safe?', answer: 'Yes.' });
    await M.Testimonial.create({ name: 'Customer', quote: 'Great service.' });
    await M.Offer.create({ title: 'Free consultation' });

    for (const p of ['settings', 'categories', 'brands', 'products', 'cctv-packages', 'services', 'projects', 'solar-schemes', 'faqs', 'testimonials', 'offers']) {
      const r = await c.get(`/api/${p}/`);
      assert.equal(r.status, 200, p);
    }
    const health = await c.get('/health');
    assert.deepEqual(health.data, { status: 'ok' });

    const sm = await c.get('/api/sitemap.xml');
    assert.equal(sm.status, 200);
    assert.match(sm.headers.get('content-type'), /application\/xml/);
    assert.match(sm.data, /<urlset/);
    assert.ok(sm.data.includes(`/products/${product.slug}`));
    assert.ok(!sm.data.includes('/products/hidden-panel'));
  });

  test('catalogue hides unpublished/deleted items, paginates, and blocks writes', async () => {
    const cat = await M.Category.create({ name: 'Solar', slug: 'solar', kind: 'product' });
    await M.Product.create({ category_id: cat.id, name: 'Visible Panel', slug: 'visible-panel', status: 'published' });
    await M.Product.create({ category_id: cat.id, name: 'Draft Panel', slug: 'draft-panel', status: 'draft' });
    await M.Product.create({ category_id: cat.id, name: 'Deleted Panel', slug: 'deleted-panel', status: 'published', is_deleted: true });

    const list = await c.get('/api/products/');
    assert.deepEqual(list.data.results.map((p) => p.slug), ['visible-panel']);
    assert.equal(list.data.count, 1);
    assert.equal(list.data.next, null);
    assert.equal(typeof list.data.results[0].id, 'number');

    const body = { name: 'Unauthorised product', category_id: cat.id };
    assert.equal((await c.post('/api/products/', body)).status, 401);
    await c.login('customer', 'Customer@12345').then((r) => assert.equal(r.status, 401));

    await c.login();
    const saved = await c.put('/api/settings/', { company_name: 'Rajmala Infotech Pvt Ltd' });
    assert.equal(saved.status, 200);
    assert.equal((await M.SiteSettings.load()).company_name, 'Rajmala Infotech Pvt Ltd');
  });

  test('staff can create a product with images; validation errors use DRF shape', async () => {
    await c.login();
    const cat = await M.Category.create({ name: 'Solar', slug: 'solar', kind: 'product' });
    const bad = await c.post('/api/products/', { name: '', slug: 'bad slug', category_id: 999 });
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.data.name, ['This field may not be blank.']);
    assert.deepEqual(bad.data.category_id, ['Invalid pk "999" - object does not exist.']);

    const ok = await c.post('/api/products/', {
      name: 'Panel', slug: 'panel', category_id: cat.id, status: 'published', price_type: 'fixed',
      price: '1000.00', discount_price: '900.00', uploaded_images: [{ image_url: 'https://x/y.jpg' }],
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.discount_percent, 10);
    assert.equal(ok.data.effective_price, '900.00');
    assert.equal(ok.data.images.length, 1);
    assert.equal(ok.data.category.slug, 'solar');

    const dup = await c.post('/api/products/', { name: 'Panel 2', slug: 'panel', category_id: cat.id });
    assert.deepEqual(dup.data.slug, ['product with this slug already exists.']);

    const detail = await c.get('/api/products/panel/', { auth: false });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.views_count, 1);
    assert.equal((await c.req('DELETE', '/api/products/panel/')).status, 204);
    assert.equal((await c.get('/api/products/panel/', { auth: false })).status, 404);
  });
});

describe('mongo specifics', () => {
  test('ids are sequential integers and related products / cascades work', async () => {
    await c.login();
    const cat = await M.Category.create({ name: 'Solar', slug: 'solar', kind: 'product' });
    const a = await c.post('/api/products/', { name: 'A', slug: 'a', category_id: cat.id, status: 'published' });
    const b = await c.post('/api/products/', { name: 'B', slug: 'b', category_id: cat.id, status: 'published', related_product_ids: [a.data.id] });
    assert.equal(a.data.id, 1);
    assert.equal(b.data.id, 2);
    assert.equal(b.data.related_products[0].slug, 'a');
    assert.equal((await c.post('/api/products/', { name: 'C', slug: 'c', category_id: cat.id, related_product_ids: [999] })).status, 400);

    const svc = await c.post('/api/services/', { name: 'S', slug: 's', status: 'published', uploaded_images: [{ url: 'https://x/1.jpg' }] });
    assert.equal(svc.status, 201);
    await c.post('/api/faqs/', { question: 'Q?', answer: 'A.', service: svc.data.id });
    assert.equal((await c.req('DELETE', '/api/services/s/?scope=all')).status, 204);
    assert.equal(await M.ServiceImage.countDocuments(), 0);
    assert.equal(await M.FAQ.countDocuments(), 0);
  });

  test('search is a literal, case-insensitive match (regex characters are escaped)', async () => {
    const cat = await M.Category.create({ name: 'Solar', slug: 'solar', kind: 'product' });
    await M.Product.create({ category_id: cat.id, name: 'Solar (5kW)+', slug: 'p1', status: 'published' });
    await M.Product.create({ category_id: cat.id, name: 'Other', slug: 'p2', status: 'published' });
    const r = await c.get('/api/products/?search=' + encodeURIComponent('(5kw)+'));
    assert.deepEqual(r.data.results.map((p) => p.slug), ['p1']);
    assert.equal((await c.get('/api/products/?q=' + encodeURIComponent('.*'))).data.count, 0);
  });
});

describe('auth', () => {
  test('login sets httpOnly refresh cookie and readable marker', async () => {
    const r = await c.login();
    assert.equal(r.status, 200);
    assert.ok(r.data.access);
    assert.equal(r.data.user.username, 'admin');
    assert.deepEqual(new Set(r.data.user.roles), new Set(ALL_ROLES));
    assert.match(c.rawCookies.rt, /HttpOnly/i);
    assert.equal(c.jar.rps, '1');
    assert.doesNotMatch(c.rawCookies.rps, /HttpOnly/i);
  });

  test('bad and non-staff logins are rejected', async () => {
    assert.equal((await c.login('admin', 'wrong-password')).status, 401);
    assert.equal((await c.login('customer', 'Customer@12345')).status, 401);
  });

  test('refresh requires header and cookie', async () => {
    await c.login();
    assert.equal((await c.post('/api/auth/refresh/', {})).status, 400);
    const ok = await c.post('/api/auth/refresh/', {}, { headers: { 'X-Refresh-Request': '1' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.data.access);
    const rt = c.jar.rt;
    delete c.jar.rt;
    assert.equal((await c.post('/api/auth/refresh/', {}, { headers: { 'X-Refresh-Request': '1' } })).status, 401);
    c.jar.rt = rt;
  });

  test('logout clears cookies and blacklists the refresh token', async () => {
    await c.login();
    const rt = c.jar.rt;
    assert.equal((await c.post('/api/auth/logout/', {})).status, 200);
    assert.equal(c.jar.rt, undefined);
    assert.equal(c.jar.rps, undefined);
    c.jar.rt = rt;
    const replay = await c.post('/api/auth/refresh/', {}, { headers: { 'X-Refresh-Request': '1' } });
    assert.equal(replay.status, 401);
  });

  test('invalid bearer token is a 401 even on public endpoints', async () => {
    c.token = 'not-a-jwt';
    assert.equal((await c.get('/api/products/')).status, 401);
  });
});

describe('enquiries', () => {
  test('public creation validates and sanitises', async () => {
    const r = await c.post('/api/enquiries/', payload({ name: 'Rohit\x07 Sharma' }));
    assert.equal(r.status, 201);
    const row = await M.Enquiry.findById(r.data.id);
    assert.equal(row.name, 'Rohit Sharma');
    assert.equal(row.mobile, '9876543210');
    assert.equal(row.ip_address, '127.0.0.1');
    assert.equal((await c.post('/api/enquiries/', payload({ mobile: '12345' }))).status, 400);
    assert.equal((await c.post('/api/enquiries/', { name: 'Rohit', mobile: '9876543210' })).status, 400);
  });

  test('honeypot rejects spam', async () => {
    const r = await c.post('/api/enquiries/', payload({ website: 'https://spam.example' }));
    assert.equal(r.status, 400);
    assert.equal(await M.Enquiry.countDocuments(), 0);
  });

  test('staff can list and update status with an internal note', async () => {
    let e = await M.Enquiry.create({ name: 'Rohit Sharma', mobile: '9876543210', message: 'Need a quote' });
    assert.equal((await c.get('/api/enquiries/')).status, 401);
    assert.equal((await c.get(`/api/enquiries/${e.id}/`)).status, 401);
    await c.login();
    assert.equal((await c.get('/api/enquiries/')).status, 200);
    const up = await c.patch(`/api/enquiries/${e.id}/`, { status: 'contacted', follow_up_date: '', note_text: 'Called customer.' });
    assert.equal(up.status, 200);
    e = await M.Enquiry.findById(e.id);
    assert.equal(e.status, 'contacted');
    assert.equal(e.follow_up_date, null);
    const notes = await M.EnquiryNote.find({ enquiry_id: e.id });
    assert.equal(notes.length, 1);
    assert.equal(up.data.notes[0].author_name, 'admin');
  });

  test('creation is rate limited', async () => {
    config.THROTTLE.enquiry = 2;
    for (let i = 0; i < 2; i += 1) assert.equal((await c.post('/api/enquiries/', payload())).status, 201);
    assert.equal((await c.post('/api/enquiries/', payload())).status, 429);
  });
});

describe('uploads', () => {
  const form = (name, buf, type, extra = {}) => {
    const f = new FormData();
    f.append('file', new Blob([buf], { type }), name);
    for (const [k, v] of Object.entries(extra)) f.append(k, v);
    return f;
  };

  test('admin and enquiry uploads use local storage', async () => {
    await c.login();
    const r = await c.req('POST', '/api/admin/upload/', { form: form('catalogue.png', PNG, 'image/png', { folder: 'products' }) });
    assert.equal(r.status, 201);
    assert.equal(r.data.provider, 'local-dev');
    assert.ok(r.data.image_url.startsWith('/media/images/products/'));
    assert.ok(fs.existsSync(path.join(config.MEDIA_ROOT, r.data.image_url.replace('/media/', ''))));

    const served = await fetch(c.base + r.data.image_url);
    assert.equal(served.status, 200);

    const rejected = await c.req('POST', '/api/admin/upload/', { form: form('bad.txt', Buffer.from('not an image!!'), 'text/plain') });
    assert.equal(rejected.status, 400);
    const spoofed = await c.req('POST', '/api/admin/upload/', { form: form('bad.png', Buffer.from('<script>alert(1)</script>'), 'image/png') });
    assert.equal(spoofed.status, 400);
    const badFolder = await c.req('POST', '/api/admin/upload/', { form: form('a.png', PNG, 'image/png', { folder: '../x' }) });
    assert.equal(badFolder.status, 400);

    c.token = null;
    const pub = await c.req('POST', '/api/enquiries/upload/', { form: form('roof.png', PNG, 'image/png') });
    assert.equal(pub.status, 201);
    assert.ok(pub.data.image_url.startsWith('/media/enquiries/'));
    assert.equal((await c.req('POST', '/api/admin/upload/', { form: form('a.png', PNG, 'image/png') })).status, 401);
  });
});

describe('role permissions', () => {
  let product; let enquiry;
  beforeEach(async () => {
    const cat = await M.Category.create({ name: 'Solar', slug: 'solar', kind: 'product' });
    product = await M.Product.create({ category_id: cat.id, name: 'Solar Panel', slug: 'solar-panel', status: 'published' });
    enquiry = await M.Enquiry.create({ name: 'Rohit Sharma', mobile: '9876543210', message: 'Need a quote' });
  });
  const patchProduct = () => c.patch(`/api/products/${product.slug}/`, { name: 'Updated' });
  const patchEnquiry = () => c.patch(`/api/enquiries/${enquiry.id}/`, { status: 'contacted', note_text: 'Followed up.' });
  const putSettings = () => c.put('/api/settings/', { company_name: 'Updated' });
  const as = async (username, role) => { await roleUser(username, role); const r = await c.login(username, 'Role@12345'); assert.equal(r.status, 200); };

  test('catalogue manager', async () => {
    await as('catalogue', ROLE_CATALOGUE);
    assert.equal((await patchProduct()).status, 200);
    assert.equal((await putSettings()).status, 403);
    assert.equal((await patchEnquiry()).status, 403);
  });
  test('content manager', async () => {
    await as('content', ROLE_CONTENT);
    assert.equal((await putSettings()).status, 200);
    assert.equal((await patchProduct()).status, 403);
    assert.equal((await patchEnquiry()).status, 403);
  });
  test('enquiry manager', async () => {
    await as('enquiries', ROLE_ENQUIRY);
    assert.equal((await patchEnquiry()).status, 200);
    assert.equal((await putSettings()).status, 403);
    assert.equal((await patchProduct()).status, 403);
  });
  test('group without staff flag cannot write', async () => {
    await M.AuthUser.create({ username: 'external', password: 'x', roles: [ROLE_CATALOGUE] });
    // Not staff -> cannot even log in to the admin API.
    assert.equal((await c.login('external', 'x')).status, 401);
    assert.equal((await patchProduct()).status, 401);
  });
});
