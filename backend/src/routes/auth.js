const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const { User, RefreshToken } = require('../models');
const { ah, badRequest, unauthorized, forbidden, conflict, ApiError, requireFields } = require('../utils/http');
const { sha256, randomToken } = require('../utils/crypto');
const { signAccessToken, requireAuth } = require('../middleware/auth');
const { issueOtp, verifyOtp } = require('../services/otp');
const audit = require('../services/audit');

const limiter = rateLimit({ windowMs: 15 * 60000, limit: 100, standardHeaders: true, legacyHeaders: false });
router.use(limiter);

const MAX_FAILED_LOGINS = 5; // NFR-S5
const LOCK_MINUTES = 15;

function emailDomainAllowed(email) {
  const domain = email.split('@')[1] || '';
  return env.allowedEmailDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

// UC-01 business rule: >= 10 chars with mixed character types
function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) throw badRequest('Password must be at least 10 characters');
  const types = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (types < 3) throw badRequest('Password must mix at least 3 of: lowercase, uppercase, numbers, symbols');
}

function normalizePhone(phone) {
  const p = String(phone || '').replace(/[\s-]/g, '');
  if (!/^\+?[0-9]{10,15}$/.test(p)) throw badRequest('Enter a valid phone number, e.g. +923001234567');
  return p;
}

async function issueSession(user, extra) {
  const refreshToken = randomToken(48);
  await RefreshToken.create({ user: user._id, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + env.refreshTokenDays * 864e5) });
  return { accessToken: signAccessToken(user, extra), refreshToken, expiresInMinutes: env.accessTokenMinutes, user: user.toSelf() };
}

// ---- UC-01 Register ----
router.post(
  '/register',
  ah(async (req, res) => {
    requireFields(req.body, ['name', 'email', 'phone', 'password']);
    const email = String(req.body.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Enter a valid email address');
    if (!emailDomainAllowed(email)) throw forbidden('UniRide is for verified university students only.'); // E1
    checkPassword(req.body.password);
    const phone = normalizePhone(req.body.phone);

    const existing = await User.findOne({ $or: [{ email }, { phoneHash: User.phoneHashOf(phone) }] });
    if (existing && (existing.emailVerified || String(existing.email) !== email)) {
      throw conflict('This email or phone is already registered. Please log in or reset your password.'); // E2
    }

    const user = existing || new User({ email });
    user.name = String(req.body.name).trim();
    user.setPhone(phone);
    user.passwordHash = await bcrypt.hash(req.body.password, 12); // NFR-S2
    if (req.body.gender) user.gender = req.body.gender;
    if (req.body.department) user.department = req.body.department;
    if (env.adminEmails.includes(email)) user.isAdmin = true;
    if (env.superAdminEmails.includes(email)) user.isAdmin = user.isSuperAdmin = true;
    await user.save();

    const devCodes = { email: await issueOtp(user, 'email'), phone: await issueOtp(user, 'phone') };
    await audit('auth.register', { actor: user._id, req });
    const session = await issueSession(user);
    res.status(201).json({ ...session, message: 'Account created. Enter the codes sent to your email and phone.', devCodes: devCodes.email ? devCodes : undefined });
  })
);

// ---- UC-01 steps 4–5: verify both codes ----
router.post(
  '/verify',
  requireAuth,
  ah(async (req, res) => {
    const user = req.user;
    const { emailCode, phoneCode } = req.body;
    if (!user.emailVerified) {
      if (!emailCode) throw badRequest('Email code is required');
      await verifyOtp(user, 'email', emailCode);
      user.emailVerified = true;
    }
    if (!user.phoneVerified) {
      if (!phoneCode) throw badRequest('Phone code is required');
      await verifyOtp(user, 'phone', phoneCode);
      user.phoneVerified = true;
    }
    await user.save();
    await audit('auth.verified', { actor: user._id, req });
    res.json({ user: user.toSelf(), message: 'Account verified' });
  })
);

// ---- UC-01 A2: resend (invalidates old code) ----
router.post(
  '/resend',
  requireAuth,
  ah(async (req, res) => {
    const channel = req.body.channel === 'phone' ? 'phone' : 'email';
    if (channel === 'email' && req.user.emailVerified) throw badRequest('Email already verified');
    if (channel === 'phone' && req.user.phoneVerified) throw badRequest('Phone already verified');
    const devCode = await issueOtp(req.user, channel);
    res.json({ message: `A new code was sent to your ${channel}`, devCode });
  })
);

// ---- UC-02 Log in ----
router.post(
  '/login',
  ah(async (req, res) => {
    requireFields(req.body, ['email', 'password']);
    const email = String(req.body.email).trim().toLowerCase();
    const user = await User.findOne({ email }).select('+passwordHash +phoneEnc');
    if (!user || user.status === 'deleted') throw unauthorized('Invalid email or password');
    if (user.status === 'banned') throw forbidden('This account has been banned');
    if (user.lockUntil && user.lockUntil > new Date()) {
      throw new ApiError(423, `Account locked after too many failed attempts. Try again after ${user.lockUntil.toLocaleTimeString()}`);
    }

    const ok = await bcrypt.compare(req.body.password, user.passwordHash);
    if (!ok) {
      user.failedLogins += 1;
      if (user.failedLogins >= MAX_FAILED_LOGINS) {
        user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60000);
        user.failedLogins = 0;
        await audit('auth.locked', { actor: user._id, req });
      }
      await user.save();
      await audit('auth.login_failed', { actor: user._id, req });
      throw unauthorized('Invalid email or password');
    }
    user.failedLogins = 0;
    user.lockUntil = undefined;
    await user.save();

    // Admin console sign-in always requires a second factor (NFR-S5)
    if (req.body.admin) {
      if (!user.isAdmin) throw forbidden('Not an admin account');
      const devCode = await issueOtp(user, 'admin_2fa');
      const tempToken = jwt.sign({ sub: String(user._id), purpose: '2fa' }, env.jwtSecret, { expiresIn: '10m' });
      return res.json({ requires2fa: true, tempToken, message: 'Enter the code sent to your email', devCode });
    }

    await audit('auth.login', { actor: user._id, req });
    res.json(await issueSession(user));
  })
);

