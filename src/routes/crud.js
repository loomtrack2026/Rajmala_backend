'use strict';
/** Generic ModelViewSet equivalent: list / create / retrieve / update / partial update / destroy. */
const { ApiError } = require('../lib/errors');
const { paginate } = require('../lib/pagination');
const { requirePermission } = require('../lib/permissions');
const { parseInput } = require('../lib/validate');
const { resolveOrdering } = require('../lib/query');
const { makeCtx } = require('../serializers');

/**
 * @param router    express.Router
 * @param c         {
 *   path, Model, lookup ('id' | 'slug'), permission(req, action) -> Promise<boolean>,
 *   spec,                     write field spec
 *   baseWhere(req)            visibility rules (applies to list AND detail)
 *   filters(req)              optional extra list-only where fragments (array)
 *   orderingFields, defaultOrder, pageSize,
 *   serializeMany(ctx, rows, {action}) -> Promise<object[]>,
 *   create(ctx, attrs, extras, req), update(ctx, row, attrs, extras, req), destroy(row),
 *   createResponse(ctx, row)  optional custom body for 201 responses,
 *   validate(parsed, {req, instance}),    optional cross-field validation
 *   transformInput(body, req, action),    optional body pre-processing
 *   onRetrieve(row),                      optional hook (e.g. view counter)
 *   middleware: { create: [...] }         extra route middleware per action
 * }
 */
function mount(router, c) {
  const collection = `/${c.path}/`;
  const detail = `/${c.path}/:lookup/`;
  const guard = (action) => requirePermission((req) => c.permission(req, action));
  const mw = (action) => (c.middleware && c.middleware[action]) || [];
  const columns = Object.keys(c.Model.schema.paths).filter((p) => p !== '__v').map((p) => (p === '_id' ? 'id' : p));

  async function findObject(req) {
    const raw = req.params.lookup;
    if (c.lookup === 'id' && !/^\d+$/.test(raw)) throw new ApiError(404, 'Not found.');
    const visible = (await c.baseWhere(req)) || {};
    const match = c.lookup === 'id' ? { _id: Number(raw) } : { [c.lookup]: raw };
    const row = await c.Model.findOne({ $and: [visible, match] });
    if (!row) throw new ApiError(404, 'Not found.');
    return row;
  }

  const one = async (ctx, row, action) => (await c.serializeMany(ctx, [row], { action }))[0];

  router.get(collection, guard('list'), async (req, res) => {
    const ctx = makeCtx(req);
    const parts = [(await c.baseWhere(req)) || {}];
    if (c.filters) parts.push(...(await c.filters(req)));
    const { rows, envelope } = await paginate(req, c.Model, {
      where: { $and: parts },
      order: resolveOrdering(req, c.orderingFields || columns, c.defaultOrder || [['id', 'ASC']]),
      pageSize: c.pageSize,
    });
    res.json(envelope(await c.serializeMany(ctx, rows, { action: 'list' })));
  });

  router.post(collection, guard('create'), ...mw('create'), async (req, res) => {
    const ctx = makeCtx(req);
    const body = c.transformInput ? c.transformInput(req.body ?? {}, req, 'create') : (req.body ?? {});
    const parsed = await parseInput(c.spec, body, { partial: false });
    if (c.validate) await c.validate(parsed, { req, instance: null });
    const row = c.create ? await c.create(ctx, parsed.attrs, parsed.extras, req) : await c.Model.create(parsed.attrs);
    res.status(201).json(c.createResponse ? await c.createResponse(ctx, row) : await one(ctx, row, 'detail'));
  });

  router.get(detail, guard('retrieve'), async (req, res) => {
    const ctx = makeCtx(req);
    const row = await findObject(req);
    if (c.onRetrieve) await c.onRetrieve(row);
    res.json(await one(ctx, row, 'detail'));
  });

  const update = async (req, res) => {
    const ctx = makeCtx(req);
    const row = await findObject(req);
    const body = c.transformInput ? c.transformInput(req.body ?? {}, req, 'update') : (req.body ?? {});
    const parsed = await parseInput(c.spec, body, { partial: req.method === 'PATCH', instance: row });
    if (c.validate) await c.validate(parsed, { req, instance: row });
    let saved;
    if (c.update) saved = await c.update(ctx, row, parsed.attrs, parsed.extras, req);
    else { row.set(parsed.attrs); saved = await row.save(); }
    res.json(await one(ctx, saved, 'detail'));
  };
  router.put(detail, guard('update'), update);
  router.patch(detail, guard('partial_update'), update);

  router.delete(detail, guard('destroy'), async (req, res) => {
    const row = await findObject(req);
    if (c.destroy) await c.destroy(row); else await row.deleteOne();
    res.status(204).end();
  });
}

module.exports = { mount };
