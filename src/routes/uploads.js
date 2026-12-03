'use strict';
const config = require('../config');
const { requirePermission, canUploadImages } = require('../lib/permissions');
const { cleanText } = require('../lib/text');
const U = require('../lib/upload');

const BAD_ADMIN_FILE = 'Only JPG, PNG, WEBP, AVIF or GIF images up to 10 MB are allowed.';
const BAD_ENQUIRY_FILE = 'Only JPG, PNG, WEBP, AVIF or GIF images up to 5 MB are allowed.';

function mountUploads(router, { limiters }) {
  // Public, tightly-limited image attachment upload for enquiry forms.
  router.post('/enquiries/upload/', limiters.enquiry, U.singleFile, async (req, res) => {
    if (!req.file) return res.status(400).json({ detail: 'No file provided.' });
    const sniffed = U.checkImage(req.file, U.ENQUIRY_MAX_BYTES);
    if (!sniffed) return res.status(400).json({ detail: BAD_ENQUIRY_FILE });

    if (config.CLOUDINARY_ENABLED) {
      const result = await U.cloudinaryUpload(req.file.buffer, { folder: 'rajmala/enquiries', resource_type: 'image' });
      return res.status(201).json({ image_url: result.secure_url });
    }
    const url = await U.saveLocal(`enquiries/${U.randomName()}.${sniffed.ext}`, req.file.buffer);
    return res.status(201).json({ image_url: url });
  });

  // Staff image upload: Cloudinary when configured, local ./media fallback otherwise.
  router.post('/admin/upload/', requirePermission(canUploadImages), U.singleFile, async (req, res) => {
    if (!req.file) return res.status(400).json({ detail: 'No file provided.' });
    const sniffed = U.checkImage(req.file, U.MAX_BYTES);
    if (!sniffed) return res.status(400).json({ detail: BAD_ADMIN_FILE });

    const folder = cleanText((req.body && req.body.folder) ?? 'general', 40) || 'general';
    if (!/^[A-Za-z0-9_-]+$/.test(folder)) return res.status(400).json({ detail: 'Invalid folder.' });

    if (config.CLOUDINARY_ENABLED) {
      const result = await U.cloudinaryUpload(req.file.buffer, {
        folder: `rajmala/${folder}`,
        resource_type: 'image',
        transformation: [
          { width: 2000, height: 2000, crop: 'limit' },
          { quality: 'auto:good', fetch_format: 'auto' },
        ],
      });
      return res.status(201).json({
        image_url: result.secure_url, public_id: result.public_id,
        width: result.width ?? null, height: result.height ?? null, provider: 'cloudinary',
      });
    }
    const url = await U.saveLocal(`images/${folder}/${U.randomName()}.${sniffed.ext}`, req.file.buffer);
    return res.status(201).json({ image_url: url, public_id: '', width: null, height: null, provider: 'local-dev' });
  });

  router.delete('/admin/upload/delete/', requirePermission(canUploadImages), async (req, res) => {
    const publicId = cleanText((req.body && req.body.public_id) ?? '', 255);
    if (publicId && config.CLOUDINARY_ENABLED) await U.cloudinary().uploader.destroy(publicId);
    res.json({ detail: 'Image reference removed.' });
  });
}

module.exports = { mountUploads };
