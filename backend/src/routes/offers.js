const router = require('express').Router();
const { randomUUID } = require('crypto');
const env = require('../config/env');
const { RideOffer, RideRequest, RideAlert } = require('../models');
const { ah, badRequest, conflict, forbidden, notFound } = require('../utils/http');
const { requireAuth, requireVerified, requireActive, requireDriver } = require('../middleware/auth');
const { point, isValidLngLat, locateOnLine } = require('../utils/geo');
const maps = require('../services/maps');
const fare = require('../services/fare');
const { notifyUser } = require('../services/notify');
const { recordLateCancellation } = require('../services/moderation');
const { serializeRequest, notifyRiders, expireShareLinksAfterTrip } = require('../services/trips');

router.use(requireAuth, requireVerified);

function parsePlace(p, label) {
  if (!p || !p.address || !isValidLngLat(p.lng, p.lat)) throw badRequest(`${label} needs address, lng and lat`);
  return { address: String(p.address).slice(0, 300), location: point(p.lng, p.lat) };
}

async function buildRoute(origin, destination) {
  const route = await maps.getRoute(origin.location.coordinates, destination.location.coordinates);
  return {
    route: { type: 'LineString', coordinates: route.coordinates },
    routeSource: route.source,
    distanceKm: Math.round(route.distanceKm * 10) / 10,
    durationMin: Math.round(route.durationMin),
  };
}

// UC-03 step 2–3: preview route, duration and per-km fare cap before posting
router.post(
  '/preview',
  requireDriver,
  ah(async (req, res) => {
    const origin = parsePlace(req.body.origin, 'origin');
    const destination = parsePlace(req.body.destination, 'destination');
    const r = await buildRoute(origin, destination);
    res.json({
      ...r,
      route: r.route.coordinates,
      perKmRate: env.fare.perKmRate,
      costCap: fare.costCapFor(r.distanceKm),
      currency: env.fare.currency,
      estimated: r.routeSource === 'straight_line',
    });
  })
);

async function hasOverlap(driverId, departure, durationMin, excludeId) {
  const padMs = Math.max(30, durationMin) * 60000;
  return RideOffer.exists({
    driver: driverId,
    _id: { $ne: excludeId },
    status: { $in: ['open', 'in_progress'] },
    departureTime: { $gt: new Date(departure.getTime() - padMs), $lt: new Date(departure.getTime() + padMs) },
  });
}

// UC-03 Post ride offer (FR-3.1, FR-2.6 recurring)
router.post(
  '/',
  requireActive,
  requireDriver,
  ah(async (req, res) => {
    const origin = parsePlace(req.body.origin, 'origin');
    const destination = parsePlace(req.body.destination, 'destination');
    const departure = new Date(req.body.departureTime);
    if (Number.isNaN(departure.getTime())) throw badRequest('departureTime is invalid');
    if (departure < new Date()) throw badRequest('Departure time is in the past'); // E2
    if (departure > new Date(Date.now() + 60 * 864e5)) throw badRequest('Departure must be within the next 60 days');

    const maxSeats = req.user.driver?.vehicle?.seats || 6;
    const seats = Number(req.body.seats);
    if (!Number.isInteger(seats) || seats < 1 || seats > Math.min(6, maxSeats)) throw badRequest(`Seats must be between 1 and ${Math.min(6, maxSeats)}`);

    const r = await buildRoute(origin, destination);
    const prefs = req.body.preferences || {};
    const base = {
      driver: req.user._id,
      driverGender: req.user.gender,
      origin,
      destination,
      ...r,
      seatsTotal: seats,
      seatsAvailable: seats,
      perKmRate: env.fare.perKmRate,
      costCap: fare.costCapFor(r.distanceKm),
      currency: env.fare.currency,
      preferences: { sameGenderOnly: !!prefs.sameGenderOnly, noSmoking: prefs.noSmoking !== false, luggage: !!prefs.luggage, notes: prefs.notes },
    };

    // A1 recurring: same time on selected weekdays (0 = Sunday) for N weeks
    const days = Array.isArray(req.body.recurringDays) ? [...new Set(req.body.recurringDays.map(Number))].filter((d) => d >= 0 && d <= 6) : [];
    const departures = [];
    if (days.length) {
      const weeks = Math.min(Math.max(Number(req.body.weeks) || 4, 1), 8);
      for (let i = 0; i < weeks * 7; i++) {
        const d = new Date(departure.getTime() + i * 864e5);
        if (days.includes(d.getDay())) departures.push(d);
      }
    } else {
      departures.push(departure);
    }

    const created = [];
    const skipped = [];
    const seriesId = departures.length > 1 ? randomUUID() : undefined;
    for (const dep of departures) {
      if (await hasOverlap(req.user._id, dep, r.durationMin)) {
        skipped.push(dep);
        continue;
      }
      created.push(await RideOffer.create({ ...base, departureTime: dep, seriesId }));
    }
    if (!created.length) throw conflict('You already have an active ride offer at this time'); // E3

    created.forEach((o) => notifyMatchingAlerts(o).catch((e) => console.warn('[alerts]', e.message)));
    res.status(201).json({
      offers: created.map((o) => o.summary()),
      route: r.route.coordinates,
      skipped,
      message: created.length > 1 ? `${created.length} rides created${skipped.length ? `, ${skipped.length} skipped (overlap)` : ''}` : 'Ride offer posted',
    });
  })
);

