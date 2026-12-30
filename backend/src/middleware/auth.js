const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User } = require('../models');
const { unauthorized, forbidden, ah } = require('../utils/http');

function signAccessToken(user, extra = {}) {
  return jwt.sign({ sub: String(user._id), tv: user.tokenVersion, adm: !!extra.admin2fa }, env.jwtSecret, {
    expiresIn: `${env.accessTokenMinutes}m`,
  });
}

async function userFromToken(token) {
  const payload = jwt.verify(token, env.jwtSecret);
  const user = await User.findById(payload.sub).select('+phoneEnc');
  if (!user || user.tokenVersion !== payload.tv) throw unauthorized('Session expired, please log in again');
  return { user, payload };
}

/** Requires a valid access token. Sets req.user. */
const requireAuth = ah(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw unauthorized();
  let result;
  try {
    result = await userFromToken(token);
  } catch (e) {
    throw unauthorized(e.status ? e.message : 'Invalid or expired token');
  }
  const { user, payload } = result;
  if (user.status === 'banned' || user.status === 'deleted') throw forbidden('This account is no longer active');
  if (user.status === 'suspended' && user.suspendedUntil && user.suspendedUntil <= new Date()) {
    user.status = 'active';
    user.suspendedUntil = undefined;
    await user.save();
  }
  req.user = user;
  req.tokenPayload = payload;
  next();
});

/** Account must have verified email + phone (UC-01). */
const requireVerified = (req, res, next) => {
  if (!req.user.emailVerified || !req.user.phoneVerified) return next(forbidden('Please verify your email and phone number first'));
  next();
};

/** Blocks suspended users from creating rides / requests (they may still read & use SOS). */
const requireActive = (req, res, next) => {
  if (req.user.isSuspended()) {
    const until = req.user.suspendedUntil ? ` until ${req.user.suspendedUntil.toISOString()}` : '';
    return next(forbidden(`Your account is suspended${until}`));
  }
  next();
};

const requireDriver = (req, res, next) => {
  if (!req.user.isDriver()) return next(forbidden('Only approved drivers can do this'));
  next();
};

/** Admin + completed 2FA in this session (UC-14 precondition, NFR-S5). */
const requireAdmin = (req, res, next) => {
  if (!req.user.isAdmin) return next(forbidden('Admin only'));
  if (!req.tokenPayload.adm) return next(forbidden('Admin two-factor authentication required'));
  next();
};

const requireSuperAdmin = (req, res, next) => {
  if (!req.user.isSuperAdmin) return next(forbidden('Super admin only'));
  next();
};

module.exports = { signAccessToken, userFromToken, requireAuth, requireVerified, requireActive, requireDriver, requireAdmin, requireSuperAdmin };
