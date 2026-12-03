# Rajmala backend — Node.js / Express / MongoDB

Port of the Django REST backend. Same URLs, same JSON, same auth flow — now on MongoDB (Mongoose).

## Run

```bash
npm install
cp .env.example .env      # set MONGODB_URI (local mongod or MongoDB Atlas)
npm run seed              # demo catalogue data (idempotent)
npm run create-admin -- admin 'YourPassword123'
npm run dev               # http://localhost:8000
```

## Bringing over your existing Django data

```bash
# 1. preview (needs no MongoDB connection)
node src/scripts/importFromSql.js sqlite:../backend/db.sqlite3 --dry-run
# 2. import into the MongoDB from MONGODB_URI
node src/scripts/importFromSql.js sqlite:../backend/db.sqlite3          # add --wipe to replace existing data
# or straight from PostgreSQL (needs the optional `pg` package):
node src/scripts/importFromSql.js "postgres://user:pass@host/db?sslmode=require"
```

Numeric `id`s are preserved (URLs and foreign keys keep working) and the counters continue after the
highest imported id. Django password hashes are kept, so existing admins can still sign in. Keep the same
`SECRET_KEY` and existing sessions stay valid. SQLite is only *read* by this one-time script
(via Node's built-in `node:sqlite`); the app itself no longer uses it.

| Django | Node |
|---|---|
| `manage.py seed` | `npm run seed` |
| `manage.py createsuperuser` | `npm run create-admin -- <user> <password> [email]` |
| `manage.py test` | `npm test` (in-memory MongoDB; or set `TEST_MONGODB_URI`, which is wiped) |
| gunicorn | `npm start` |

## How the data is modelled
* One collection per model; `_id` is a **Number** from an auto-increment `counters` collection (keeps API ids as integers).
* Foreign keys are Number references, loaded explicitly by the serializers (no `populate`).
* `Product.related_products` is an array of ids (was a join table). Staff roles are `AuthUser.roles` (was Django groups).
* Logged-out refresh tokens live in `blacklisted_tokens` with a TTL index, so they clean themselves up.
* Cascades / set-null that SQL foreign keys did automatically are done in the delete handlers
  (service/project/enquiry children, brand → products).

## Layout
```
src/config.js, db.js          env + Mongo connection
src/models/                   Mongoose schemas
src/specs.js                  write-side validation (= serializer input fields)
src/serializers/              read-side JSON shape
src/routes/                   resources, auth, uploads, misc
src/lib/                      errors, pagination, validator, JWT, passwords, permissions, throttling
src/scripts/                  seed, create-admin, importFromSql
test/                         port of the Django tests + Mongo-specific tests
```

## Not carried over
* Django admin site (`/admin/`) — use your React admin panel.
* `EMAIL_*` settings — the Django code never sent email.
* Rate limits are in-memory per process.
