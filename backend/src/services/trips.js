const { RideOffer, RideRequest, ShareLink } = require('../models');
const { notFound, forbidden } = require('../utils/http');
const { notifyUser, emitToTrip } = require('./notify');
const { coarsen } = require('../utils/geo');

const CONFIRMED = ['accepted', 'boarded', 'completed'];

/** Load an offer + the riders confirmed on it; throw unless `user` is the driver or a confirmed rider. */
async function loadTripFor(offerId, user, { allowAdmin = false } = {}) {
  const offer = await RideOffer.findById(offerId);
  if (!offer) throw notFound('Ride not found');
  const requests = await RideRequest.find({ offer: offer._id, status: { $in: [...CONFIRMED, 'no_show'] } }).populate('rider');
  const isDriver = String(offer.driver) === String(user._id);
  const myRequest = requests.find((r) => String(r.rider._id) === String(user._id) && CONFIRMED.includes(r.status));
  if (!isDriver && !myRequest && !(allowAdmin && user.isAdmin)) throw forbidden('You are not part of this ride');
  return { offer, requests, isDriver, myRequest };
}

function participantIds(offer, requests) {
  return [String(offer.driver), ...requests.filter((r) => CONFIRMED.includes(r.status)).map((r) => String(r.rider._id || r.rider))];
}

/** Notify every confirmed rider on an offer (and emit to the trip room). */
async function notifyRiders(offer, type, title, body, statuses = ['accepted', 'boarded']) {
  const reqs = await RideRequest.find({ offer: offer._id, status: { $in: statuses } }).select('rider');
  await Promise.all(reqs.map((r) => notifyUser(r.rider, type, title, body, { offerId: String(offer._id) })));
  emitToTrip(offer._id, 'trip:update', { offerId: offer._id, status: offer.status, type });
}

/** Expire share links 15 min after trip end (NFR-S9). */
async function expireShareLinksAfterTrip(offerId) {
  await ShareLink.updateMany({ offer: offerId, revoked: false }, { expiresAt: new Date(Date.now() + 15 * 60000) });
}

/**
 * Serialise a request for a viewer. Exact pickup / drop-off are only disclosed to the driver
 * once the request has been accepted (NFR-S8).
 */
function serializeRequest(r, viewerId) {
  const isRider = String(r.rider._id || r.rider) === String(viewerId);
  const disclose = isRider || CONFIRMED.includes(r.status) || r.status === 'no_show';
  const place = (p) => (disclose ? p : { address: p.address.split(',').slice(-3).join(',').trim(), location: { type: 'Point', coordinates: coarsen(p.location.coordinates) }, approximate: true });
  return {
    id: r._id,
    offer: r.offer?._id ? r.offer._id : r.offer,
    rider: r.rider?.toPublic ? r.rider.toPublic() : r.rider,
    driver: r.driver?.toPublic ? r.driver.toPublic() : r.driver,
    pickup: place(r.pickup),
    dropoff: place(r.dropoff),
    riderDistanceKm: r.riderDistanceKm,
    detourKm: r.detourKm,
    fareQuote: r.fareQuote,
    fareLocked: r.fareLocked,
    fare: r.fareLocked ?? r.fareQuote,
    message: r.message,
    status: r.status,
    expiresAt: r.expiresAt,
    declineReason: r.declineReason,
    cancelReason: r.cancelReason,
    cancelledBy: r.cancelledBy,
    boardedAt: r.boardedAt,
    droppedAt: r.droppedAt,
    createdAt: r.createdAt,
  };
}

module.exports = { CONFIRMED, loadTripFor, participantIds, notifyRiders, expireShareLinksAfterTrip, serializeRequest };
