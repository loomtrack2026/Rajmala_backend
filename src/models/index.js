'use strict';
/**
 * Mongoose models.
 *
 * Documents keep the same numeric `id` the Django API exposed: `_id` is a Number assigned from an
 * auto-increment `counters` collection, so URLs like /api/enquiries/12/ and every foreign key in the
 * JSON stay integers. Related rows are plain Number references that the serializers load explicitly.
 */
const mongoose = require('mongoose');

const { Schema } = mongoose;
const Mixed = Schema.Types.Mixed;

const Counter = mongoose.model('Counter', new Schema(
  { _id: String, seq: { type: Number, default: 0 } },
  { collection: 'counters', versionKey: false },
));

async function nextId(name) {
  const c = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return c.seq;
}

const registry = {};

function define(name, collection, fields, { indexes = [], timestamps = true } = {}) {
  const schema = new Schema({ _id: { type: Number }, ...fields }, {
    collection,
    id: false,
    versionKey: false,
    minimize: false,
    timestamps: timestamps ? { createdAt: 'created_at', updatedAt: 'updated_at' } : false,
  });
  schema.virtual('id').get(function getId() { return this._id; });
  schema.pre('validate', async function assignId() {
    if (this.isNew && (this._id === undefined || this._id === null)) this._id = await nextId(collection);
  });
  for (const [spec, opts] of indexes) schema.index(spec, opts);
  const Model = mongoose.model(name, schema);
  Model.collectionKey = collection; // counter key (used by the importer)
  registry[name] = Model;
  return Model;
}

const str = (d = '') => ({ type: String, default: d });
const req = (extra = {}) => ({ type: String, required: true, ...extra });
const bool = (d) => ({ type: Boolean, default: d });
const int = (d = 0) => ({ type: Number, default: d });
const ref = () => ({ type: Number, default: null });
const money = () => ({ type: Number, default: null });
const json = () => ({ type: Mixed, default: () => [] });
const dateOnly = () => ({ type: String, default: null }); // 'YYYY-MM-DD'
const unique = (extra = {}) => req({ unique: true, ...extra });

// --------------------------------------------------------------------------- auth
const AuthUser = define('AuthUser', 'users', {
  password: req(),
  last_login: { type: Date, default: null },
  is_superuser: bool(false),
  username: unique(),
  first_name: str(), last_name: str(), email: str(),
  is_staff: bool(false),
  is_active: bool(true),
  date_joined: { type: Date, default: Date.now },
  // Role names (Administrator / Catalogue Manager / Enquiry Manager / Content Manager);
  // replaces Django's auth groups. Superusers implicitly hold every role.
  roles: { type: [String], default: [] },
}, { timestamps: false });

// Logged-out refresh tokens, keyed by jti. Mongo removes each entry automatically once the token
// would have expired anyway (TTL index).
const BlacklistedToken = mongoose.model('BlacklistedToken', new Schema({
  _id: String,
  expires_at: { type: Date, required: true },
  blacklisted_at: { type: Date, default: Date.now },
}, { collection: 'blacklisted_tokens', versionKey: false }).index({ expires_at: 1 }, { expireAfterSeconds: 0 }));
registry.BlacklistedToken = BlacklistedToken;

// --------------------------------------------------------------------------- content
const SiteSettings = define('SiteSettings', 'site_settings', {
  company_name: str('Rajmala Infotech'),
  tagline: str('Smart Solutions for Every Home & Business'),
  description: str(),
  logo: str(), favicon: str(), banner_image: str(), about_image: str(),
  phone: str(), whatsapp: str(), email: str(), address: str(), working_hours: str(), map_embed_url: str(),
  facebook: str(), instagram: str(), youtube: str(), linkedin: str(),
  seo_title: str(), seo_description: str(), og_image: str(), footer_text: str(),
});
/** Singleton row with id 1. */
SiteSettings.load = async function load() {
  let row = await SiteSettings.findById(1);
  if (!row) {
    try { row = await SiteSettings.create({ _id: 1 }); } catch (e) {
      if (e.code !== 11000) throw e;
      row = await SiteSettings.findById(1);
    }
  }
  return row;
};

const Category = define('Category', 'categories', {
  kind: str('product'), parent_id: ref(), name: req(), slug: unique(),
  description: str(), icon: str(), image: str(),
  is_active: bool(true), is_featured: bool(false), sort_order: int(),
}, { indexes: [[{ kind: 1, is_active: 1 }]] });