// UC-04 A1: tell riders who asked to be notified
async function notifyMatchingAlerts(offer) {
  const alerts = await RideAlert.find({ notified: false, windowStart: { $lte: offer.departureTime }, windowEnd: { $gte: offer.departureTime }, rider: { $ne: offer.driver } });
  for (const a of alerts) {
    const p = locateOnLine(a.pickup.coordinates, offer.route.coordinates);
    const d = locateOnLine(a.dropoff.coordinates, offer.route.coordinates);
    if (p.distKm <= env.matching.detourKm && d.distKm <= env.matching.detourKm && (offer.route.coordinates.length <= 2 || d.alongKm > p.alongKm)) {
      a.notified = true;
      await a.save();
      await notifyUser(a.rider, 'ride_alert', 'A ride matching your route is available', `${offer.origin.address} → ${offer.destination.address}`, { offerId: String(offer._id) });
    }
  }
}

// Driver's own offers
router.get(
  '/mine',
  requireDriver,
  ah(async (req, res) => {
    const scope = req.query.scope === 'past' ? 'past' : 'upcoming';
    const filter = { driver: req.user._id };
    if (scope === 'upcoming') filter.status = { $in: ['open', 'in_progress'] };
    else filter.status = { $in: ['completed', 'cancelled'] };
    const offers = await RideOffer.find(filter).sort({ departureTime: scope === 'upcoming' ? 1 : -1 }).limit(100);
    const counts = await RideRequest.aggregate([
      { $match: { offer: { $in: offers.map((o) => o._id) } } },
      { $group: { _id: { offer: '$offer', status: '$status' }, n: { $sum: 1 } } },
    ]);
    const byOffer = {};
    for (const c of counts) (byOffer[c._id.offer] ||= {})[c._id.status] = c.n;
    res.json({ offers: offers.map((o) => ({ ...o.summary(), requestCounts: byOffer[o._id] || {} })) });
  })
);

// Offer details. Driver gets all requests; confirmed riders see co-riders' public profiles.
router.get(
  '/:id',
  ah(async (req, res) => {
    const offer = await RideOffer.findById(req.params.id).populate('driver');
    if (!offer) throw notFound('Ride not found');
    const isDriver = String(offer.driver._id) === String(req.user._id);
    const requests = await RideRequest.find({ offer: offer._id }).populate('rider').sort({ createdAt: 1 });
    const myRequest = requests.find((r) => String(r.rider._id) === String(req.user._id));
    const confirmed = myRequest && ['accepted', 'boarded', 'completed'].includes(myRequest.status);

    res.json({
      offer: { ...offer.summary(), route: offer.route.coordinates, lastLocation: isDriver || confirmed ? offer.lastLocation?.coordinates : undefined },
      driver: offer.driver.toPublic(),
      isDriver,
      myRequest: myRequest ? serializeRequest(myRequest, req.user._id) : null,
      requests: isDriver
        ? requests.map((r) => serializeRequest(r, req.user._id))
        : confirmed
          ? requests.filter((r) => ['accepted', 'boarded', 'completed'].includes(r.status)).map((r) => ({ id: r._id, rider: r.rider.toPublic(), status: r.status }))
          : undefined,
    });
  })
);

// UC-13 driver cancels the whole offer (or series)
router.post(
  '/:id/cancel',
  ah(async (req, res) => {
    const offer = await RideOffer.findById(req.params.id);
    if (!offer) throw notFound('Ride not found');
    if (String(offer.driver) !== String(req.user._id)) throw forbidden();
    if (offer.status !== 'open') throw badRequest('Only rides that have not started can be cancelled');

    const targets = req.body.series && offer.seriesId ? await RideOffer.find({ seriesId: offer.seriesId, status: 'open', departureTime: { $gte: offer.departureTime } }) : [offer];
    let late = false;
    for (const o of targets) {
      const confirmed = await RideRequest.countDocuments({ offer: o._id, status: 'accepted' });
      if (confirmed && o.departureTime - Date.now() < 30 * 60000) late = true;
      o.status = 'cancelled';
      o.cancelReason = req.body.reason || 'Cancelled by driver';
      await o.save();
      await notifyRiders(o, 'ride_cancelled', 'Your ride was cancelled', `The driver cancelled the ride at ${o.departureTime.toLocaleString()}. Reason: ${o.cancelReason}`, ['accepted', 'pending']);
      await RideRequest.updateMany(
        { offer: o._id, status: { $in: ['pending', 'accepted'] } },
        { status: 'cancelled', cancelledBy: 'driver', cancelReason: o.cancelReason, lateCancellation: late }
      );
      await expireShareLinksAfterTrip(o._id);
    }
    if (late) await recordLateCancellation(req.user._id);
    res.json({ cancelled: targets.length, lateCancellation: late });
  })
);

module.exports = router;
