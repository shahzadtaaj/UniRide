// Ride requests: request, accept/decline, cancel, board (UC-05, UC-06, UC-13, FR-3.x)
const router = require('express').Router();
const env = require('../config/env');
const { RideOffer, RideRequest } = require('../models');
const { ah, badRequest, conflict, forbidden, notFound } = require('../utils/http');
const { requireAuth, requireVerified, requireActive } = require('../middleware/auth');
const { point, isValidLngLat } = require('../utils/geo');
const matching = require('../services/matching');
const fareSvc = require('../services/fare');
const { notifyUser, emitToTrip } = require('../services/notify');
const { recordLateCancellation } = require('../services/moderation');
const { serializeRequest } = require('../services/trips');

router.use(requireAuth, requireVerified);

const RESPONSE_MINUTES = 15; // FR-3.7
const LATE_MINUTES = 30; // FR-3.6

function parsePlace(p, label) {
  if (!p || !p.address || !isValidLngLat(p.lng, p.lat)) throw badRequest(`${label} needs address, lng and lat`);
  return { address: String(p.address).slice(0, 300), location: point(p.lng, p.lat) };
}

async function riderHasOverlap(riderId, departureTime, excludeOfferId) {
  const accepted = await RideRequest.find({ rider: riderId, status: { $in: ['accepted', 'boarded'] }, offer: { $ne: excludeOfferId } }).populate('offer', 'departureTime durationMin');
  return accepted.some((r) => r.offer && Math.abs(r.offer.departureTime - departureTime) < Math.max(60, r.offer.durationMin || 0) * 60000);
}

// UC-05 Request a seat
router.post(
  '/',
  requireActive,
  ah(async (req, res) => {
    const offer = await RideOffer.findById(req.body.offerId).populate('driver');
    if (!offer) throw notFound('Ride not found');
    if (String(offer.driver._id) === String(req.user._id)) throw badRequest('You cannot request a seat in your own ride');
    if (offer.status !== 'open' || offer.departureTime < new Date()) throw badRequest('This ride is no longer available');
    if (offer.seatsAvailable < 1) throw conflict('Seat no longer available'); // E1
    if (!matching.genderAllowed(req.user, offer)) throw forbidden('This ride is limited to same-gender riders');
    const blocked = await matching.blockedIds(req.user._id);
    if (blocked.some((id) => String(id) === String(offer.driver._id))) throw forbidden('You cannot ride with this user');
    if (await RideRequest.exists({ offer: offer._id, rider: req.user._id, status: { $in: RideRequest.ACTIVE } })) throw conflict('You already requested this ride');
    if (await riderHasOverlap(req.user._id, offer.departureTime, offer._id)) throw conflict('You already have an accepted ride around this time');

    const pickup = parsePlace(req.body.pickup, 'pickup');
    const dropoff = parsePlace(req.body.dropoff, 'dropoff');
    const ev = matching.evaluateOffer(offer, pickup.location.coordinates, dropoff.location.coordinates, env.matching.detourKm * 1.5, await matching.lockedFaresFor(offer._id));
    if (!ev) throw badRequest('Your pickup or drop-off is too far from the driver’s route');

    const request = await RideRequest.create({
      offer: offer._id,
      rider: req.user._id,
      driver: offer.driver._id,
      pickup,
      dropoff,
      pickupAlongKm: ev.pickupAlongKm,
      detourKm: ev.detourKm,
      riderDistanceKm: ev.riderDistanceKm,
      fareQuote: ev.fare,
      message: req.body.message,
      expiresAt: new Date(Math.min(Date.now() + RESPONSE_MINUTES * 60000, offer.departureTime.getTime())),
    });
    await notifyUser(offer.driver._id, 'request_new', 'New seat request', `${req.user.name} wants a seat (${ev.currency} ${ev.fare}). Respond within ${RESPONSE_MINUTES} min.`, {
      offerId: String(offer._id),
      requestId: String(request._id),
    });
    await request.populate('rider driver');
    res.status(201).json({ request: serializeRequest(request, req.user._id), fare: ev });
  })
);

