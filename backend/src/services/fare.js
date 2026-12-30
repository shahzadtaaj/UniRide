/**
 * Cost-sharing fare engine (FR-4.1 – FR-4.4).
 *
 *   fare(rider)   = riderDistanceKm × perKmRate
 *   costCap(trip) = tripDistanceKm  × vehicleCostPerKm   (estimated fuel + running cost)
 *
 * Total locked fares on a trip can never exceed the cap, so drivers only recover costs
 * (no profit, constraint C-3). When several riders share a trip and the cap would be
 * exceeded, each rider's quote is scaled proportionally to their distance.
 */
const env = require('../config/env');

const round = (n) => Math.max(0, Math.round(n));

function costCapFor(distanceKm) {
  return round(distanceKm * env.fare.vehicleCostPerKm);
}

/**
 * @param offer           RideOffer
 * @param riderDistanceKm distance this rider travels
 * @param lockedFares     fares already locked for accepted riders
 * @param pendingDistances distances of other riders being quoted at the same time (for proportional split)
 */
function quote(offer, riderDistanceKm, lockedFares = [], pendingDistances = []) {
  const raw = riderDistanceKm * offer.perKmRate;
  const remainingCap = Math.max(0, offer.costCap - lockedFares.reduce((a, b) => a + b, 0));

  // proportional split if all not-yet-locked riders together would exceed what's left of the cap
  const totalPendingKm = riderDistanceKm + pendingDistances.reduce((a, b) => a + b, 0);
  const totalPendingRaw = totalPendingKm * offer.perKmRate;
  let fare = raw;
  let capped = false;
  if (totalPendingRaw > remainingCap && totalPendingKm > 0) {
    fare = (remainingCap * riderDistanceKm) / totalPendingKm;
    capped = true;
  }
  fare = Math.min(fare, remainingCap);
  return {
    fare: round(fare),
    currency: offer.currency || env.fare.currency,
    breakdown: {
      riderDistanceKm: Math.round(riderDistanceKm * 10) / 10,
      perKmRate: offer.perKmRate,
      rawFare: round(raw),
      tripCostCap: offer.costCap,
      alreadyCommitted: round(offer.costCap - remainingCap),
      capped,
      estimated: offer.routeSource === 'straight_line',
    },
  };
}

module.exports = { costCapFor, quote };
