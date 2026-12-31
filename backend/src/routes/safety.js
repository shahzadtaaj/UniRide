// Safety toolkit: live share, SOS, ratings, report & block (FR-5.x, UC-09 – UC-12)
const router = require('express').Router();
const env = require('../config/env');
const { RideOffer, RideRequest, Rating, Report, Block, SosIncident, ShareLink, User } = require('../models');
const { ah, badRequest, forbidden, notFound, conflict, requireFields } = require('../utils/http');
const { requireAuth, requireVerified } = require('../middleware/auth');
const { randomToken, sha256 } = require('../utils/crypto');
const { isValidLngLat } = require('../utils/geo');
const { loadTripFor } = require('../services/trips');
const { sendSms, notifyUser, emitToAdmins } = require('../services/notify');
const { ingestUserLocation } = require('../services/tracking');
const audit = require('../services/audit');

router.use(requireAuth, requireVerified);

const mapsLink = ([lng, lat]) => `https://maps.google.com/?q=${lat},${lng}`;

// ---------- UC-09 Share live trip ----------
router.post(
  '/share',
  ah(async (req, res) => {
    requireFields(req.body, ['offerId']);
    const trip = await loadTripFor(req.body.offerId, req.user);
    if (!['open', 'in_progress'].includes(trip.offer.status)) throw badRequest('Trip has ended');
    const token = randomToken(32); // 256-bit
    // valid until trip completion + 15 min; completion shortens it (see expireShareLinksAfterTrip)
    const expiresAt = new Date(trip.offer.departureTime.getTime() + (trip.offer.durationMin + 6 * 60) * 60000);
    await ShareLink.create({ tokenHash: sha256(token), offer: trip.offer._id, createdBy: req.user._id, recipientName: req.body.recipientName, expiresAt });
    const url = `${env.publicUrl}/share/${token}`;
    if (req.body.phone) {
      await sendSms(req.body.phone, `${req.user.name} is sharing their UniRide trip with you. Follow live: ${url}`);
    }
    await audit('trip.share_link', { actor: req.user._id, target: trip.offer._id, targetType: 'RideOffer', req });
    res.status(201).json({ url, expiresAt });
  })
);

// ---------- UC-10 SOS ----------
router.post(
  '/sos',
  ah(async (req, res) => {
    const { lng, lat } = req.body;
    // An alert without a location still goes out: contacts and admins must know at once.
    const coords = isValidLngLat(lng, lat) ? [Number(lng), Number(lat)] : null;

    // Attach the active trip (offerId given, or the user's in-progress ride)
    let offer = req.body.offerId ? await RideOffer.findById(req.body.offerId).populate('driver') : null;
    if (!offer) {
      const asRider = await RideRequest.findOne({ rider: req.user._id, status: { $in: ['boarded', 'accepted'] } }).sort({ updatedAt: -1 });
      offer = await RideOffer.findOne({
        $or: [{ driver: req.user._id, status: 'in_progress' }, ...(asRider ? [{ _id: asRider.offer, status: { $in: ['in_progress', 'open'] } }] : [])],
      }).populate('driver');
    }

    const existing = await SosIncident.findOne({ user: req.user._id, status: 'active' });
    const incident = existing || new SosIncident({ user: req.user._id, offer: offer?._id });
    if (coords) incident.locations.push({ coordinates: coords, at: new Date() });

    const v = offer?.driver?.driver?.vehicle;
    const tripInfo = offer ? ` Trip: ${offer.origin.address.split(',')[0]} → ${offer.destination.address.split(',')[0]}. Driver: ${offer.driver.name}${v ? `, ${v.color || ''} ${v.make} ${v.model}, plate ${v.plate}` : ''}.` : '';
    let shareUrl = '';
    if (offer && !existing) {
      const token = randomToken(32);
      await ShareLink.create({ tokenHash: sha256(token), offer: offer._id, createdBy: req.user._id, recipientName: 'SOS', expiresAt: new Date(Date.now() + 12 * 3600e3) });
      shareUrl = ` Live: ${env.publicUrl}/share/${token}`;
    }
    const text = `SOS from ${req.user.name} (UniRide). Location: ${coords ? mapsLink(coords) : 'not available yet'}.${tripInfo}${shareUrl}`;

    if (!existing) {
      const contacts = req.user.emergencyContacts || [];
      await Promise.all(contacts.map((c) => sendSms(c.phone, text))); // E1: SMS works even with weak data on the receiver side
      incident.notifiedContacts = contacts.length;
    }
    await incident.save();
    await audit('sos.triggered', { actor: req.user._id, target: incident._id, targetType: 'SosIncident', meta: { offer: offer?._id, coords }, req });

    const adminPayload = { incidentId: incident._id, user: { id: req.user._id, name: req.user.name, phone: req.user.getPhone() }, offerId: offer?._id, location: coords, text, at: new Date() };
    emitToAdmins('sos:new', adminPayload);
    const admins = await User.find({ isAdmin: true, status: 'active' }).select('_id');
    await Promise.all(admins.map((a) => notifyUser(a._id, 'sos', '🚨 SOS alert', `${req.user.name} triggered SOS`, { incidentId: String(incident._id) })));
    if (offer) {
      // tell the other trip participants
      const reqs = await RideRequest.find({ offer: offer._id, status: { $in: ['accepted', 'boarded'] } }).select('rider');
      const others = [String(offer.driver._id), ...reqs.map((r) => String(r.rider))].filter((id) => id !== String(req.user._id));
      await Promise.all(others.map((id) => notifyUser(id, 'sos_trip', 'SOS on your trip', `${req.user.name} triggered an SOS alert. Admins have been notified.`, { offerId: String(offer._id) })));
    }
    res.status(existing ? 200 : 201).json({ incident: { id: incident._id, status: incident.status, createdAt: incident.createdAt }, notifiedContacts: incident.notifiedContacts });
  })
);

