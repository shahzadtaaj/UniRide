const mongoose = require('mongoose');

const placeSchema = new mongoose.Schema(
  {
    address: { type: String, required: true },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], required: true },
    },
  },
  { _id: false }
);

/**
 * A rider's request to join an offer.
 * pending -> accepted -> boarded -> completed
 * alternate end states: declined, expired, cancelled, no_show
 */
const rideRequestSchema = new mongoose.Schema(
  {
    offer: { type: mongoose.Schema.Types.ObjectId, ref: 'RideOffer', required: true, index: true },
    rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    pickup: { type: placeSchema, required: true },
    dropoff: { type: placeSchema, required: true },
    pickupAlongKm: Number,
    detourKm: Number,
    riderDistanceKm: { type: Number, required: true },

    fareQuote: { type: Number, required: true },
    fareLocked: Number, // set on acceptance, never changes afterwards (FR-4.4)
    seats: { type: Number, default: 1, min: 1, max: 1 },
    message: { type: String, maxlength: 300 },

    status: {
      type: String,
      enum: ['pending', 'accepted', 'boarded', 'completed', 'declined', 'expired', 'cancelled', 'no_show'],
      default: 'pending',
      index: true,
    },
    expiresAt: Date,
    respondedAt: Date,
    declineReason: String,
    cancelReason: String,
    cancelledBy: { type: String, enum: ['rider', 'driver', 'system'] },
    lateCancellation: { type: Boolean, default: false },
    boardedAt: Date,
    droppedAt: Date,
  },
  { timestamps: true }
);

rideRequestSchema.index({ status: 1, expiresAt: 1 });

rideRequestSchema.statics.ACTIVE = ['pending', 'accepted', 'boarded'];

module.exports = mongoose.model('RideRequest', rideRequestSchema);
