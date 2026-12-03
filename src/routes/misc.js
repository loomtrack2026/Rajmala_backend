'use strict';
const config = require('../config');
const M = require('../models');
const S = require('../serializers');
const { parseInput } = require('../lib/validate');
const { requirePermission, canManageContent, isAdminUser, allowAny } = require('../lib/permissions');
const { escapeXml } = require('../lib/text');
const specs = require('../specs');

function mountMisc(router) {
  // ---- site settings (GET is public, PUT needs the Content Manager role)
  router.get('/settings/', requirePermission(canManageContent), async (req, res) => {
    res.json(S.serSiteSettings(S.makeCtx(req), await M.SiteSettings.load()));
  });
  router.put('/settings/', requirePermission(canManageContent), async (req, res) => {
    const row = await M.SiteSettings.load();
    const { attrs } = await parseInput(specs.siteSettings, req.body ?? {}, { partial: true, instance: row });
    row.set(attrs);
    await row.save();
    res.json(S.serSiteSettings(S.makeCtx(req), row));
  });

  // ---- admin dashboard
  router.get('/admin/dashboard/', requirePermission(isAdminUser), async (req, res) => {
    const ctx = S.makeCtx(req);
    const [
      total_products, total_services, total_projects, new_enquiries, active_enquiries,
      completed_enquiries, total_enquiries, recentEnquiries, popularProducts, recentProjects,
    ] = await Promise.all([
      M.Product.countDocuments({ is_deleted: false }),
      M.Service.countDocuments(),
      M.Project.countDocuments(),
      M.Enquiry.countDocuments({ status: 'new' }),
      M.Enquiry.countDocuments({ status: { $nin: ['completed', 'cancelled'] } }),
      M.Enquiry.countDocuments({ status: 'completed' }),
      M.Enquiry.countDocuments(),
      M.Enquiry.find().sort({ created_at: -1, _id: -1 }).limit(6),
      M.Product.find({ is_deleted: false }).sort({ views_count: -1, _id: -1 }).limit(5),
      M.Project.find().sort({ created_at: -1, _id: -1 }).limit(4),
    ]);
    res.json({
      total_products, total_services, total_projects, new_enquiries, active_enquiries,
      completed_enquiries, total_enquiries,
      recent_enquiries: await S.serEnquiries(ctx, recentEnquiries),
      popular_products: await S.serProducts(ctx, popularProducts, { full: false }),
      recent_projects: await S.serProjects(ctx, recentProjects),
    });
  });

  // ---- sitemap
  router.get('/sitemap.xml', requirePermission(allowAny), async (req, res) => {
    const base = config.FRONTEND_URL.replace(/\/+$/, '');
    const urls = ['/', '/products', '/services', '/solar', '/projects', '/about', '/contact'];
    const [products, services, projects, schemes] = await Promise.all([
      M.Product.find({ status: 'published', is_deleted: false }).select('slug').sort({ created_at: -1 }).lean(),
      M.Service.find({ status: 'published' }).select('slug').sort({ created_at: -1 }).lean(),
      M.Project.find({ status: 'published' }).select('slug').sort({ installation_date: -1, created_at: -1 }).lean(),
      M.SolarScheme.find({ status: 'published', is_active: true }).select('slug').sort({ display_order: 1 }).lean(),
    ]);
    products.forEach((p) => urls.push(`/products/${p.slug}`));
    services.forEach((p) => urls.push(`/services/${p.slug}`));
    projects.forEach((p) => urls.push(`/projects/${p.slug}`));
    schemes.forEach((p) => urls.push(`/solar/scheme/${p.slug}`));

    const today = new Date().toISOString().slice(0, 10);
    const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
    for (const url of urls) {
      const priority = url === '/' ? '1.0' : '0.7';
      lines.push(`<url><loc>${escapeXml(base + url)}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>${priority}</priority></url>`);
    }
    lines.push('</urlset>');
    res.type('application/xml').send(lines.join('\n'));
  });
}

module.exports = { mountMisc };