async function myIncident(req) {
  const incident = await SosIncident.findById(req.params.id);
  if (!incident) throw notFound('Incident not found');
  if (String(incident.user) !== String(req.user._id)) throw forbidden();
  return incident;
}

// UC-10 step 4: location every 5 s while SOS is active
router.post(
  '/sos/:id/location',
  ah(async (req, res) => {
    const incident = await myIncident(req);
    if (incident.status !== 'active') return res.json({ status: incident.status });
    await ingestUserLocation(req.user, req.body.lng, req.body.lat);
    res.json({ ok: true });
  })
);

// UC-10 A1: false alarm (within 10 s; a short grace period covers network latency)
router.post(
  '/sos/:id/cancel',
  ah(async (req, res) => {
    const incident = await myIncident(req);
    if (incident.status !== 'active') throw badRequest('Incident is not active');
    if (Date.now() - incident.createdAt.getTime() > 15000) throw badRequest('More than 10 seconds have passed — use "I am safe" to resolve the alert instead');
    incident.status = 'false_alarm';
    incident.resolvedAt = new Date();
    incident.resolvedBy = req.user._id;
    await incident.save();
    await Promise.all((req.user.emergencyContacts || []).map((c) => sendSms(c.phone, `False alarm: ${req.user.name} cancelled the UniRide SOS. They are safe.`)));
    emitToAdmins('sos:update', { incidentId: incident._id, status: incident.status });
    await audit('sos.false_alarm', { actor: req.user._id, target: incident._id, targetType: 'SosIncident', req });
    res.json({ status: incident.status });
  })
);

// UC-10 step 5: user marks resolved ("I'm safe")
router.post(
  '/sos/:id/resolve',
  ah(async (req, res) => {
    const incident = await myIncident(req);
    if (incident.status !== 'active') throw badRequest('Incident is not active');
    incident.status = 'resolved';
    incident.resolvedAt = new Date();
    incident.resolvedBy = req.user._id;
    incident.note = req.body.note;
    await incident.save();
    await Promise.all((req.user.emergencyContacts || []).map((c) => sendSms(c.phone, `${req.user.name} marked their UniRide SOS as resolved: they are safe.`)));
    emitToAdmins('sos:update', { incidentId: incident._id, status: incident.status });
    await audit('sos.resolved', { actor: req.user._id, target: incident._id, targetType: 'SosIncident', req });
    res.json({ status: incident.status });
  })
);

router.get(
  '/sos/active',
  ah(async (req, res) => {
    const incident = await SosIncident.findOne({ user: req.user._id, status: 'active' });
    res.json({ incident: incident ? { id: incident._id, status: incident.status, createdAt: incident.createdAt } : null });
  })
);

