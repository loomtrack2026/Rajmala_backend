'use strict';
/**
 * One-time import of the old Django database (SQLite file or PostgreSQL) into MongoDB.
 *
 *   node src/scripts/importFromSql.js sqlite:./db.sqlite3 --dry-run
 *   node src/scripts/importFromSql.js sqlite:./db.sqlite3
 *   node src/scripts/importFromSql.js "postgres://user:pass@host/db?sslmode=require" --wipe
 *
 * Numeric ids are preserved (so URLs and foreign keys keep working) and the auto-increment
 * counters are advanced past the highest imported id. Django password hashes are kept as-is.
 * Needs the `pg` package only when importing from PostgreSQL (optionalDependency).
 */

// Django table -> Mongoose model name
const PLAN = [
  ['auth_user', 'AuthUser'],
  ['core_sitesettings', 'SiteSettings'],
  ['core_category', 'Category'],
  ['core_brand', 'Brand'],
  ['core_product', 'Product'],
  ['core_productimage', 'ProductImage'],
  ['core_cctvpackage', 'CctvPackage'],
  ['core_service', 'Service'],
  ['core_serviceimage', 'ServiceImage'],
  ['core_project', 'Project'],
  ['core_projectimage', 'ProjectImage'],
  ['core_solarscheme', 'SolarScheme'],
  ['core_enquiry', 'Enquiry'],
  ['core_enquirynote', 'EnquiryNote'],
  ['core_faq', 'FAQ'],
  ['core_testimonial', 'Testimonial'],
  ['core_offer', 'Offer'],
];

const JSON_COLS = new Set(['specifications', 'features', 'benefits', 'camera_types', 'camera_models', 'images', 'specs',
  'installation_process', 'locations', 'highlights', 'documents', 'application_process']);
const DATE_COLS = new Set(['created_at', 'updated_at', 'last_login', 'date_joined']);
const DATE_ONLY_COLS = new Set(['installation_date', 'follow_up_date', 'valid_until']);
const NUMBER_COLS = new Set(['price', 'discount_price', 'rating', 'sort_order', 'display_order', 'position', 'views_count', 'camera_count']);
const NULLABLE_STRING_COLS = new Set(['ip_address']);

const toBool = (v) => v === true || v === 1 || v === '1' || v === 't' || v === 'true';
const toNum = (v) => (v === null || v === undefined ? null : Number(v));
function toDate(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  const s = String(v).replace(' ', 'T');
  return new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? s : `${s}Z`); // Django stores UTC
}
function toDateOnly(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  return String(v).slice(0, 10);
}
const toJson = (v) => {
  if (v === null || v === undefined) return [];
  return typeof v === 'string' ? JSON.parse(v) : v;
};

/** SQL row -> Mongo document (same column names; `id` becomes `_id`). */
function convertRow(row) {
  const doc = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === 'id') doc._id = Number(v);
    else if (JSON_COLS.has(k)) doc[k] = toJson(v);
    else if (DATE_COLS.has(k)) doc[k] = toDate(v);
    else if (DATE_ONLY_COLS.has(k)) doc[k] = toDateOnly(v);
    else if (k.startsWith('is_')) doc[k] = toBool(v);
    else if (k.endsWith('_id') || NUMBER_COLS.has(k)) doc[k] = toNum(v);
    else if (NULLABLE_STRING_COLS.has(k)) doc[k] = v === null || v === undefined ? null : String(v);
    else doc[k] = v === null || v === undefined ? '' : String(v);
  }
  return doc;
}

async function openSource(spec) {
  if (/^postgres(ql)?:/.test(spec)) {
    const pg = require('pg'); // eslint-disable-line global-require
    pg.defaults.parseInt8 = true;
    const url = new URL(spec.replace(/^postgresql:/, 'postgres:'));
    const ssl = url.searchParams.get('sslmode');
    url.search = '';
    const client = new pg.Client({
      connectionString: url.toString(),
      ssl: ssl && ssl !== 'disable' ? { rejectUnauthorized: false } : undefined,
    });
    await client.connect();
    return {
      all: async (table) => {
        try { return (await client.query(`SELECT * FROM ${table}`)).rows; } catch (e) { if (e.code === '42P01') return []; throw e; }
      },
      close: () => client.end(),
    };
  }
  const file = spec.replace(/^sqlite:(\/\/)?/, '');
  const { DatabaseSync } = require('node:sqlite'); // eslint-disable-line global-require
  const db = new DatabaseSync(file);
  return {
    all: async (table) => {
      try { return db.prepare(`SELECT * FROM ${table}`).all().map((r) => ({ ...r })); } catch (e) {
        if (/no such table/i.test(e.message)) return [];
        throw e;
      }
    },
    close: () => db.close(),
  };
}

