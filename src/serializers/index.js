'use strict';
/**
 * Read-side serializers, matching the JSON shape of the Django REST serializers.
 * A per-request `ctx` memoises related rows so list endpoints don't issue N+1 queries.
 */
const M = require('../models');
const { absoluteUrl } = require('../lib/url');
const { displayName } = require('../lib/auth');
const { toSort } = require('../lib/query');

// ------------------------------------------------------------------ helpers
const makeCtx = (req) => ({ req, memo: new Map() });
const abs = (ctx, v) => absoluteUrl(ctx.req, v);
const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));
const dec = (v) => (v === null || v === undefined ? null : Number(v).toFixed(2));
const iso = (d) => (d instanceof Date ? d : d ?? null);

function roundHalfEven(x) {
  const f = Math.floor(x);
  const diff = x - f;
  if (Math.abs(diff - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

const remember = (ctx, key, fn) => {
  if (!ctx.memo.has(key)) ctx.memo.set(key, fn());
  return ctx.memo.get(key);
};

async function loadRows(ctx, Model, ids) {
  const wanted = [...new Set(ids.filter((i) => i !== null && i !== undefined))];
  const missing = wanted.filter((id) => !ctx.memo.has(`${Model.modelName}:${id}`));
  if (!missing.length) return;
  const rows = await Model.find({ _id: { $in: missing } });
  const found = new Map(rows.map((r) => [r.id, r]));
  for (const id of missing) ctx.memo.set(`${Model.modelName}:${id}`, found.get(id) || null);
}
const rowOf = (ctx, Model, id) => (id === null || id === undefined ? null : ctx.memo.get(`${Model.modelName}:${id}`) || null);

async function loadGrouped(ctx, Model, fkName, ids, { where = {}, order }) {
  const key = (id) => `${Model.modelName}.by.${fkName}:${id}`;
  const missing = [...new Set(ids)].filter((id) => !ctx.memo.has(key(id)));
  if (!missing.length) return;
  const rows = await Model.find({ [fkName]: { $in: missing }, ...where }).sort(toSort(order));
  const groups = new Map(missing.map((id) => [id, []]));
  for (const r of rows) groups.get(r[fkName]).push(r);
  for (const id of missing) ctx.memo.set(key(id), groups.get(id));
}
const groupOf = (ctx, Model, fkName, id) => ctx.memo.get(`${Model.modelName}.by.${fkName}:${id}`) || [];

const IMAGE_ORDER = [['position', 'ASC'], ['id', 'ASC']];
const serImage = (ctx, r) => ({
  id: r.id, image_url: abs(ctx, r.image_url), public_id: r.public_id, alt_text: r.alt_text, position: r.position,
});

// ------------------------------------------------------------------ site settings
function serSiteSettings(ctx, s) {
  return {
    id: s.id, created_at: iso(s.created_at), updated_at: iso(s.updated_at),
    company_name: s.company_name, tagline: s.tagline, description: s.description,
    logo: abs(ctx, s.logo), favicon: s.favicon,
    banner_image: abs(ctx, s.banner_image), about_image: abs(ctx, s.about_image),
    phone: s.phone, whatsapp: s.whatsapp, email: s.email, address: s.address,
    working_hours: s.working_hours, map_embed_url: s.map_embed_url,
    facebook: s.facebook, instagram: s.instagram, youtube: s.youtube, linkedin: s.linkedin,
    seo_title: s.seo_title, seo_description: s.seo_description,
    og_image: abs(ctx, s.og_image), footer_text: s.footer_text,
  };
}

// ------------------------------------------------------------------ categories / brands
function serCategory(ctx, c) {
  return remember(ctx, `ser.category:${c.id}`, async () => {
    let subcategories = [];
    if (c.kind === 'product' && !c.parent_id) {
      const kids = await M.Category.find({ parent_id: c.id, is_active: true }).sort({ sort_order: 1, name: 1 });
      subcategories = await Promise.all(kids.map((k) => serCategory(ctx, k)));
    }
    const product_count = c.kind === 'product'
      ? await M.Product.countDocuments({ category_id: c.id, status: 'published', is_deleted: false })
      : 0;
    return {
      id: c.id, kind: c.kind, parent: c.parent_id, name: c.name, slug: c.slug, description: c.description,
      icon: c.icon, image: abs(ctx, c.image), is_active: c.is_active, is_featured: c.is_featured,
      sort_order: c.sort_order, subcategories, product_count,
      created_at: iso(c.created_at), updated_at: iso(c.updated_at),
    };
  });
}

const serBrand = (b) => ({
  id: b.id, created_at: iso(b.created_at), updated_at: iso(b.updated_at),
  name: b.name, slug: b.slug, logo: b.logo, is_active: b.is_active,
});

// ------------------------------------------------------------------ products
async function prefetchProducts(ctx, rows) {
  await Promise.all([
    loadRows(ctx, M.Category, rows.flatMap((r) => [r.category_id, r.subcategory_id])),
    loadRows(ctx, M.Brand, rows.map((r) => r.brand_id)),
    loadGrouped(ctx, M.ProductImage, 'product_id', rows.map((r) => r.id), { order: IMAGE_ORDER }),
  ]);
}

async function relatedFor(ctx, p) {
  const visible = { status: 'published', is_deleted: false };
  const ids = p.related_products || [];
  const rows = ids.length
    ? await M.Product.find({ _id: { $in: ids }, ...visible }).sort({ created_at: -1, _id: -1 }).limit(4)
    : await M.Product.find({ category_id: p.category_id, ...visible, _id: { $ne: p.id } }).sort({ created_at: -1, _id: -1 }).limit(4);
  return serProducts(ctx, rows, { full: false });
}

async function serProduct(ctx, p, { full }) {
  const cat = rowOf(ctx, M.Category, p.category_id);
  const sub = rowOf(ctx, M.Category, p.subcategory_id);
  const brand = rowOf(ctx, M.Brand, p.brand_id);
  const quote = p.price_type === 'quote';
  const effective = num(p.discount_price) ? p.discount_price : p.price;
  const out = {
    id: p.id, name: p.name, slug: p.slug, model_number: p.model_number,
    short_description: p.short_description, description: p.description,
    category: cat ? await serCategory(ctx, cat) : null,
    subcategory: sub ? await serCategory(ctx, sub) : null,
    brand: brand ? serBrand(brand) : null,
    price_type: p.price_type, price: dec(p.price), discount_price: dec(p.discount_price),
    effective_price: quote ? null : dec(effective),
    discount_percent: num(p.price) > 0 && num(p.discount_price) > 0
      ? roundHalfEven((1 - num(p.discount_price) / num(p.price)) * 100) : 0,
    specifications: p.specifications, features: p.features, benefits: p.benefits,
    installation_info: p.installation_info, warranty: p.warranty, availability: p.availability,
    is_featured: p.is_featured, status: p.status,
    images: groupOf(ctx, M.ProductImage, 'product_id', p.id).map((r) => serImage(ctx, r)),
    seo_title: p.seo_title, seo_description: p.seo_description,
    views_count: p.views_count, is_deleted: p.is_deleted,
    created_at: iso(p.created_at), updated_at: iso(p.updated_at),
  };
  if (full) out.related_products = await relatedFor(ctx, p);
  return out;
}

async function serProducts(ctx, rows, { full }) {
  await prefetchProducts(ctx, rows);
  return Promise.all(rows.map((p) => serProduct(ctx, p, { full })));
}

// ------------------------------------------------------------------ cctv packages
const serCctvPackage = (c) => ({
  id: c.id, created_at: iso(c.created_at), updated_at: iso(c.updated_at),
  name: c.name, slug: c.slug, camera_count: c.camera_count, camera_types: c.camera_types,
  camera_models: c.camera_models, recorder: c.recorder, storage: c.storage, cable: c.cable,
  installation_details: c.installation_details, images: c.images, price_type: c.price_type,
  price: dec(c.price), discount_price: dec(c.discount_price), warranty: c.warranty,
  specifications: c.specifications, description: c.description, is_active: c.is_active, sort_order: c.sort_order,
});

// ------------------------------------------------------------------ services
const serFaq = (f) => ({
  id: f.id, created_at: iso(f.created_at), updated_at: iso(f.updated_at),
  question: f.question, answer: f.answer, category: f.category,
  service: f.service_id, product: f.product_id, sort_order: f.sort_order, is_active: f.is_active,
});

async function serServices(ctx, rows) {
  await Promise.all([
    loadRows(ctx, M.Category, rows.map((r) => r.category_id)),
    loadGrouped(ctx, M.ServiceImage, 'service_id', rows.map((r) => r.id), { order: IMAGE_ORDER }),
    loadGrouped(ctx, M.FAQ, 'service_id', rows.map((r) => r.id), { where: { is_active: true }, order: [['sort_order', 'ASC'], ['id', 'ASC']] }),
  ]);
  return Promise.all(rows.map(async (s) => {
    const cat = rowOf(ctx, M.Category, s.category_id);
    return {
      id: s.id, created_at: iso(s.created_at), updated_at: iso(s.updated_at),
      name: s.name, slug: s.slug, category: cat ? await serCategory(ctx, cat) : null,
      banner_image: abs(ctx, s.banner_image), short_description: s.short_description,
      description: s.description, benefits: s.benefits, specs: s.specs,
      installation_process: s.installation_process, locations: s.locations,
      is_featured: s.is_featured, status: s.status, seo_title: s.seo_title, seo_description: s.seo_description,
      images: groupOf(ctx, M.ServiceImage, 'service_id', s.id).map((r) => serImage(ctx, r)),
      faqs: groupOf(ctx, M.FAQ, 'service_id', s.id).map(serFaq),
    };
  }));
}

// ------------------------------------------------------------------ projects
async function serProjects(ctx, rows) {
  await Promise.all([
    loadRows(ctx, M.Category, rows.map((r) => r.category_id)),
    loadGrouped(ctx, M.ProjectImage, 'project_id', rows.map((r) => r.id), { order: IMAGE_ORDER }),
  ]);
  return Promise.all(rows.map(async (p) => {
    const cat = rowOf(ctx, M.Category, p.category_id);
    return {
      id: p.id, created_at: iso(p.created_at), updated_at: iso(p.updated_at),
      title: p.title, slug: p.slug, category: cat ? await serCategory(ctx, cat) : null,
      description: p.description, location: p.location, installation_date: p.installation_date,
      products_used: p.products_used, highlights: p.highlights, is_featured: p.is_featured,
      status: p.status, seo_title: p.seo_title, seo_description: p.seo_description,
      images: groupOf(ctx, M.ProjectImage, 'project_id', p.id).map((r) => serImage(ctx, r)),
    };
  }));
}

// ------------------------------------------------------------------ simple content
const serSolarScheme = (ctx, s) => ({
  id: s.id, created_at: iso(s.created_at), updated_at: iso(s.updated_at),
  name: s.name, slug: s.slug, short_description: s.short_description, description: s.description,
  eligibility: s.eligibility, subsidy_details: s.subsidy_details, documents: s.documents,
  application_process: s.application_process, important_notes: s.important_notes,
  announcement: s.announcement, image: abs(ctx, s.image), status: s.status,
  is_active: s.is_active, display_order: s.display_order,
});

const serTestimonial = (ctx, t) => ({
  id: t.id, created_at: iso(t.created_at), updated_at: iso(t.updated_at),
  name: t.name, role: t.role, location: t.location, quote: t.quote, rating: t.rating,
  image: abs(ctx, t.image), sort_order: t.sort_order, is_active: t.is_active,
});

const serOffer = (ctx, o) => ({
  id: o.id, created_at: iso(o.created_at), updated_at: iso(o.updated_at),
  title: o.title, description: o.description, image: abs(ctx, o.image), badge: o.badge,
  valid_until: o.valid_until, is_active: o.is_active, sort_order: o.sort_order,
});

// ------------------------------------------------------------------ enquiries
async function serEnquiries(ctx, rows) {
  const ids = rows.map((r) => r.id);
  await Promise.all([
    loadRows(ctx, M.Category, rows.map((r) => r.service_category_id)),
    loadRows(ctx, M.Product, rows.map((r) => r.product_id)),
    loadGrouped(ctx, M.EnquiryNote, 'enquiry_id', ids, { order: [['created_at', 'DESC'], ['id', 'DESC']] }),
  ]);
  const notes = ids.flatMap((id) => groupOf(ctx, M.EnquiryNote, 'enquiry_id', id));
  await loadRows(ctx, M.AuthUser, notes.map((n) => n.author_id));

  return rows.map((e) => {
    const cat = rowOf(ctx, M.Category, e.service_category_id);
    const prod = rowOf(ctx, M.Product, e.product_id);
    return {
      id: e.id, name: e.name, mobile: e.mobile, email: e.email, location: e.location,
      service_category: e.service_category_id,
      // DRF omits dotted-source read-only fields when the relation is empty.
      ...(cat ? { service_category_name: cat.name } : {}),
      product: e.product_id,
      ...(prod ? { product_name: prod.name } : {}),
      message: e.message, attachment_url: e.attachment_url, preferred_contact: e.preferred_contact,
      status: e.status, assigned_to: e.assigned_to_id, follow_up_date: e.follow_up_date,
      notes: groupOf(ctx, M.EnquiryNote, 'enquiry_id', e.id).map((n) => {
        const author = rowOf(ctx, M.AuthUser, n.author_id);
        return { id: n.id, note: n.note, author_name: author ? displayName(author) : 'System', created_at: iso(n.created_at) };
      }),
      created_at: iso(e.created_at), updated_at: iso(e.updated_at),
      ip_address: e.ip_address, user_agent: e.user_agent,
    };
  });
}

module.exports = {
  makeCtx, serSiteSettings, serCategory, serBrand, serProducts, serCctvPackage, serServices, serProjects,
  serSolarScheme, serTestimonial, serOffer, serFaq, serEnquiries,
};
