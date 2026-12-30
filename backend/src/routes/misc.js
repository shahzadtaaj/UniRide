// Chat, notifications, maps helpers and public config
const router = require('express').Router();
const env = require('../config/env');
const { Message, Notification, User } = require('../models');
const { ah, badRequest } = require('../utils/http');
const { requireAuth, requireVerified } = require('../middleware/auth');
const { loadTripFor, participantIds } = require('../services/trips');
const { emitToTrip, emitToUser, sendPush } = require('../services/notify');
const maps = require('../services/maps');
const { isValidLngLat } = require('../utils/geo');

// Public app configuration (no auth)
router.get('/config', (req, res) =>
  res.json({
    university: env.university,
    campus: env.campus,
    currency: env.fare.currency,
    perKmRate: env.fare.perKmRate,
    detourKm: env.matching.detourKm,
    windowMinutes: env.matching.windowMinutes,
    allowedEmailDomains: env.allowedEmailDomains,
  })
);

router.use(requireAuth);

// ---- Maps (proxy so the API key never ships inside the app) ----
router.get(
  '/maps/geocode',
  ah(async (req, res) => res.json({ results: await maps.geocode(String(req.query.q || '')) }))
);

router.get(
  '/maps/reverse',
  ah(async (req, res) => {
    if (!isValidLngLat(req.query.lng, req.query.lat)) throw badRequest('lng and lat required');
    res.json({ address: await maps.reverseGeocode(Number(req.query.lng), Number(req.query.lat)) });
  })
);

// ---- In-app chat between driver and confirmed riders ----
router.get(
  '/chat/:offerId',
  requireVerified,
  ah(async (req, res) => {
    await loadTripFor(req.params.offerId, req.user);
    const before = req.query.before ? new Date(req.query.before) : new Date();
    const messages = await Message.find({ offer: req.params.offerId, createdAt: { $lt: before } })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('from', 'name photoUrl');
    res.json({ messages: messages.reverse() });
  })
);

async function sendChatMessage(user, offerId, text) {
  const body = String(text || '').trim();
  if (!body) throw badRequest('Message is empty');
  const trip = await loadTripFor(offerId, user);
  if (['completed', 'cancelled'].includes(trip.offer.status) && Date.now() - trip.offer.updatedAt > 24 * 3600e3) throw badRequest('Chat closed for this ride');
  const msg = await Message.create({ offer: offerId, from: user._id, text: body.slice(0, 1000) });
  await msg.populate('from', 'name photoUrl');
  emitToTrip(offerId, 'chat:message', msg);
  // Badge + push for the other participants (they may not have the chat open)
  const recipients = participantIds(trip.offer, trip.requests).filter((id) => id !== String(user._id));
  const users = await User.find({ _id: { $in: recipients } }).select('pushToken');
  for (const u of users) {
    emitToUser(u._id, 'chat:unread', { offerId, from: user.name });
    if (u.pushToken) sendPush(u.pushToken, `Message from ${user.name}`, body.slice(0, 100), { type: 'chat', offerId });
  }
  return msg;
}

router.post(
  '/chat/:offerId',
  requireVerified,
  ah(async (req, res) => res.status(201).json({ message: await sendChatMessage(req.user, req.params.offerId, req.body.text) }))
);

// ---- Notifications ----
router.get(
  '/notifications',
  ah(async (req, res) => {
    const items = await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100);
    res.json({ notifications: items, unread: items.filter((n) => !n.read).length });
  })
);

router.post(
  '/notifications/read-all',
  ah(async (req, res) => {
    await Notification.updateMany({ user: req.user._id, read: false }, { read: true });
    res.json({ ok: true });
  })
);

module.exports = router;
module.exports.sendChatMessage = sendChatMessage;