// ---------- UC-11 Rate & review ----------
router.get(
  '/ratings/pending',
  ah(async (req, res) => {
    const since = new Date(Date.now() - 48 * 3600e3);
    const asRider = await RideRequest.find({ rider: req.user._id, status: 'completed', droppedAt: { $gte: since } }).populate('driver offer');
    const asDriverOffers = await RideOffer.find({ driver: req.user._id, status: 'completed', completedAt: { $gte: since } });
    const asDriver = await RideRequest.find({ offer: { $in: asDriverOffers.map((o) => o._id) }, status: 'completed' }).populate('rider offer');
    const pending = [];
    for (const r of asRider) {
      if (!(await Rating.exists({ offer: r.offer._id, from: req.user._id, to: r.driver._id }))) pending.push({ offerId: r.offer._id, user: r.driver.toPublic(), role: 'driver', departureTime: r.offer.departureTime });
    }
    for (const r of asDriver) {
      if (!(await Rating.exists({ offer: r.offer._id, from: req.user._id, to: r.rider._id }))) pending.push({ offerId: r.offer._id, user: r.rider.toPublic(), role: 'rider', departureTime: r.offer.departureTime });
    }
    res.json({ pending });
  })
);

router.post(
  '/ratings',
  ah(async (req, res) => {
    requireFields(req.body, ['offerId', 'toUserId', 'stars']);
    const stars = Number(req.body.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw badRequest('Stars must be 1–5');
    const offer = await RideOffer.findById(req.body.offerId);
    if (!offer) throw notFound('Ride not found');
    const me = String(req.user._id);
    const to = String(req.body.toUserId);
    const isDriver = String(offer.driver) === me;
    const paired = isDriver
      ? await RideRequest.findOne({ offer: offer._id, rider: to, status: 'completed' })
      : String(offer.driver) === to && (await RideRequest.findOne({ offer: offer._id, rider: me, status: 'completed' }));
    if (!paired) throw forbidden('You can only rate people you completed this trip with');

    const endedAt = paired.droppedAt || offer.completedAt || offer.updatedAt;
    if (Date.now() - endedAt.getTime() > 48 * 3600e3) throw badRequest('The 48-hour rating window has closed'); // E1
    if (stars <= 2 && !req.body.reason) throw badRequest('Please tell us what went wrong'); // A1
    if (await Rating.exists({ offer: offer._id, from: me, to })) throw conflict('You already rated this trip');

    await Rating.create({ offer: offer._id, from: me, to, stars, comment: req.body.comment, lowRatingReason: req.body.reason });
    const target = await User.findById(to);
    target.ratingAvg = (target.ratingAvg * target.ratingCount + stars) / (target.ratingCount + 1);
    target.ratingCount += 1;
    await target.save();
    res.status(201).json({ message: 'Thanks for your rating', suggestReport: stars <= 2 });
  })
);

// ---------- UC-12 Report / block ----------
router.post(
  '/reports',
  ah(async (req, res) => {
    requireFields(req.body, ['reportedUserId', 'category']);
    if (String(req.body.reportedUserId) === String(req.user._id)) throw badRequest('You cannot report yourself');
    const reported = await User.findById(req.body.reportedUserId);
    if (!reported) throw notFound('User not found');
    const report = await Report.create({
      reporter: req.user._id,
      reported: reported._id,
      offer: req.body.offerId || undefined,
      category: req.body.category,
      details: req.body.details,
    });
    if (req.body.block) await Block.updateOne({ blocker: req.user._id, blocked: reported._id }, { $setOnInsert: { blocker: req.user._id, blocked: reported._id } }, { upsert: true });
    emitToAdmins('report:new', { reportId: report._id, category: report.category });
    await audit('report.created', { actor: req.user._id, target: reported._id, targetType: 'User', meta: { reportId: report._id, category: report.category }, req });
    res.status(201).json({ reportId: report._id, blocked: !!req.body.block, message: 'Report received. Our team will review it.' });
  })
);

router.post(
  '/blocks',
  ah(async (req, res) => {
    requireFields(req.body, ['userId']);
    if (String(req.body.userId) === String(req.user._id)) throw badRequest('You cannot block yourself');
    await Block.updateOne({ blocker: req.user._id, blocked: req.body.userId }, { $setOnInsert: { blocker: req.user._id, blocked: req.body.userId } }, { upsert: true });
    // Blocking removes pending requests between the two users
    await RideRequest.updateMany(
      { status: 'pending', $or: [{ rider: req.user._id, driver: req.body.userId }, { rider: req.body.userId, driver: req.user._id }] },
      { status: 'cancelled', cancelledBy: 'system', cancelReason: 'User blocked' }
    );
    res.status(201).json({ message: 'User blocked' });
  })
);

module.exports = router;
