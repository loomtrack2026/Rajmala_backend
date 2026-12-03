'use strict';
const M = require('../models');
const S = require('../serializers');
const specs = require('../specs');
const P = require('../lib/permissions');
const { anyContains, parseBoolFilter, parseNumberFilter, parseChoiceFilter, searchWhere } = require('../lib/query');
const { ValidationError } = require('../lib/errors');
const { cleanText } = require('../lib/text');
const config = require('../config');
const { mount } = require('./crud');

// ------------------------------------------------------------------ shared helpers
/** Staff may pass ?scope=all to see unpublished / inactive records (DRF `scope` convention). */
const staffAll = (req) => Boolean(req.user && req.user.is_staff && req.query.scope === 'all');
const publishedOnly = (req) => (staffAll(req) ? {} : { status: 'published' });
const activeOnly = (req) => (staffAll(req) ? {} : { is_active: true });
const permissionFor = (check) => (req) => check(req);

/** Resolve a related row's slug to its id; unknown slug -> id 0 so the filter matches nothing. */
async function idForSlug(Model, slug, extraWhere = {}) {
  const row = await Model.findOne({ slug: String(slug), ...extraWhere }).select('_id').lean();
  return row ? row._id : 0;
}

/** IST calendar date (YYYY-MM-DD) for "today" comparisons. */
const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

async function saveImages(Model, fkName, owner, items, fallbackAlt) {
  for (let i = 0; i < (items || []).length; i += 1) {
    const item = items[i];
    const url = item.image_url || item.url;
    if (!url) continue; // eslint-disable-line no-continue
    // eslint-disable-next-line no-await-in-loop
    await Model.create({
      [fkName]: owner.id,
      image_url: String(url),
      public_id: String(item.public_id || '').slice(0, 255),
      alt_text: String(item.alt_text || '').slice(0, 200) || fallbackAlt,
      position: Number.isInteger(item.position) ? item.position : i,
    });
  }
}