// Rider's requests / trips
router.get(
  '/mine',
  ah(async (req, res) => {
    const scope = req.query.scope === 'past' ? 'past' : 'upcoming';
    const statuses = scope === 'upcoming' ? ['pending', 'accepted', 'boarded'] : ['completed', 'declined', 'expired', 'cancelled', 'no_show'];
    const requests = await RideRequest.find({ rider: req.user._id, status: { $in: statuses } })
      .populate('offer')
      .populate('driver')
      .populate('rider')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({
      requests: requests.map((r) => ({ ...serializeRequest(r, req.user._id), offer: r.offer ? { ...r.offer.summary(), route: undefined } : null })),
    });
  })
);

async function loadForDriver(id, user) {
  const request = await RideRequest.findById(id).populate('rider').populate('offer');
  if (!request) throw notFound('Request not found');
  if (String(request.driver) !== String(user._id)) throw forbidden();
  return request;
}

router.get(
  '/:id',
  ah(async (req, res) => {
    const request = await RideRequest.findById(req.params.id).populate('rider driver offer');
    if (!request) throw notFound('Request not found');
    const me = String(req.user._id);
    if (me !== String(request.rider._id) && me !== String(request.driver._id)) throw forbidden();
    res.json({ request: { ...serializeRequest(request, req.user._id), offer: request.offer.summary() } });
  })
);

// UC-06 Accept (atomic seat decrement, fare locked)
router.post(
  '/:id/accept',
  requireActive,
  ah(async (req, res) => {
    const request = await loadForDriver(req.params.id, req.user);
    if (request.status !== 'pending') throw badRequest(`Request is already ${request.status}`);
    if (request.expiresAt && request.expiresAt < new Date()) throw badRequest('This request has expired');

    const offer = await RideOffer.findOneAndUpdate(
      { _id: request.offer._id, status: { $in: ['open', 'in_progress'] }, seatsAvailable: { $gte: 1 } },
      { $inc: { seatsAvailable: -1 } },
      { new: true }
    );
    if (!offer) throw conflict('No seats left on this ride. Decline the request instead.'); // E1

    const locked = fareSvc.quote(offer, request.riderDistanceKm, await matching.lockedFaresFor(offer._id)).fare;
    const updated = await RideRequest.findOneAndUpdate(
      { _id: request._id, status: 'pending' },
      { status: 'accepted', fareLocked: locked, respondedAt: new Date() },
      { new: true }
    );
    if (!updated) {
      await RideOffer.updateOne({ _id: offer._id }, { $inc: { seatsAvailable: 1 } });
      throw conflict('The rider cancelled this request');
    }

    // Rider can only hold one confirmed ride for that time: cancel their other pending requests around it
    const others = await RideRequest.find({ rider: request.rider._id, status: 'pending', _id: { $ne: request._id } }).populate('offer', 'departureTime driver');
    for (const o of others) {
      if (o.offer && Math.abs(o.offer.departureTime - offer.departureTime) < 60 * 60000) {
        o.status = 'cancelled';
        o.cancelledBy = 'system';
        o.cancelReason = 'Rider was accepted on another ride';
        await o.save();
        await notifyUser(o.driver, 'request_cancelled', 'Request withdrawn', `${request.rider.name} was matched with another ride.`, { requestId: String(o._id) });
      }
    }

    const v = req.user.driver?.vehicle || {};
    await notifyUser(
      request.rider._id,
      'request_accepted',
      'Ride confirmed!',
      `${req.user.name} accepted your request. ${v.color || ''} ${v.make || ''} ${v.model || ''} (${v.plate || ''}). Fare: ${offer.currency} ${locked}.`,
      { offerId: String(offer._id), requestId: String(request._id) }
    );
    emitToTrip(offer._id, 'trip:update', { offerId: offer._id, type: 'rider_joined' });
    await updated.populate('rider driver');
    res.json({ request: serializeRequest(updated, req.user._id), seatsAvailable: offer.seatsAvailable });
  })
);

