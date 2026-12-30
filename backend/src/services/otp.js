const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { OtpCode } = require('../models');
const { randomCode } = require('../utils/crypto');
const { badRequest, ApiError } = require('../utils/http');
const { sendEmail, sendSms, providers } = require('./notify');

const VALID_MINUTES = 15; // FR-1.2
const MAX_ATTEMPTS = 5; // UC-01 E3
const LOCK_MINUTES = 15;

/** Create a code (invalidating older ones for the same purpose) and deliver it. */
async function issueOtp(user, purpose) {
  await OtpCode.updateMany({ user: user._id, purpose, used: false }, { used: true });
  const code = randomCode(6);
  await OtpCode.create({ user: user._id, purpose, codeHash: await bcrypt.hash(code, 8), expiresAt: new Date(Date.now() + VALID_MINUTES * 60000) });

  const text = `Your UniRide (${env.university.shortName}) verification code is ${code}. It expires in ${VALID_MINUTES} minutes. Never share this code.`;
  if (purpose === 'phone') {
    await sendSms(user.getPhone(), text);
  } else {
    const subject = { email: 'Verify your UniRide account', admin_2fa: 'UniRide admin sign-in code', password_reset: 'Reset your UniRide password' }[purpose];
    await sendEmail(user.email, subject, text);
  }

  // When no provider is configured (local development) return the code so the app can be tested.
  const delivered = purpose === 'phone' ? providers.sms : providers.email;
  return !delivered && !env.isProd ? code : undefined;
}

async function verifyOtp(user, purpose, code) {
  if (user.otpLockUntil && user.otpLockUntil > new Date()) {
    throw new ApiError(429, `Too many wrong codes. Try again after ${user.otpLockUntil.toLocaleTimeString()}`);
  }
  const otp = await OtpCode.findOne({ user: user._id, purpose, used: false }).sort({ createdAt: -1 });
  if (!otp || otp.expiresAt < new Date()) throw badRequest('Code expired. Please request a new one');

  const ok = await bcrypt.compare(String(code || '').trim(), otp.codeHash);
  if (!ok) {
    otp.attempts += 1;
    await otp.save();
    if (otp.attempts >= MAX_ATTEMPTS) {
      otp.used = true;
      await otp.save();
      user.otpLockUntil = new Date(Date.now() + LOCK_MINUTES * 60000);
      await user.save();
      throw new ApiError(429, `Too many wrong codes. Verification is locked for ${LOCK_MINUTES} minutes`);
    }
    throw badRequest(`Incorrect code (${MAX_ATTEMPTS - otp.attempts} attempts left)`);
  }
  otp.used = true;
  await otp.save();
  return true;
}

module.exports = { issueOtp, verifyOtp };