router.post(
  '/admin/verify-2fa',
  ah(async (req, res) => {
    requireFields(req.body, ['tempToken', 'code']);
    let payload;
    try {
      payload = jwt.verify(req.body.tempToken, env.jwtSecret);
    } catch {
      throw unauthorized('Sign-in expired, start again');
    }
    if (payload.purpose !== '2fa') throw unauthorized();
    const user = await User.findById(payload.sub).select('+phoneEnc');
    if (!user?.isAdmin) throw forbidden();
    await verifyOtp(user, 'admin_2fa', req.body.code);
    await audit('auth.admin_login', { actor: user._id, req });
    res.json(await issueSession(user, { admin2fa: true }));
  })
);

// ---- Token refresh with rotation (NFR-S4) ----
router.post(
  '/refresh',
  ah(async (req, res) => {
    requireFields(req.body, ['refreshToken']);
    const stored = await RefreshToken.findOne({ tokenHash: sha256(req.body.refreshToken) });
    if (!stored || stored.revoked || stored.expiresAt < new Date()) throw unauthorized('Session expired, please log in again');
    const user = await User.findById(stored.user).select('+phoneEnc');
    if (!user || ['banned', 'deleted'].includes(user.status)) throw unauthorized('Session expired, please log in again');
    stored.revoked = true;
    await stored.save();
    res.json(await issueSession(user));
  })
);

router.post(
  '/logout',
  ah(async (req, res) => {
    if (req.body.refreshToken) await RefreshToken.updateOne({ tokenHash: sha256(req.body.refreshToken) }, { revoked: true });
    res.json({ ok: true });
  })
);

// Revoke every session of the current user
router.post(
  '/logout-all',
  requireAuth,
  ah(async (req, res) => {
    req.user.tokenVersion += 1;
    await req.user.save();
    await RefreshToken.updateMany({ user: req.user._id }, { revoked: true });
    await audit('auth.logout_all', { actor: req.user._id, req });
    res.json({ ok: true });
  })
);

// ---- Password reset ----
router.post(
  '/forgot-password',
  ah(async (req, res) => {
    requireFields(req.body, ['email']);
    const user = await User.findOne({ email: String(req.body.email).trim().toLowerCase(), status: { $ne: 'deleted' } });
    let devCode;
    if (user) devCode = await issueOtp(user, 'password_reset');
    res.json({ message: 'If that account exists, a reset code was sent to the email', devCode });
  })
);

router.post(
  '/reset-password',
  ah(async (req, res) => {
    requireFields(req.body, ['email', 'code', 'newPassword']);
    const user = await User.findOne({ email: String(req.body.email).trim().toLowerCase() }).select('+passwordHash');
    if (!user) throw badRequest('Invalid code');
    checkPassword(req.body.newPassword);
    await verifyOtp(user, 'password_reset', req.body.code);
    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    user.tokenVersion += 1;
    user.lockUntil = undefined;
    await user.save();
    await RefreshToken.updateMany({ user: user._id }, { revoked: true });
    await audit('auth.password_reset', { actor: user._id, req });
    res.json({ message: 'Password updated. Please log in.' });
  })
);

module.exports = router;
module.exports.checkPassword = checkPassword;