const Brand = define('Brand', 'brands', {
  name: unique(), slug: unique(), logo: str(), is_active: bool(true),
});

const Product = define('Product', 'products', {
  category_id: { type: Number, required: true },
  subcategory_id: ref(), brand_id: ref(),
  name: req(), slug: unique(),
  model_number: str(), short_description: str(), description: str(),
  price_type: str('quote'), price: money(), discount_price: money(),
  specifications: json(), features: json(), benefits: json(),
  installation_info: str(), warranty: str(), availability: str('In stock'),
  is_featured: bool(false), status: str('draft'), is_deleted: bool(false),
  related_products: { type: [Number], default: [] }, // was the core_product_related_products M2M table
  seo_title: str(), seo_description: str(),
  views_count: int(),
}, { indexes: [[{ status: 1, is_deleted: 1, is_featured: 1 }], [{ category_id: 1, brand_id: 1 }], [{ created_at: -1 }]] });

const imageFields = (fk) => ({
  [fk]: { type: Number, required: true },
  image_url: req(), public_id: str(), alt_text: str(), position: int(),
});
const ProductImage = define('ProductImage', 'product_images', imageFields('product_id'), { indexes: [[{ product_id: 1 }]] });
const ServiceImage = define('ServiceImage', 'service_images', imageFields('service_id'), { indexes: [[{ service_id: 1 }]] });
const ProjectImage = define('ProjectImage', 'project_images', imageFields('project_id'), { indexes: [[{ project_id: 1 }]] });

const CctvPackage = define('CctvPackage', 'cctv_packages', {
  name: req(), slug: unique(), camera_count: int(1),
  camera_types: json(), camera_models: json(),
  recorder: str(), storage: str(), cable: str(), installation_details: str(),
  images: json(), price_type: str('quote'), price: money(), discount_price: money(),
  warranty: str(), specifications: json(), description: str(),
  is_active: bool(true), sort_order: int(),
});

const Service = define('Service', 'services', {
  name: req(), slug: unique(), category_id: ref(), banner_image: str(),
  short_description: str(), description: str(),
  benefits: json(), specs: json(), installation_process: json(), locations: json(),
  is_featured: bool(false), status: str('draft'), seo_title: str(), seo_description: str(),
});

const Project = define('Project', 'projects', {
  title: req(), slug: unique(), category_id: ref(), description: str(), location: str(),
  installation_date: dateOnly(), products_used: str(), highlights: json(),
  is_featured: bool(false), status: str('draft'), seo_title: str(), seo_description: str(),
});

const SolarScheme = define('SolarScheme', 'solar_schemes', {
  name: req(), slug: unique(), short_description: str(), description: str(),
  eligibility: str(), subsidy_details: str(), documents: json(), application_process: json(),
  important_notes: str(), announcement: str(), image: str(),
  status: str('draft'), is_active: bool(true), display_order: int(),
});

const Enquiry = define('Enquiry', 'enquiries', {
  name: req(), mobile: req(), email: str(), location: str(),
  service_category_id: ref(), product_id: ref(),
  message: str(), attachment_url: str(),
  preferred_contact: str('call'), status: str('new'),
  assigned_to_id: ref(), follow_up_date: dateOnly(),
  ip_address: { type: String, default: null }, user_agent: str(),
}, { indexes: [[{ status: 1, created_at: -1 }]] });

const EnquiryNote = define('EnquiryNote', 'enquiry_notes', {
  enquiry_id: { type: Number, required: true }, author_id: ref(), note: req(),
}, { indexes: [[{ enquiry_id: 1 }]] });

const FAQ = define('FAQ', 'faqs', {
  question: req(), answer: req(), category: str('general'),
  service_id: ref(), product_id: ref(), sort_order: int(), is_active: bool(true),
});

const Testimonial = define('Testimonial', 'testimonials', {
  name: req(), role: str(), location: str(), quote: req(), rating: int(5),
  image: str(), sort_order: int(), is_active: bool(true),
});

const Offer = define('Offer', 'offers', {
  title: req(), description: str(), image: str(), badge: str(),
  valid_until: dateOnly(), is_active: bool(true), sort_order: int(),
});

module.exports = {
  mongoose, registry, Counter,
  AuthUser, BlacklistedToken, SiteSettings, Category, Brand, Product, ProductImage, ServiceImage, ProjectImage,
  CctvPackage, Service, Project, SolarScheme, Enquiry, EnquiryNote, FAQ, Testimonial, Offer,
};