// UC-06 A1 Decline
router.post(
  '/:id/decline',
  ah(async (req, res) => {
    const request = await loadForDriver(req.params.id, req.user);
    if (request.status !== 'pending') throw badRequest(`Request is already ${request.status}`);
    request.status = 'declined';
    request.declineReason = req.body.reason;
    request.respondedAt = new Date();
    await request.save();
    await notifyUser(request.rider._id, 'request_declined', 'Request declined', `Your request for ${request.offer.departureTime.toLocaleString()} was declined${req.body.reason ? `: ${req.body.reason}` : ''}. Try another ride.`, {
      requestId: String(request._id),
    });
    res.json({ request: serializeRequest(request, req.user._id) });
  })
);

// UC-13 Cancel (rider cancels own request, or driver removes an accepted rider)
router.post(
  '/:id/cancel',
  ah(async (req, res) => {
    const request = await RideRequest.findById(req.params.id).populate('offer rider driver');
    if (!request) throw notFound('Request not found');
    const me = String(req.user._id);
    const byRider = me === String(request.rider._id);
    const byDriver = me === String(request.driver._id);
    if (!byRider && !byDriver) throw forbidden();
    if (!['pending', 'accepted'].includes(request.status)) throw badRequest(`Cannot cancel a request that is ${request.status}`);
    if (request.offer.status === 'in_progress' && byDriver) {
      // once the trip has started a rider who never boarded is a no-show, not a cancellation
      throw badRequest('Trip already started — mark the rider as no-show instead');
    }

    const wasAccepted = request.status === 'accepted';
    const late = wasAccepted && request.offer.departureTime - Date.now() < LATE_MINUTES * 60000;
    request.status = 'cancelled';
    request.cancelledBy = byRider ? 'rider' : 'driver';
    request.cancelReason = req.body.reason;
    request.lateCancellation = late;
    await request.save();

    if (wasAccepted) await RideOffer.updateOne({ _id: request.offer._id }, { $inc: { seatsAvailable: 1 } }); // FR-3.4 restore seat
    if (late) await recordLateCancellation(req.user._id);

    const other = byRider ? request.driver : request.rider;
    await notifyUser(other._id, 'request_cancelled', 'Ride cancelled', `${req.user.name} cancelled the ride on ${request.offer.departureTime.toLocaleString()}${req.body.reason ? ` (${req.body.reason})` : ''}.`, {
      offerId: String(request.offer._id),
      requestId: String(request._id),
    });
    emitToTrip(request.offer._id, 'trip:update', { offerId: request.offer._id, type: 'rider_left' });
    res.json({ request: serializeRequest(request, req.user._id), lateCancellation: late });
  })
);

// UC-08 step 1: rider taps "I'm in the car" or driver taps "Rider boarded"
router.post(
  '/:id/board',
  ah(async (req, res) => {
    const request = await RideRequest.findById(req.params.id).populate('offer rider driver');
    if (!request) throw notFound('Request not found');
    const me = String(req.user._id);
    if (me !== String(request.rider._id) && me !== String(request.driver._id)) throw forbidden();
    if (request.status !== 'accepted') throw badRequest(`Request is ${request.status}`);
    if (!['open', 'in_progress'].includes(request.offer.status)) throw badRequest('Ride is not active');
    request.status = 'boarded';
    request.boardedAt = new Date();
    await request.save();
    const other = me === String(request.rider._id) ? request.driver._id : request.rider._id;
    await notifyUser(other, 'rider_boarded', 'Rider on board', `${request.rider.name} is in the car.`, { offerId: String(request.offer._id) });
    emitToTrip(request.offer._id, 'trip:update', { offerId: request.offer._id, type: 'boarded' });
    res.json({ request: serializeRequest(request, req.user._id) });
  })
);

module.exports = router;
