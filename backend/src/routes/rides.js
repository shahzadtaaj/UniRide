// Rider-side search, fare quote and ride alerts (UC-04, UC-07)
const router = require('express').Router();
const { RideOffer, RideAlert } = require('../models');
const { ah, badRequest, notFound } = require('../utils/http');
const { requireAuth, requireVerified } = require('../middleware/auth');
const { isValidLngLat } = require('../utils/geo');
const matching = require('../services/matching');
const env = require('../config/env');

router.use(requireAuth, requireVerified);

function lngLat(p, label) {
  if (!p || !isValidLngLat(p.lng, p.lat)) throw badRequest(`${label} needs lng and lat`);
  return [Number(p.lng), Number(p.lat)];
}

router.post(
  '/search',
  ah(async (req, res) => {
    const pickup = lngLat(req.body.pickup, 'pickup');
    const dropoff = lngLat(req.body.dropoff, 'dropoff');
    const results = await matching.search(req.user, {
      pickup,
      dropoff,
      time: req.body.time,
      windowMinutes: req.body.windowMinutes,
      detourKm: req.body.detourKm,
    });
    res.json({ count: results.length, results, windowMinutes: Number(req.body.windowMinutes) || env.matching.windowMinutes });
  })
);

// UC-07 view fare for a specific offer + pickup/drop-off
router.post(
  '/quote',
  ah(async (req, res) => {
    const offer = await RideOffer.findById(req.body.offerId);
    if (!offer) throw notFound('Ride not found');
    const pickup = lngLat(req.body.pickup, 'pickup');
    const dropoff = lngLat(req.body.dropoff, 'dropoff');
    const ev = matching.evaluateOffer(offer, pickup, dropoff, Number(req.body.detourKm) || env.matching.detourKm * 1.5, await matching.lockedFaresFor(offer._id));
    if (!ev) throw badRequest('This pickup/drop-off is too far from the driver’s route');
    res.json(ev);
  })
);

// UC-04 A1 "Notify me when a ride appears"
router.post(
  '/alerts',
  ah(async (req, res) => {
    const pickup = lngLat(req.body.pickup, 'pickup');
    const dropoff = lngLat(req.body.dropoff, 'dropoff');
    const t = new Date(req.body.time || Date.now());
    const w = (Number(req.body.windowMinutes) || 60) * 60000;
    const alert = await RideAlert.create({
      rider: req.user._id,
      pickup: { address: req.body.pickup.address, coordinates: pickup },
      dropoff: { address: req.body.dropoff.address, coordinates: dropoff },
      windowStart: new Date(t.getTime() - w),
      windowEnd: new Date(t.getTime() + w),
    });
    res.status(201).json({ alert, message: 'We will notify you when a matching ride is posted' });
  })
);

module.exports = router;
