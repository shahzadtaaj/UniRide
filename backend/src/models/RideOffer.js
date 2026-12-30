const mongoose = require('mongoose');

const placeSchema = new mongoose.Schema(
  {
    address: { type: String, required: true },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },
  },
  { _id: false }
);

/**
 * A driver-posted trip. While the trip is running this document is also the "Trip"
 * (status in_progress -> completed). Glossary: Open -> In Progress -> Completed / Cancelled.
 */
const rideOfferSchema = new mongoose.Schema(
  {
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    driverGender: String, // denormalised for gender-preference filtering

    origin: { type: placeSchema, required: true },
    destination: { type: placeSchema, required: true },
    departureTime: { type: Date, required: true, index: true },

    route: {
      type: { type: String, enum: ['LineString'], default: 'LineString' },
      coordinates: { type: [[Number]], required: true },
    },
    routeSource: { type: String, enum: ['google', 'osrm', 'straight_line'], default: 'google' },
    distanceKm: { type: Number, required: true },
    durationMin: { type: Number, required: true },

    seatsTotal: { type: Number, required: true, min: 1, max: 6 },
    seatsAvailable: { type: Number, required: true, min: 0, max: 6 },

    perKmRate: { type: Number, required: true },
    costCap: { type: Number, required: true }, // total fares may never exceed this (cost-sharing, C-3)
    currency: { type: String, default: 'PKR' },

    preferences: {
      sameGenderOnly: { type: Boolean, default: false },
      noSmoking: { type: Boolean, default: true },
      luggage: { type: Boolean, default: false },
      notes: { type: String, maxlength: 300 },
    },

    status: { type: String, enum: ['open', 'in_progress', 'completed', 'cancelled'], default: 'open', index: true },
    cancelReason: String,
    seriesId: { type: String, index: true },

    startedAt: Date,
    completedAt: Date,
    lastLocation: {
      type: { type: String, enum: ['Point'] },
      coordinates: [Number],
    },
    lastLocationAt: Date,
    offRouteSince: Date,
    deviationAlertedAt: Date,
  },
  { timestamps: true }
);

// 2dsphere on the route powers "route passes within X km of my pickup" ($near).
rideOfferSchema.index({ route: '2dsphere' });
rideOfferSchema.index({ status: 1, departureTime: 1 });

rideOfferSchema.methods.summary = function () {
  return {
    id: this._id,
    origin: this.origin,
    destination: this.destination,
    departureTime: this.departureTime,
    distanceKm: this.distanceKm,
    durationMin: this.durationMin,
    seatsTotal: this.seatsTotal,
    seatsAvailable: this.seatsAvailable,
    perKmRate: this.perKmRate,
    costCap: this.costCap,
    currency: this.currency,
    preferences: this.preferences,
    status: this.status,
    seriesId: this.seriesId,
    routeSource: this.routeSource,
    startedAt: this.startedAt,
    completedAt: this.completedAt,
  };
};

module.exports = mongoose.model('RideOffer', rideOfferSchema);
