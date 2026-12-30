/**
 * Route-overlap matching (FR-2.1 – FR-2.5, UC-04).
 *
 * 1. MongoDB $near on the offer's route LineString (2dsphere) finds open offers whose route
 *    passes within `detourKm` of the rider's pickup, within the departure time window.
 * 2. For each candidate we project pickup and drop-off onto the route polyline and keep it only if
 *    the drop-off is also within `detourKm` and comes after the pickup in the direction of travel.
 * 3. Exclusions: full offers, own offers, blocked users (either direction), gender preferences.
 * 4. Ranking: weighted score of detour, time difference, driver rating and price.
 */
const env = require('../config/env');
const { RideOffer, RideRequest, Block, User } = require('../models');
const { locateOnLine, haversineKm } = require('../utils/geo');
const { STRAIGHT_LINE_FACTOR } = require('./maps');
const fare = require('./fare');

async function blockedIds(userId) {
  const blocks = await Block.find({ $or: [{ blocker: userId }, { blocked: userId }] }).lean();
  return blocks.map((b) => (String(b.blocker) === String(userId) ? b.blocked : b.blocker));
}

function genderAllowed(rider, offer) {
  const riderWantsSame = rider.sameGenderOnly;
  const driverWantsSame = offer.preferences?.sameGenderOnly;
  if (!riderWantsSame && !driverWantsSame) return true;
  if (!rider.gender || rider.gender === 'undisclosed' || !offer.driverGender || offer.driverGender === 'undisclosed') return false;
  return rider.gender === offer.driverGender;
}

/** Geometry + fare for a rider on a specific offer. Returns null if the offer doesn't fit the route. */
function evaluateOffer(offer, pickup, dropoff, detourKm, lockedFares = []) {
  const line = offer.route.coordinates;
  const p = locateOnLine(pickup, line);
  const d = locateOnLine(dropoff, line);
  if (p.distKm > detourKm || d.distKm > detourKm) return null;

  let riderDistanceKm;
  if (offer.routeSource === 'straight_line' || line.length <= 2) {
    riderDistanceKm = haversineKm(pickup, dropoff) * STRAIGHT_LINE_FACTOR;
  } else {
    if (d.alongKm <= p.alongKm) return null; // drop-off is behind pickup -> wrong direction
    riderDistanceKm = d.alongKm - p.alongKm;
  }
  if (riderDistanceKm < 0.3) return null;
  riderDistanceKm = Math.round(riderDistanceKm * 10) / 10; // the stored distance is what the fare is locked on

  // detour = driver leaves the route to the pickup and back, and again for the drop-off
  const detour = 2 * (p.distKm + d.distKm);
  const pickupEtaMin = offer.distanceKm > 0 ? (p.alongKm / offer.distanceKm) * offer.durationMin : 0;
  const q = fare.quote(offer, riderDistanceKm, lockedFares);
  return {
    detourKm: Math.round(detour * 10) / 10,
    pickupDistanceFromRouteKm: Math.round(p.distKm * 100) / 100,
    pickupAlongKm: p.alongKm,
    riderDistanceKm,
    pickupEta: new Date(new Date(offer.departureTime).getTime() + pickupEtaMin * 60000),
    fare: q.fare,
    currency: q.currency,
    fareBreakdown: q.breakdown,
  };
}

async function lockedFaresFor(offerId) {
  const accepted = await RideRequest.find({ offer: offerId, status: { $in: ['accepted', 'boarded', 'completed'] } }).select('fareLocked').lean();
  return accepted.map((r) => r.fareLocked || 0);
}

async function search(rider, { pickup, dropoff, time, windowMinutes, detourKm }) {
  const detour = Number(detourKm) || env.matching.detourKm;
  const window = Number(windowMinutes) || env.matching.windowMinutes;
  const t = time ? new Date(time) : new Date();
  const from = new Date(Math.max(Date.now(), t.getTime() - window * 60000));
  const to = new Date(t.getTime() + window * 60000);

  const excluded = await blockedIds(rider._id);
  excluded.push(rider._id);

  const candidates = await RideOffer.find({
    status: 'open',
    seatsAvailable: { $gte: 1 },
    departureTime: { $gte: from, $lte: to },
    driver: { $nin: excluded },
    route: { $near: { $geometry: { type: 'Point', coordinates: pickup }, $maxDistance: detour * 1000 } },
  })
    .limit(100)
    .lean();

  const alreadyRequested = new Set(
    (await RideRequest.find({ rider: rider._id, offer: { $in: candidates.map((c) => c._id) }, status: { $in: RideRequest.ACTIVE } }).select('offer').lean()).map((r) =>
      String(r.offer)
    )
  );

  const drivers = await User.find({ _id: { $in: candidates.map((c) => c.driver) }, status: 'active' });
  const driverMap = new Map(drivers.map((d) => [String(d._id), d]));

  const results = [];
  for (const offer of candidates) {
    const driver = driverMap.get(String(offer.driver));
    if (!driver || !driver.isDriver()) continue;
    if (!genderAllowed(rider, offer)) continue;
    const ev = evaluateOffer(offer, pickup, dropoff, detour, await lockedFaresFor(offer._id));
    if (!ev) continue;
    const timeDiffMin = Math.abs(new Date(offer.departureTime) - t) / 60000;
    results.push({
      offer: {
        id: offer._id,
        origin: { address: offer.origin.address },
        destination: { address: offer.destination.address },
        departureTime: offer.departureTime,
        durationMin: offer.durationMin,
        distanceKm: offer.distanceKm,
        seatsAvailable: offer.seatsAvailable,
        seatsTotal: offer.seatsTotal,
        preferences: offer.preferences,
        route: offer.route.coordinates,
      },
      driver: driver.toPublic(),
      ...ev,
      timeDiffMin: Math.round(timeDiffMin),
      alreadyRequested: alreadyRequested.has(String(offer._id)),
    });
  }

  // lower score = better match
  const maxFare = Math.max(1, ...results.map((r) => r.fare));
  for (const r of results) {
    const ratingPenalty = r.driver.ratingCount ? (5 - r.driver.ratingAvg) / 4 : 0.5;
    r.score =
      0.35 * (r.detourKm / (2 * detour * 2)) + 0.3 * (r.timeDiffMin / window) + 0.2 * ratingPenalty + 0.15 * (r.fare / maxFare);
    r.score = Math.round(r.score * 1000) / 1000;
  }
  results.sort((a, b) => a.score - b.score);
  return results;
}

module.exports = { search, evaluateOffer, lockedFaresFor, blockedIds, genderAllowed };
