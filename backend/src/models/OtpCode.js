const mongoose = require('mongoose');

// One-time codes for email / SMS verification, admin 2FA and password reset.
const otpSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: { type: String, enum: ['email', 'phone', 'admin_2fa', 'password_reset'], required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    used: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// MongoDB removes expired codes automatically (1 hour after expiry, kept briefly for lockout checks)
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });

module.exports = mongoose.model('OtpCode', otpSchema);
