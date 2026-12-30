// Public live-trip view for a trusted contact — no login (UC-09 step 4)
const router = require('express').Router();
const path = require('path');
const { ShareLink, RideOffer } = require('../models');
const { ah } = require('../utils/http');
const { sha256 } = require('../utils/crypto');

async function findLink(token) {
  if (!token || token.length < 20) return null;
  return ShareLink.findOne({ tokenHash: sha256(token), revoked: false });
}

router.get('/share/:token', (req, res) => res.sendFile(path.join(__dirname, '..', '..', 'public', 'share', 'index.html')));

router.get(
  '/api/share/:token',
  ah(async (req, res) => {
    const link = await findLink(req.params.token);
    if (!link) return res.status(404).json({ error: 'Link not found' });
    const offer = await RideOffer.findById(link.offer).populate('driver');
    if (!offer) return res.status(404).json({ error: 'Trip not found' });
    if (link.expiresAt < new Date() || offer.status === 'cancelled') return res.status(410).json({ error: 'Trip ended', status: offer.status }); // E1

    const v = offer.driver.driver?.vehicle || {};
    res.json({
      status: offer.status,
      driver: { name: offer.driver.name, photoUrl: offer.driver.photoUrl, rating: Math.round(offer.driver.ratingAvg * 10) / 10 },
      vehicle: { make: v.make, model: v.model, color: v.color, plate: v.plate, photoUrl: v.photoUrl },
      origin: offer.origin.address,
      destination: offer.destination.address,
      destinationLocation: offer.destination.location.coordinates,
      departureTime: offer.departureTime,
      eta: offer.startedAt ? new Date(offer.startedAt.getTime() + offer.durationMin * 60000) : new Date(offer.departureTime.getTime() + offer.durationMin * 60000),
      route: offer.route.coordinates,
      location: offer.lastLocation?.coordinates,
      locationAt: offer.lastLocationAt,
      offRoute: !!offer.offRouteSince,
      expiresAt: link.expiresAt,
    });
  })
);

module.exports = router;
