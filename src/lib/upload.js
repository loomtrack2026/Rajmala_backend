'use strict';
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);
const MAX_BYTES = 10 * 1024 * 1024;
const ENQUIRY_MAX_BYTES = 5 * 1024 * 1024;

// Memory storage; the size cap is enforced by multer (and re-checked per endpoint).
const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
const singleFile = parser.single('file');

/** Identify an image from its magic bytes (the replacement for Pillow's Image.verify()). */
function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  const head4 = buf.toString('ascii', 0, 4);
  if (head4 === 'GIF8') return { mime: 'image/gif', ext: 'gif' };
  if (head4 === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(buf.toString('ascii', 8, 12))) {
    return { mime: 'image/avif', ext: 'avif' };
  }
  return null;
}

/** Validates declared mime type, size and actual content. Returns the sniffed type or null. */
function checkImage(file, maxBytes) {
  if (!file || !ALLOWED.has(file.mimetype) || file.size > maxBytes) return null;
  const sniffed = sniffImage(file.buffer);
  return sniffed && ALLOWED.has(sniffed.mime) ? sniffed : null;
}

async function saveLocal(relativeName, buffer) {
  const root = path.resolve(config.MEDIA_ROOT);
  const target = path.resolve(root, relativeName);
  if (!target.startsWith(root + path.sep)) throw new Error('Invalid storage path');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer);
  return `${config.MEDIA_URL}${relativeName.split(path.sep).join('/')}`;
}

let cloudinaryClient = null;
function cloudinary() {
  if (!cloudinaryClient) {
    process.env.CLOUDINARY_URL = config.CLOUDINARY_URL;
    // eslint-disable-next-line global-require
    cloudinaryClient = require('cloudinary').v2;
    cloudinaryClient.config({ secure: true });
  }
  return cloudinaryClient;
}

function cloudinaryUpload(buffer, options) {
  return new Promise((resolve, reject) => {
    cloudinary().uploader.upload_stream(options, (err, result) => (err ? reject(err) : resolve(result))).end(buffer);
  });
}

const randomName = () => crypto.randomBytes(16).toString('hex');

module.exports = {
  ALLOWED, MAX_BYTES, ENQUIRY_MAX_BYTES, singleFile, checkImage, saveLocal, cloudinary, cloudinaryUpload, randomName,
};