// ------------------------------------------------------------------ mounting
function mountResources(router, { limiters }) {
  // ---- categories
  mount(router, {
    path: 'categories', Model: M.Category, lookup: 'slug', spec: specs.category,
    permission: permissionFor(P.canManageCatalogue),
    defaultOrder: [['sort_order', 'ASC'], ['name', 'ASC']],
    baseWhere: (req) => ({
      kind: String(req.query.kind || 'product'),
      ...(req.query.featured === 'true' ? { is_featured: true } : {}),
      ...activeOnly(req),
    }),
    serializeMany: (ctx, rows) => Promise.all(rows.map((r) => S.serCategory(ctx, r))),
    destroy: (row) => { row.is_active = false; return row.save(); },
  });

  // ---- brands
  mount(router, {
    path: 'brands', Model: M.Brand, lookup: 'id', spec: specs.brand,
    permission: permissionFor(P.canManageCatalogue),
    defaultOrder: [['name', 'ASC']],
    baseWhere: activeOnly,
    serializeMany: async (ctx, rows) => rows.map(S.serBrand),
    async destroy(row) {
      await M.Product.updateMany({ brand_id: row.id }, { $set: { brand_id: null } }, { timestamps: false });
      await row.deleteOne();
    },
  });

  // ---- products (custom GET /products/brands/ must be registered before /products/:lookup/)
  router.get('/products/brands/', async (req, res) => {
    const counts = await M.Product.aggregate([
      { $match: { status: 'published', is_deleted: false, brand_id: { $ne: null } } },
      { $group: { _id: '$brand_id', count: { $sum: 1 } } },
    ]);
    const byBrand = new Map(counts.map((r) => [r._id, r.count]));
    const brands = byBrand.size
      ? await M.Brand.find({ _id: { $in: [...byBrand.keys()] }, is_active: true }).sort({ name: 1 })
      : [];
    res.json(brands.map((b) => ({ id: b.id, name: b.name, slug: b.slug, count: byBrand.get(b.id) })));
  });

  mount(router, {
    path: 'products', Model: M.Product, lookup: 'slug', spec: specs.product,
    permission: permissionFor(P.canManageCatalogue),
    orderingFields: ['created_at', 'price', 'name', 'views_count'],
    defaultOrder: [['created_at', 'DESC']],
    baseWhere: (req) => ({
      ...publishedOnly(req),
      is_deleted: false,
      ...(req.query.featured === 'true' ? { is_featured: true } : {}),
    }),
    async filters(req) {
      const q = req.query;
      const out = [];
      if (q.category) out.push({ category_id: await idForSlug(M.Category, q.category) });
      if (q.subcategory) out.push({ subcategory_id: await idForSlug(M.Category, q.subcategory) });
      if (q.brand) out.push({ brand_id: await idForSlug(M.Brand, q.brand) });
      const min = parseNumberFilter('min_price', q.min_price);
      const max = parseNumberFilter('max_price', q.max_price);
      if (min !== null || max !== null) {
        out.push({ price: { ...(min !== null ? { $gte: min } : {}), ...(max !== null ? { $lte: max } : {}) } });
      }
      const priceType = parseChoiceFilter('price_type', q.price_type, specs.PRICE_TYPES);
      if (priceType) out.push({ price_type: priceType });
      if (q.availability) out.push(anyContains(['availability'], q.availability));
      const featured = parseBoolFilter(q.featured);
      if (featured !== null) out.push({ is_featured: featured });

      // Free-text `q`: ANY term may match name / model / descriptions / brand name / category name.
      if (typeof q.q === 'string' && q.q.trim()) {
        const terms = q.q.split(/\s+/).filter(Boolean);
        const clauses = [];
        for (const term of terms) {
          // eslint-disable-next-line no-await-in-loop
          const [brands, cats] = await Promise.all([
            M.Brand.find(anyContains(['name'], term)).select('_id').lean(),
            M.Category.find(anyContains(['name'], term)).select('_id').lean(),
          ]);
          clauses.push(anyContains(['name', 'model_number', 'short_description', 'description'], term));
          if (brands.length) clauses.push({ brand_id: { $in: brands.map((b) => b._id) } });
          if (cats.length) clauses.push({ category_id: { $in: cats.map((c) => c._id) } });
        }
        out.push({ $or: clauses });
      }
      // DRF SearchFilter (?search=) over name / model_number
      out.push(...searchWhere(req, ['name', 'model_number']));
      return out;
    },
    serializeMany: (ctx, rows, { action }) => S.serProducts(ctx, rows, { full: action === 'detail' }),
    async onRetrieve(row) {
      await M.Product.updateOne({ _id: row.id }, { $inc: { views_count: 1 } }, { timestamps: false });
      row.set('views_count', row.views_count + 1);
    },
    async create(ctx, attrs, extras) {
      const related = extras.related_product_ids || [];
      const product = await M.Product.create({ ...attrs, related_products: related });
      await saveImages(M.ProductImage, 'product_id', product, extras.uploaded_images, product.name);
      return product;
    },
    async update(ctx, row, attrs, extras) {
      row.set(attrs);
      if (extras.related_product_ids !== undefined) row.set('related_products', extras.related_product_ids);
      await row.save();
      await saveImages(M.ProductImage, 'product_id', row, extras.uploaded_images, row.name);
      return row;
    },
    destroy(row) { row.set({ is_deleted: true, status: 'archived' }); return row.save(); },
  });

  // ---- CCTV packages
  mount(router, {
    path: 'cctv-packages', Model: M.CctvPackage, lookup: 'id', spec: specs.cctvPackage,
    permission: permissionFor(P.canManageCatalogue),
    defaultOrder: [['camera_count', 'ASC'], ['sort_order', 'ASC']],
    baseWhere: activeOnly,
    serializeMany: async (ctx, rows) => rows.map(S.serCctvPackage),
  });

  // ---- services
  mount(router, {
    path: 'services', Model: M.Service, lookup: 'slug', spec: specs.service,
    permission: permissionFor(P.canManageCatalogue),
    orderingFields: ['created_at', 'name'], defaultOrder: [['created_at', 'DESC']],
    baseWhere: (req) => ({ ...publishedOnly(req), ...(req.query.featured === 'true' ? { is_featured: true } : {}) }),
    async filters(req) {
      const out = [];
      if (req.query.category) out.push({ category_id: await idForSlug(M.Category, req.query.category) });
      if (typeof req.query.q === 'string' && req.query.q) out.push(anyContains(['name', 'description'], req.query.q));
      const featured = parseBoolFilter(req.query.featured);
      if (featured !== null) out.push({ is_featured: featured });
      return out;
    },
    serializeMany: (ctx, rows) => S.serServices(ctx, rows),
    async create(ctx, attrs, extras) {
      const service = await M.Service.create(attrs);
      await saveImages(M.ServiceImage, 'service_id', service, extras.uploaded_images, service.name);
      return service;
    },
    async update(ctx, row, attrs, extras) {
      row.set(attrs);
      await row.save();
      await saveImages(M.ServiceImage, 'service_id', row, extras.uploaded_images, row.name);
      return row;
    },
    async destroy(row) { // cascade, as the SQL foreign keys did
      await Promise.all([M.ServiceImage.deleteMany({ service_id: row.id }), M.FAQ.deleteMany({ service_id: row.id })]);
      await row.deleteOne();
    },
  });

  // ---- projects
  mount(router, {
    path: 'projects', Model: M.Project, lookup: 'slug', spec: specs.project, pageSize: 6,
    permission: permissionFor(P.canManageCatalogue),
    orderingFields: ['installation_date', 'created_at', 'title'],
    defaultOrder: [['installation_date', 'DESC'], ['created_at', 'DESC']],
    baseWhere: (req) => ({ ...publishedOnly(req), ...(req.query.featured === 'true' ? { is_featured: true } : {}) }),
    async filters(req) {
      const out = [];
      if (req.query.category) out.push({ category_id: await idForSlug(M.Category, req.query.category) });
      if (typeof req.query.q === 'string' && req.query.q) out.push(anyContains(['title', 'location'], req.query.q));
      const featured = parseBoolFilter(req.query.featured);
      if (featured !== null) out.push({ is_featured: featured });
      return out;
    },
    serializeMany: (ctx, rows) => S.serProjects(ctx, rows),
    async create(ctx, attrs, extras) {
      const project = await M.Project.create(attrs);
      await saveImages(M.ProjectImage, 'project_id', project, extras.uploaded_images, project.title);
      return project;
    },
    async update(ctx, row, attrs, extras) {
      row.set(attrs);
      await row.save();
      await saveImages(M.ProjectImage, 'project_id', row, extras.uploaded_images, row.title);
      return row;
    },
    async destroy(row) {
      await M.ProjectImage.deleteMany({ project_id: row.id });
      await row.deleteOne();
    },
  });

  // ---- solar schemes
  mount(router, {
    path: 'solar-schemes', Model: M.SolarScheme, lookup: 'slug', spec: specs.solarScheme,
    permission: permissionFor(P.canManageCatalogue),
    defaultOrder: [['display_order', 'ASC'], ['updated_at', 'DESC']],
    baseWhere: (req) => (staffAll(req) ? {} : { is_active: true, status: 'published' }),
    serializeMany: async (ctx, rows) => rows.map((r) => S.serSolarScheme(ctx, r)),
  });

  // ---- FAQs
  mount(router, {
    path: 'faqs', Model: M.FAQ, lookup: 'id', spec: specs.faq,
    permission: permissionFor(P.canManageContent),
    defaultOrder: [['sort_order', 'ASC'], ['id', 'ASC']],
    baseWhere: async (req) => {
      const where = { ...activeOnly(req) };
      if (req.query.category) where.category = String(req.query.category);
      if (req.query.service) where.service_id = await idForSlug(M.Service, req.query.service);
      return where;
    },
    serializeMany: async (ctx, rows) => rows.map(S.serFaq),
  });

  // ---- testimonials
  mount(router, {
    path: 'testimonials', Model: M.Testimonial, lookup: 'id', spec: specs.testimonial,
    permission: permissionFor(P.canManageContent),
    defaultOrder: [['sort_order', 'ASC'], ['created_at', 'DESC']],
    baseWhere: activeOnly,
    serializeMany: async (ctx, rows) => rows.map((r) => S.serTestimonial(ctx, r)),
  });

  // ---- offers
  mount(router, {
    path: 'offers', Model: M.Offer, lookup: 'id', spec: specs.offer,
    permission: permissionFor(P.canManageContent),
    defaultOrder: [['sort_order', 'ASC'], ['created_at', 'DESC']],
    baseWhere: (req) => (staffAll(req) ? {} : {
      is_active: true,
      $or: [{ valid_until: null }, { valid_until: { $gte: todayIST() } }],
    }),
    serializeMany: async (ctx, rows) => rows.map((r) => S.serOffer(ctx, r)),
  });

  // ---- enquiries
  const toBound = (name, value, endOfDay) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
      throw new ValidationError({ [name]: ['Enter a valid date.'] });
    }
    const start = new Date(`${value}T00:00:00${config.TZ_OFFSET}`);
    return endOfDay ? new Date(start.getTime() + 24 * 3600 * 1000) : start;
  };
  const clientIp = (req) => {
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
    return ip.replace(/^::ffff:/, '') || null;
  };

  mount(router, {
    path: 'enquiries', Model: M.Enquiry, lookup: 'id', spec: specs.enquiry, pageSize: 6,
    permission: async (req, action) => (action === 'create' ? true : P.canManageEnquiries(req)),
    defaultOrder: [['created_at', 'DESC']],
    middleware: { create: [limiters.enquiry] },
    baseWhere: () => ({}),
    async filters(req) {
      const q = req.query;
      const out = [];
      if (q.status) out.push({ status: String(q.status) });
      if (q.category) out.push({ service_category_id: await idForSlug(M.Category, q.category) });
      if (typeof q.search === 'string' && q.search) out.push(anyContains(['name', 'mobile', 'email'], q.search));
      if (q.from_date) out.push({ created_at: { $gte: toBound('from_date', q.from_date, false) } });
      if (q.to_date) out.push({ created_at: { $lt: toBound('to_date', q.to_date, true) } });
      return out;
    },
    transformInput(body, req, action) {
      if (action !== 'create' || body === null || typeof body !== 'object' || Array.isArray(body)) return body;
      // Honeypot: hidden field that humans never fill.
      if (body.website || body.company_website) throw new ValidationError({ detail: 'Submission rejected.' });
      return { ...body, message: cleanText(body.message ?? '', 4000), name: cleanText(body.name ?? '', 150) };
    },
    validate({ attrs }, { instance }) {
      // Requirement details are mandatory when creating; staff updates only send what they change.
      if (!instance && !attrs.message && !attrs.service_category_id && !attrs.product_id) {
        throw new ValidationError({ non_field_errors: ['Please tell us what you need (message, service or product).'] });
      }
    },
    async create(ctx, attrs, extras, req) {
      const enquiry = await M.Enquiry.create({
        ...attrs, ip_address: clientIp(req), user_agent: String(req.get('user-agent') || '').slice(0, 500),
      });
      if (extras.note_text && req.user) {
        await M.EnquiryNote.create({ enquiry_id: enquiry.id, author_id: req.user.id, note: extras.note_text.slice(0, 2000) });
      }
      return enquiry;
    },
    createResponse: async (ctx, row) => ({
      detail: 'Thank you. Your enquiry has been received. Our team will contact you shortly.',
      id: row.id,
    }),
    async update(ctx, row, attrs, extras, req) {
      row.set(attrs);
      await row.save();
      if (extras.note_text && req.user) {
        await M.EnquiryNote.create({ enquiry_id: row.id, author_id: req.user.id, note: extras.note_text.slice(0, 2000) });
      }
      return row;
    },
    serializeMany: (ctx, rows) => S.serEnquiries(ctx, rows),
    async destroy(row) {
      await M.EnquiryNote.deleteMany({ enquiry_id: row.id });
      await row.deleteOne();
    },
  });
}

module.exports = { mountResources, staffAll };
