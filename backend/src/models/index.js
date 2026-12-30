const mongoose = require('mongoose');
const { Schema } = mongoose;
const ObjectId = Schema.Types.ObjectId;

const User = require('./User');
const OtpCode = require('./OtpCode');
const RefreshToken = require('./RefreshToken');
const RideOffer = require('./RideOffer');
const RideRequest = require('./RideRequest');

// ---- Ratings (FR-5.4) ----
const Rating = mongoose.model(
  'Rating',
  new Schema(
    {
      offer: { type: ObjectId, ref: 'RideOffer', required: true },
      from: { type: ObjectId, ref: 'User', required: true },
      to: { type: ObjectId, ref: 'User', required: true, index: true },
      stars: { type: Number, required: true, min: 1, max: 5 },
      comment: { type: String, maxlength: 500 },
      lowRatingReason: String,
    },
    { timestamps: true }
  ).index({ offer: 1, from: 1, to: 1 }, { unique: true })
);

// ---- Reports & blocks (FR-5.5) ----
const Report = mongoose.model(
  'Report',
  new Schema(
    {
      reporter: { type: ObjectId, ref: 'User', required: true },
      reported: { type: ObjectId, ref: 'User', required: true, index: true },
      offer: { type: ObjectId, ref: 'RideOffer' },
      category: { type: String, enum: ['harassment', 'unsafe_driving', 'no_show', 'fake_profile', 'other'], required: true },
      details: { type: String, maxlength: 2000 },
      status: { type: String, enum: ['open', 'actioned', 'dismissed'], default: 'open', index: true },
      action: { type: String, enum: ['warn', 'suspend', 'ban', 'dismiss'] },
      adminNote: String,
      handledBy: { type: ObjectId, ref: 'User' },
      handledAt: Date,
    },
    { timestamps: true }
  )
);

const Block = mongoose.model(
  'Block',
  new Schema(
    { blocker: { type: ObjectId, ref: 'User', required: true }, blocked: { type: ObjectId, ref: 'User', required: true } },
    { timestamps: true }
  ).index({ blocker: 1, blocked: 1 }, { unique: true })
);

// ---- SOS incidents (FR-5.2) — never silently discarded ----
const SosIncident = mongoose.model(
  'SosIncident',
  new Schema(
    {
      user: { type: ObjectId, ref: 'User', required: true },
      offer: { type: ObjectId, ref: 'RideOffer' },
      status: { type: String, enum: ['active', 'resolved', 'false_alarm'], default: 'active', index: true },
      locations: [{ coordinates: [Number], at: { type: Date, default: Date.now }, _id: false }],
      notifiedContacts: Number,
      resolvedBy: { type: ObjectId, ref: 'User' },
      resolvedAt: Date,
      note: String,
    },
    { timestamps: true }
  )
);

// ---- Live trip share links (FR-5.1, NFR-S9) ----
const ShareLink = mongoose.model(
  'ShareLink',
  new Schema(
    {
      tokenHash: { type: String, required: true, unique: true },
      offer: { type: ObjectId, ref: 'RideOffer', required: true, index: true },
      createdBy: { type: ObjectId, ref: 'User', required: true },
      recipientName: String,
      expiresAt: { type: Date, required: true },
      revoked: { type: Boolean, default: false },
    },
    { timestamps: true }
  )
);

// ---- GPS trace, auto-deleted after 90 days by a TTL index (NFR-PR1) ----
const LocationPoint = mongoose.model(
  'LocationPoint',
  new Schema({
    offer: { type: ObjectId, ref: 'RideOffer', required: true, index: true },
    user: { type: ObjectId, ref: 'User', required: true },
    location: { type: { type: String, enum: ['Point'], default: 'Point' }, coordinates: [Number] },
    speed: Number,
    heading: Number,
    at: { type: Date, default: Date.now },
  }).index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 3600 })
);

// ---- In-app chat between driver and accepted riders ----
const Message = mongoose.model(
  'Message',
  new Schema(
    {
      offer: { type: ObjectId, ref: 'RideOffer', required: true, index: true },
      from: { type: ObjectId, ref: 'User', required: true },
      text: { type: String, required: true, maxlength: 1000 },
    },
    { timestamps: true }
  )
);

// ---- In-app notifications (FR-3.5) ----
const Notification = mongoose.model(
  'Notification',
  new Schema(
    {
      user: { type: ObjectId, ref: 'User', required: true, index: true },
      type: { type: String, required: true },
      title: String,
      body: String,
      data: Schema.Types.Mixed,
      read: { type: Boolean, default: false },
    },
    { timestamps: true }
  ).index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 })
);

// ---- "Notify me when a ride appears" (UC-04 A1) ----
const RideAlert = mongoose.model(
  'RideAlert',
  new Schema(
    {
      rider: { type: ObjectId, ref: 'User', required: true, index: true },
      pickup: { address: String, coordinates: [Number] },
      dropoff: { address: String, coordinates: [Number] },
      windowStart: { type: Date, required: true },
      windowEnd: { type: Date, required: true },
      notified: { type: Boolean, default: false },
    },
    { timestamps: true }
  ).index({ windowEnd: 1 }, { expireAfterSeconds: 0 })
);

// ---- Immutable audit log (NFR-S10) ----
const auditSchema = new Schema(
  {
    actor: { type: ObjectId, ref: 'User' },
    action: { type: String, required: true, index: true },
    target: { type: ObjectId },
    targetType: String,
    meta: Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
const immutable = function () {
  throw new Error('Audit log entries are immutable');
};
['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'].forEach((op) =>
  auditSchema.pre(op, immutable)
);
const AuditLog = mongoose.model('AuditLog', auditSchema);

module.exports = {
  User, OtpCode, RefreshToken, RideOffer, RideRequest, Rating, Report, Block, SosIncident,
  ShareLink, LocationPoint, Message, Notification, RideAlert, AuditLog,
};
