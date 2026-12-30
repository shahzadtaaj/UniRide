const crypto = require('crypto');
const env = require('../config/env');

// AES-256-GCM key: ENCRYPTION_KEY (hex) or, in development, derived from JWT_SECRET.
const KEY = env.encryptionKey
  ? Buffer.from(env.encryptionKey, 'hex')
  : crypto.createHash('sha256').update(`uniride:${env.jwtSecret}`).digest();

if (KEY.length !== 32) throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes)');

function encryptBuffer(buf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(buf), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]);
}

function decryptBuffer(buf) {
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
}

const encryptText = (text) => (text == null ? text : encryptBuffer(Buffer.from(String(text), 'utf8')).toString('base64'));
const decryptText = (b64) => (b64 == null ? b64 : decryptBuffer(Buffer.from(b64, 'base64')).toString('utf8'));

// Deterministic keyed hash, used to look up / enforce uniqueness on encrypted values.
const hmac = (value) => crypto.createHmac('sha256', KEY).update(String(value)).digest('hex');
const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

// >= 128-bit entropy tokens (NFR-S9)
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const randomCode = (digits = 6) => String(crypto.randomInt(0, 10 ** digits)).padStart(digits, '0');

module.exports = { encryptBuffer, decryptBuffer, encryptText, decryptText, hmac, sha256, randomToken, randomCode };
