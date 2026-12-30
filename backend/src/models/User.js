const mongoose = require('mongoose');
const { encryptText, decryptText, hmac } = require('../utils/crypto');

const emergencyContactSchema = new mongoose.Schema(
  { name: { type: String, required: true, trim: true }, phone: { type: String, required: true, trim: true }, relation: String },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    emailVerified: { type: Boolean, default: false },

    // Phone is encrypted at rest (NFR-S3); phoneHash enforces uniqueness / lookup.
    phoneEnc: { type: String, select: false },
    phoneHash: { type: String, unique: true, sparse: true },
    phoneVerified: { type: Boolean, default: false },

    passwordHash: { type: String, required: true, select: false },

    gender: { type: String, enum: ['male', 'female', 'other', 'undisclosed'], default: 'undisclosed' },
    sameGenderOnly: { type: Boolean, default: false },
    department: { type: String, trim: true },
    studentId: { type: String, trim: true },
    studentIdDoc: { type: String, select: false }, // encrypted file name
    photoUrl: String,

    isRider: { type: Boolean, default: true },
    driverStatus: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' },
    driverRejectReason: String,
    driver: {
      licenceNumber: String,
      licenceDoc: { type: String, select: false }, // encrypted file name
      vehicle: {
        make: String,
        model: String,
        color: String,
        plate: String,
        seats: { type: Number, min: 1, max: 6 },
        photoUrl: String,
      },
    },

    emergencyContacts: { type: [emergencyContactSchema], validate: [(v) => v.length <= 3, 'Maximum 3 emergency contacts'] },

    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    lateCancellations: [Date],
    noShows: { type: Number, default: 0 },
    tripsCompleted: { type: Number, default: 0 },

    isAdmin: { type: Boolean, default: false },
    isSuperAdmin: { type: Boolean, default: false },
    status: { type: String, enum: ['active', 'suspended', 'banned', 'deleted'], default: 'active' },
    suspendedUntil: Date,
    warnings: { type: Number, default: 0 },

    failedLogins: { type: Number, default: 0 },
    lockUntil: Date,
    otpLockUntil: Date,
    tokenVersion: { type: Number, default: 0 }, // bump to revoke all tokens
    pushToken: String,
  },
  { timestamps: true }
);

userSchema.virtual('verified').get(function () {
  return this.emailVerified && this.phoneVerified;
});

userSchema.methods.setPhone = function (phone) {
  const normalized = String(phone).replace(/[\s-]/g, '');
  this.phoneEnc = encryptText(normalized);
  this.phoneHash = hmac(normalized);
};

userSchema.methods.getPhone = function () {
  try {
    return this.phoneEnc ? decryptText(this.phoneEnc) : null;
  } catch {
    return null;
  }
};

userSchema.statics.phoneHashOf = (phone) => hmac(String(phone).replace(/[\s-]/g, ''));

userSchema.methods.isDriver = function () {
  return this.driverStatus === 'approved';
};

userSchema.methods.isSuspended = function () {
  if (this.status === 'banned' || this.status === 'deleted') return true;
  return this.status === 'suspended' && (!this.suspendedUntil || this.suspendedUntil > new Date());
};

// Public profile visible to other students (no phone, documents or exact home location — NFR-S7)
userSchema.methods.toPublic = function () {
  return {
    id: this._id,
    name: this.name,
    gender: this.gender,
    department: this.department,
    photoUrl: this.photoUrl,
    ratingAvg: Math.round(this.ratingAvg * 10) / 10,
    ratingCount: this.ratingCount,
    tripsCompleted: this.tripsCompleted,
    noShows: this.noShows,
    verified: this.emailVerified && this.phoneVerified,
    isDriver: this.driverStatus === 'approved',
    vehicle: this.driverStatus === 'approved' ? this.driver?.vehicle : undefined,
    memberSince: this.createdAt,
  };
};

// Full profile for the account owner
userSchema.methods.toSelf = function () {
  return {
    ...this.toPublic(),
    email: this.email,
    phone: this.getPhone(),
    emailVerified: this.emailVerified,
    phoneVerified: this.phoneVerified,
    sameGenderOnly: this.sameGenderOnly,
    studentId: this.studentId,
    isRider: this.isRider,
    isAdmin: this.isAdmin,
    isSuperAdmin: this.isSuperAdmin,
    driverStatus: this.driverStatus,
    driverRejectReason: this.driverRejectReason,
    driver: this.driver ? { licenceNumber: this.driver.licenceNumber, vehicle: this.driver.vehicle } : undefined,
    emergencyContacts: this.emergencyContacts,
    status: this.status,
    suspendedUntil: this.suspendedUntil,
    warnings: this.warnings,
    lateCancellations30d: (this.lateCancellations || []).filter((d) => d > Date.now() - 30 * 864e5).length,
  };
};

module.exports = mongoose.model('User', userSchema);