/** Everything that needs more than a per-row conversion. */
async function buildCollections(src) {
  const out = new Map(); // model name -> docs

  for (const [table, modelName] of PLAN) out.set(modelName, (await src.all(table)).map(convertRow));

  // Django groups -> role names on the user
  const groups = new Map((await src.all('auth_group')).map((g) => [Number(g.id), g.name]));
  const rolesByUser = new Map();
  for (const l of await src.all('auth_user_groups')) {
    const name = groups.get(Number(l.group_id));
    if (name) rolesByUser.set(Number(l.user_id), [...(rolesByUser.get(Number(l.user_id)) || []), name]);
  }
  for (const u of out.get('AuthUser')) u.roles = rolesByUser.get(u._id) || [];

  // Product.related_products M2M table -> array on the product
  const related = new Map();
  for (const r of await src.all('core_product_related_products')) {
    const from = Number(r.from_product_id);
    related.set(from, [...(related.get(from) || []), Number(r.to_product_id)]);
  }
  for (const p of out.get('Product')) p.related_products = related.get(p._id) || [];

  // Blacklisted refresh tokens (so logged-out sessions stay logged out); expired ones are dropped
  const outstanding = new Map((await src.all('token_blacklist_outstandingtoken')).map((t) => [Number(t.id), t]));
  const blacklisted = [];
  for (const b of await src.all('token_blacklist_blacklistedtoken')) {
    const t = outstanding.get(Number(b.token_id));
    if (!t) continue; // eslint-disable-line no-continue
    const expires = toDate(t.expires_at);
    if (expires > new Date()) blacklisted.push({ _id: String(t.jti), expires_at: expires, blacklisted_at: toDate(b.blacklisted_at) });
  }
  out.set('BlacklistedToken', blacklisted);
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const source = args.find((a) => !a.startsWith('--'));
  const dry = args.includes('--dry-run');
  const wipe = args.includes('--wipe');
  if (!source) {
    console.error('Usage: node src/scripts/importFromSql.js <sqlite:./db.sqlite3 | postgres://...> [--dry-run] [--wipe]');
    process.exit(1);
  }

  const src = await openSource(source);
  const collections = await buildCollections(src);
  await src.close();

  console.log(dry ? 'DRY RUN - nothing will be written.' : 'Importing...');
  for (const [name, docs] of collections) console.log(`  ${name.padEnd(18)} ${docs.length} document(s)`);
  if (dry) return;

  const M = require('../models'); // eslint-disable-line global-require
  const { connect, disconnect } = require('../db'); // eslint-disable-line global-require
  await connect();

  for (const [name] of collections) {
    const Model = M[name];
    const existing = await Model.estimatedDocumentCount();
    if (existing && !wipe) {
      console.error(`Collection for ${name} already has ${existing} document(s). Re-run with --wipe to replace them.`);
      await disconnect();
      process.exit(1);
    }
  }
  for (const [name, docs] of collections) {
    const Model = M[name];
    if (wipe) await Model.deleteMany({});
    for (let i = 0; i < docs.length; i += 500) await Model.collection.insertMany(docs.slice(i, i + 500)); // raw driver: keeps ids/timestamps
    if (Model.collectionKey && docs.length) {
      const max = Math.max(...docs.map((d) => d._id));
      await M.Counter.updateOne({ _id: Model.collectionKey }, { $set: { seq: max } }, { upsert: true });
    }
  }
  console.log('Import finished.');
  await disconnect();
}

module.exports = { convertRow, buildCollections, openSource, PLAN };

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
