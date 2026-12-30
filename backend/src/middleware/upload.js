const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');
const { encryptBuffer, decryptBuffer, randomToken } = require('../utils/crypto');
const { badRequest } = require('../utils/http');

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
const PRIVATE_DIR = path.join(UPLOAD_DIR, 'private'); // encrypted ID / licence documents
const PUBLIC_DIR = path.join(UPLOAD_DIR, 'public'); // profile & vehicle photos

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 4 },
  fileFilter: (req, file, cb) => (ALLOWED.includes(file.mimetype) ? cb(null, true) : cb(badRequest('Only JPG, PNG, WEBP, HEIC or PDF files are allowed'))),
});

const ext = (mime) => ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'application/pdf': '.pdf' }[mime] || '');

/** Store a sensitive document encrypted with AES-256-GCM (NFR-S3). Returns the stored name. */
async function savePrivate(file) {
  await fs.mkdir(PRIVATE_DIR, { recursive: true });
  const name = `${randomToken(16)}${ext(file.mimetype)}.enc`;
  await fs.writeFile(path.join(PRIVATE_DIR, name), encryptBuffer(file.buffer));
  return name;
}

async function readPrivate(name) {
  const safe = path.basename(name);
  const buf = await fs.readFile(path.join(PRIVATE_DIR, safe));
  const mime = Object.entries({ '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.heic': 'image/heic', '.pdf': 'application/pdf' }).find(([e]) =>
    safe.endsWith(`${e}.enc`)
  )?.[1];
  return { buffer: decryptBuffer(buf), mime: mime || 'application/octet-stream' };
}

async function deletePrivate(name) {
  if (name) await fs.rm(path.join(PRIVATE_DIR, path.basename(name)), { force: true });
}

/** Store a non-sensitive image and return its public URL path. */
async function savePublic(file) {
  if (!file.mimetype.startsWith('image/')) throw badRequest('Photo must be an image');
  await fs.mkdir(PUBLIC_DIR, { recursive: true });
  const name = `${randomToken(16)}${ext(file.mimetype)}`;
  await fs.writeFile(path.join(PUBLIC_DIR, name), file.buffer);
  return `/uploads/${name}`;
}

module.exports = { upload, savePrivate, readPrivate, deletePrivate, savePublic, PUBLIC_DIR };
