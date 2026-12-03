'use strict';
/** Write-side field specs per resource (the equivalent of the DRF serializer input fields). */
const M = require('./models');
const { validateMobile } = require('./lib/text');

const PRICE_TYPES = ['fixed', 'starting', 'range', 'quote'];
const STATUSES = ['draft', 'published', 'archived'];
const KINDS = ['product', 'service', 'project'];
const ENQUIRY_STATUSES = ['new', 'contacted', 'follow_up', 'site_visit', 'quotation_sent', 'approved', 'in_progress', 'completed', 'cancelled'];
const CONTACTS = ['call', 'whatsapp', 'email'];

const s = (max, o = {}) => ({ type: 'str', max, blank: true, ...o });          // CharField(blank=True)
const sReq = (max, o = {}) => ({ type: 'str', max, required: true, ...o });     // CharField (no blank)
const text = (o = {}) => ({ type: 'str', blank: true, ...o });                  // TextField(blank=True)
const slug = (max, Model, verbose) => ({
  type: 'str', max, required: true, format: 'slug', unique: { Model, verbose, label: 'slug' },
});
const bool = () => ({ type: 'bool' });
const uint = (max = 2147483647) => ({ type: 'int', min: 0, max });
const json = () => ({ type: 'json' });
const money = (min) => ({ type: 'decimal', null: true, maxDigits: 12, decimalPlaces: 2, ...(min !== undefined ? { min } : {}) });
const choice = (choices, o = {}) => ({ type: 'str', choices, ...o });
const uploaded = () => ({ type: 'dictlist', extra: true });

// NOTE: In the Django serializers, fields declared as SerializerMethodField (images / logos such as
// Category.image, SiteSettings.logo, Service.banner_image, SolarScheme.image, Testimonial.image,
// Offer.image) are READ-ONLY. They are intentionally omitted here to keep identical behaviour.

const siteSettings = {
  company_name: sReq(150, { required: false }),
  tagline: sReq(250, { required: false }),
  description: text(),
  favicon: text(),
  phone: s(40), whatsapp: s(40),
  email: s(254, { format: 'email' }),
  address: text(),
  working_hours: s(200),
  map_embed_url: text(),
  facebook: s(200, { format: 'url' }), instagram: s(200, { format: 'url' }),
  youtube: s(200, { format: 'url' }), linkedin: s(200, { format: 'url' }),
  seo_title: s(200), seo_description: text(),
  footer_text: text(),
};

const category = {
  kind: choice(KINDS),
  parent: { type: 'fk', model: M.Category, column: 'parent_id', null: true },
  name: sReq(120),
  slug: slug(140, M.Category, 'category'),
  description: text(),
  icon: s(60),
  is_active: bool(), is_featured: bool(),
  sort_order: uint(),
};

const brand = {
  name: sReq(120, { unique: { Model: M.Brand, verbose: 'brand', label: 'name' } }),
  slug: slug(140, M.Brand, 'brand'),
  logo: text(),
  is_active: bool(),
};

const product = {
  name: sReq(200),
  slug: slug(220, M.Product, 'product'),
  model_number: s(100),
  short_description: s(300),
  description: text(),
  category_id: { type: 'fk', model: M.Category, where: { kind: 'product' }, required: true },
  subcategory_id: { type: 'fk', model: M.Category, null: true },
  brand_id: { type: 'fk', model: M.Brand, null: true },
  price_type: choice(PRICE_TYPES),
  price: money(0),
  discount_price: money(0),
  specifications: json(), features: json(), benefits: json(),
  installation_info: text(),
  warranty: s(200),
  availability: s(40, { blank: false }),
  is_featured: bool(),
  status: choice(STATUSES),
  is_deleted: bool(),
  seo_title: s(200), seo_description: text(),
  uploaded_images: uploaded(),
  related_product_ids: { type: 'fklist', model: M.Product, extra: true },
};

const cctvPackage = {
  name: sReq(160),
  slug: slug(180, M.CctvPackage, 'cctv package'),
  camera_count: uint(),
  camera_types: json(), camera_models: json(),
  recorder: s(200), storage: s(200), cable: s(200),
  installation_details: text(),
  images: json(),
  price_type: choice(PRICE_TYPES),
  price: money(), discount_price: money(),
  warranty: s(200),
  specifications: json(),
  description: text(),
  is_active: bool(),
  sort_order: uint(),
};

const service = {
  name: sReq(180),
  slug: slug(200, M.Service, 'service'),
  category_id: { type: 'fk', model: M.Category, where: { kind: 'service' }, null: true },
  short_description: s(300),
  description: text(),
  benefits: json(), specs: json(), installation_process: json(), locations: json(),
  is_featured: bool(),
  status: choice(STATUSES),
  seo_title: s(200), seo_description: text(),
  uploaded_images: uploaded(),
};

const project = {
  title: sReq(200),
  slug: slug(220, M.Project, 'project'),
  category_id: { type: 'fk', model: M.Category, where: { kind: 'project' }, null: true },
  description: text(),
  location: s(150),
  installation_date: { type: 'date', null: true },
  products_used: text(),
  highlights: json(),
  is_featured: bool(),
  status: choice(STATUSES),
  seo_title: s(200), seo_description: text(),
  uploaded_images: uploaded(),
};

const solarScheme = {
  name: sReq(200),
  slug: slug(220, M.SolarScheme, 'solar scheme'),
  short_description: s(300),
  description: text(), eligibility: text(), subsidy_details: text(),
  documents: json(), application_process: json(),
  important_notes: text(),
  announcement: s(300),
  status: choice(STATUSES),
  is_active: bool(),
  display_order: uint(),
};

const faq = {
  question: sReq(300),
  answer: { type: 'str', required: true },
  category: s(50, { blank: false }),
  service: { type: 'fk', model: M.Service, column: 'service_id', null: true },
  product: { type: 'fk', model: M.Product, column: 'product_id', null: true },
  sort_order: uint(),
  is_active: bool(),
};

const testimonial = {
  name: sReq(120),
  role: s(120), location: s(120),
  quote: { type: 'str', required: true },
  rating: uint(32767),
  sort_order: uint(),
  is_active: bool(),
};

const offer = {
  title: sReq(180),
  description: text(),
  badge: s(80),
  valid_until: { type: 'date', null: true },
  is_active: bool(),
  sort_order: uint(),
};

const enquiry = {
  name: sReq(150),
  mobile: sReq(20, { post: validateMobile }),
  email: s(254, { format: 'email' }),
  location: s(150),
  service_category: { type: 'fk', model: M.Category, column: 'service_category_id', null: true },
  product: { type: 'fk', model: M.Product, column: 'product_id', null: true },
  message: text(),
  attachment_url: text(),
  preferred_contact: choice(CONTACTS),
  status: choice(ENQUIRY_STATUSES),
  assigned_to: { type: 'fk', model: M.AuthUser, column: 'assigned_to_id', null: true },
  follow_up_date: { type: 'date', null: true },
  note_text: { type: 'str', blank: true, extra: true },
};

module.exports = {
  PRICE_TYPES, STATUSES, ENQUIRY_STATUSES,
  siteSettings, category, brand, product, cctvPackage, service, project, solarScheme, faq, testimonial, offer, enquiry,
};
