// Live location ingest shared by the socket and the HTTPS fallback (CI-2, FR-5.3)
const { LocationPoint, SosIncident } = require('../models');
const { locateOnLine, isValidLngLat } = require('../utils/geo');
const { emitToTrip, emitToAdmins } = require('./notify');
const { notifyRiders } = require('./trips');

const DEVIATION_KM = 1;
const DEVIATION_MS = 2 * 60000;

/**
 * points: [{ lng, lat, at?, speed?, heading? }] — the app queues points while offline (UC-08 E1)
 * and sends them in a batch on reconnect.
 */
async function ingestDriverLocations(offer, user, points) {
  const valid = points.filter((p) => isValidLngLat(p.lng, p.lat)).slice(-200);
  if (!valid.length) return null;
  await LocationPoint.insertMany(
    valid.map((p) => ({ offer: offer._id, user: user._id, location: { type: 'Point', coordinates: [Number(p.lng), Number(p.lat)] }, speed: p.speed, heading: p.heading, at: p.at ? new Date(p.at) : new Date() }))
  );
  const last = valid[valid.length - 1];
  const coords = [Number(last.lng), Number(last.lat)];
  offer.lastLocation = { type: 'Point', coordinates: coords };
  offer.lastLocationAt = new Date();

  // Route deviation: > 1 km from planned route for more than 2 minutes
  const { distKm } = locateOnLine(coords, offer.route.coordinates);
  if (distKm > DEVIATION_KM) {
    offer.offRouteSince = offer.offRouteSince || new Date();
    const offFor = Date.now() - offer.offRouteSince.getTime();
    const alreadyAlerted = offer.deviationAlertedAt && offer.deviationAlertedAt > offer.offRouteSince;
    if (offFor > DEVIATION_MS && !alreadyAlerted) {
      offer.deviationAlertedAt = new Date();
      await notifyRiders(offer, 'route_deviation', 'Route deviation detected', `The car is ${distKm.toFixed(1)} km off the planned route. If you feel unsafe, use SOS.`, ['boarded', 'accepted']);
      emitToAdmins('trip:deviation', { offerId: offer._id, distKm, location: coords });
    }
  } else {
    offer.offRouteSince = undefined;
  }
  await offer.save();

  const payload = { offerId: offer._id, location: coords, at: offer.lastLocationAt, offRoute: distKm > DEVIATION_KM, speed: last.speed, heading: last.heading };
  emitToTrip(offer._id, 'trip:location', payload);
  return payload;
}

/** Keep the user's active SOS incident updated with fresh coordinates (UC-10 step 4). */
async function ingestUserLocation(user, lng, lat) {
  if (!isValidLngLat(lng, lat)) return;
  const sos = await SosIncident.findOne({ user: user._id, status: 'active' });
  if (!sos) return;
  sos.locations.push({ coordinates: [Number(lng), Number(lat)], at: new Date() });
  if (sos.locations.length > 2000) sos.locations = sos.locations.slice(-2000);
  await sos.save();
  emitToAdmins('sos:location', { incidentId: sos._id, location: [Number(lng), Number(lat)] });
}

module.exports = { ingestDriverLocations, ingestUserLocation };
