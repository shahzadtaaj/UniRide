// Trip lifecycle: start, live location, drop-off, no-show, complete (UC-08)
const router = require('express').Router();
const { RideRequest, User } = require('../models');
const { ah, badRequest, forbidden } = require('../utils/http');
const { requireAuth, requireVerified } = require('../middleware/auth');
const { loadTripFor, notifyRiders, expireShareLinksAfterTrip, serializeRequest } = require('../services/trips');
const { ingestDriverLocations } = require('../services/tracking');
const { notifyUser, emitToTrip } = require('../services/notify');

router.use(requireAuth, requireVerified);

const driverOnly = (trip) => {
  if (!trip.isDriver) throw forbidden('Only the driver can do this');
};

router.get(
  '/:offerId',
  ah(async (req, res) => {
    const trip = await loadTripFor(req.params.offerId, req.user);
    await trip.offer.populate('driver');
    res.json({
      offer: { ...trip.offer.summary(), route: trip.offer.route.coordinates, lastLocation: trip.offer.lastLocation?.coordinates, lastLocationAt: trip.offer.lastLocationAt },
      driver: trip.offer.driver.toPublic(),
      isDriver: trip.isDriver,
      myRequest: trip.myRequest ? serializeRequest(trip.myRequest, req.user._id) : null,
      riders: trip.requests.map((r) => serializeRequest(r, req.user._id)),
    });
  })
);

// UC-08 step 2
router.post(
  '/:offerId/start',
  ah(async (req, res) => {
    const trip = await loadTripFor(req.params.offerId, req.user);
    driverOnly(trip);
    if (trip.offer.status !== 'open') throw badRequest(`Ride is ${trip.offer.status}`);
    if (!trip.requests.some((r) => ['accepted', 'boarded'].includes(r.status))) throw badRequest('At least one confirmed rider is needed to start');
    if (trip.offer.departureTime - Date.now() > 60 * 60000) throw badRequest('You can start the trip at most 1 hour before departure');
    trip.offer.status = 'in_progress';
    trip.offer.startedAt = new Date();
    await trip.offer.save();
    await notifyRiders(trip.offer, 'trip_started', 'Trip started', `${req.user.name} has started the trip. You can follow it live.`);
    res.json({ offer: trip.offer.summary() });
  })
);

// HTTPS fallback for live location (and offline batch sync)
router.post(
  '/:offerId/location',
  ah(async (req, res) => {
    const trip = await loadTripFor(req.params.offerId, req.user);
    driverOnly(trip);
    if (trip.offer.status !== 'in_progress') throw badRequest('Trip is not in progress');
    const points = Array.isArray(req.body.points) ? req.body.points : [req.body];
    res.json({ ok: true, last: await ingestDriverLocations(trip.offer, req.user, points) });
  })
);

// UC-08 step 4: drop-off complete for one rider
router.post(
  '/:offerId/dropoff/:requestId',
  ah(async (req, res) => {
    const trip = await loadTripFor(req.params.offerId, req.user);
    driverOnly(trip);
    const r = trip.requests.find((x) => String(x._id) === req.params.requestId);
    if (!r) throw badRequest('Rider not on this trip');
    if (r.status !== 'boarded') throw badRequest('Rider has not boarded');
    r.status = 'completed';
    r.droppedAt = new Date();
    await r.save();
    await User.updateOne({ _id: r.rider._id }, { $inc: { tripsCompleted: 1 } });
    await notifyUser(r.rider._id, 'dropped_off', 'You have arrived', `Please rate your ride with ${req.user.name}. Fare: ${trip.offer.currency} ${r.fareLocked}.`, {
      offerId: String(trip.offer._id),
      rate: true,
    });
    emitToTrip(trip.offer._id, 'trip:update', { offerId: trip.offer._id, type: 'dropoff' });
    res.json({ request: serializeRequest(r, req.user._id) });
  })
);

// UC-08 A1: rider no-show (after waiting at least 5 minutes)
router.post(
  '/:offerId/no-show/:requestId',
  ah(async (req, res) => {
    const trip = await loadTripFor(req.params.offerId, req.user);
    driverOnly(trip);
    const r = trip.requests.find((x) => String(x._id) === req.params.requestId);
    if (!r || r.status !== 'accepted') throw badRequest('Only confirmed riders who have not boarded can be marked no-show');
    const waitedFrom = Math.max(trip.offer.departureTime.getTime(), trip.offer.startedAt?.getTime() || 0);
    if (Date.now() - trip.offer.departureTime.getTime() < 5 * 60000 && Date.now() - waitedFrom < 5 * 60000) {
      throw badRequest('Please wait at least 5 minutes after the pickup time before marking a no-show');
    }
    r.status = 'no_show';
    await r.save();
    await User.updateOne({ _id: r.rider._id }, { $inc: { noShows: 1 } });
    await notifyUser(r.rider._id, 'no_show', 'Marked as no-show', `The driver marked you as a no-show for the ride at ${trip.offer.departureTime.toLocaleTimeString()}.`, { offerId: String(trip.offer._id) });
    res.json({ request: serializeRequest(r, req.user._id) });
  })
);

// UC-08 step 5: complete trip (drops off anyone still on board)
router.post(
  '/:offerId/complete',
  ah(async (req, res) => {
    const trip = await loadTripFor(req.params.offerId, req.user);
    driverOnly(trip);
    if (trip.offer.status !== 'in_progress') throw badRequest('Trip is not in progress');
    const pendingBoard = trip.requests.filter((r) => r.status === 'accepted');
    if (pendingBoard.length && !req.body.force) {
      throw badRequest(`${pendingBoard.length} confirmed rider(s) never boarded. Mark them as no-show or confirm completion.`);
    }
    const now = new Date();
    for (const r of trip.requests.filter((x) => x.status === 'boarded')) {
      r.status = 'completed';
      r.droppedAt = now;
      await r.save();
      await User.updateOne({ _id: r.rider._id }, { $inc: { tripsCompleted: 1 } });
    }
    for (const r of pendingBoard) {
      r.status = 'no_show';
      await r.save();
      await User.updateOne({ _id: r.rider._id }, { $inc: { noShows: 1 } });
    }
    trip.offer.status = 'completed';
    trip.offer.completedAt = now;
    await trip.offer.save();
    await User.updateOne({ _id: req.user._id }, { $inc: { tripsCompleted: 1 } });
    await expireShareLinksAfterTrip(trip.offer._id);
    await RideRequest.updateMany({ offer: trip.offer._id, status: 'pending' }, { status: 'expired' });
    await notifyRiders(trip.offer, 'trip_completed', 'Trip completed', `Thanks for riding with ${req.user.name}! Please rate your trip.`, ['completed']);
    res.json({ offer: trip.offer.summary(), rate: true });
  })
);

module.exports = router;
