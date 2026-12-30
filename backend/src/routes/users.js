const router = require('express').Router();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { User, Rating, RideRequest, RideOffer, Block, RefreshToken, RideAlert, Notification } = require('../models');
const { ah, badRequest, notFound, requireFields } = require('../utils/http');
const { requireAuth } = require('../middleware/auth');
const { upload, savePublic, savePrivate, deletePrivate } = require('../middleware/upload');
const audit = require('../services/audit');
const { checkPassword } = require('./auth');

router.use(requireAuth);

router.get('/me', (req, res) => res.json({ user: req.user.toSelf() }));

// FR-1.7 / FR-1.8 edit profile
router.patch(
  '/me',
  ah(async (req, res) => {
    const allowed = ['name', 'gender', 'sameGenderOnly', 'department', 'studentId'];
    for (const key of allowed) if (req.body[key] !== undefined) req.user[key] = req.body[key];
    await req.user.save();
    res.json({ user: req.user.toSelf() });
  })
);

router.post(
  '/me/photo',
  upload.single('photo'),
  ah(async (req, res) => {
    if (!req.file) throw badRequest('photo file is required');
    req.user.photoUrl = await savePublic(req.file);
    await req.user.save();
    res.json({ user: req.user.toSelf() });
  })
);

// FR-1.4 student ID photo (stored encrypted)
router.post(
  '/me/student-id',
  upload.single('document'),
  ah(async (req, res) => {
    if (!req.file) throw badRequest('document file is required');
    const user = await User.findById(req.user._id).select('+studentIdDoc +phoneEnc');
    await deletePrivate(user.studentIdDoc);
    user.studentIdDoc = await savePrivate(req.file);
    if (req.body.studentId) user.studentId = req.body.studentId;
    await user.save();
    res.json({ user: user.toSelf(), message: 'Student ID uploaded' });
  })
);

// FR-1.6 up to 3 emergency contacts
router.put(
  '/me/emergency-contacts',
  ah(async (req, res) => {
    const contacts = req.body.contacts;
    if (!Array.isArray(contacts)) throw badRequest('contacts must be an array');
    if (contacts.length > 3) throw badRequest('You can add up to 3 emergency contacts');
    for (const c of contacts) {
      if (!c.name || !c.phone) throw badRequest('Each contact needs a name and phone');
      if (!/^\+?[0-9\s-]{10,18}$/.test(c.phone)) throw badRequest(`Invalid phone for ${c.name}`);
    }
    req.user.emergencyContacts = contacts.map(({ name, phone, relation }) => ({ name, phone: phone.replace(/[\s-]/g, ''), relation }));
    await req.user.save();
    res.json({ user: req.user.toSelf() });
  })
);

router.put(
  '/me/push-token',
  ah(async (req, res) => {
    req.user.pushToken = req.body.token || undefined;
    await req.user.save();
    res.json({ ok: true });
  })
);

router.post(
  '/me/password',
  ah(async (req, res) => {
    requireFields(req.body, ['currentPassword', 'newPassword']);
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) throw badRequest('Current password is incorrect');
    checkPassword(req.body.newPassword);
    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    await user.save();
    await audit('auth.password_changed', { actor: user._id, req });
    res.json({ message: 'Password changed' });
  })
);

// FR-4.5 monthly savings / earnings
router.get(
  '/me/stats',
  ah(async (req, res) => {
    const uid = new mongoose.Types.ObjectId(String(req.user._id));
    const since = new Date(Date.now() - 365 * 864e5);
    const group = (match) =>
      RideRequest.aggregate([
        { $match: { ...match, status: 'completed', updatedAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$updatedAt' } }, total: { $sum: '$fareLocked' }, trips: { $sum: 1 }, km: { $sum: '$riderDistanceKm' } } },
        { $sort: { _id: -1 } },
      ]);
    const [asRider, asDriver] = await Promise.all([group({ rider: uid }), group({ driver: uid })]);
    // Savings estimate: typical ride-hailing cost per km (configurable later) minus what was paid
    const RIDE_HAILING_PER_KM = Number(process.env.RIDE_HAILING_PER_KM || 45);
    res.json({
      rider: asRider.map((m) => ({ month: m._id, trips: m.trips, paid: m.total, km: Math.round(m.km), estimatedSavings: Math.max(0, Math.round(m.km * RIDE_HAILING_PER_KM - m.total)) })),
      driver: asDriver.map((m) => ({ month: m._id, riders: m.trips, recovered: m.total, km: Math.round(m.km) })),
    });
  })
);

router.get(
  '/me/blocks',
  ah(async (req, res) => {
    const blocks = await Block.find({ blocker: req.user._id }).populate('blocked');
    res.json({ blocks: blocks.filter((b) => b.blocked).map((b) => ({ user: b.blocked.toPublic(), since: b.createdAt })) });
  })
);

router.delete(
  '/me/blocks/:userId',
  ah(async (req, res) => {
    await Block.deleteOne({ blocker: req.user._id, blocked: req.params.userId });
    res.json({ ok: true });
  })
);

// FR-1.8 / NFR-PR2 delete account: personal data is anonymised immediately; trip, report and SOS
// records keep only the user id (needed for incident investigation).
router.delete(
  '/me',
  ah(async (req, res) => {
    requireFields(req.body, ['password']);
    const user = await User.findById(req.user._id).select('+passwordHash +studentIdDoc +driver.licenceDoc');
    if (!(await bcrypt.compare(req.body.password, user.passwordHash))) throw badRequest('Password is incorrect');

    const active = await RideRequest.countDocuments({ $or: [{ rider: user._id }, { driver: user._id }], status: { $in: ['accepted', 'boarded'] } });
    if (active) throw badRequest('Cancel or finish your upcoming rides before deleting your account');
    await RideOffer.updateMany({ driver: user._id, status: 'open' }, { status: 'cancelled', cancelReason: 'Driver deleted account' });
    await RideRequest.updateMany({ rider: user._id, status: 'pending' }, { status: 'cancelled', cancelledBy: 'system' });

    await deletePrivate(user.studentIdDoc);
    await deletePrivate(user.driver?.licenceDoc);
    await audit('account.deleted', { actor: user._id, req });

    user.set({
      name: 'Deleted user',
      email: `deleted-${user._id}@deleted.invalid`,
      phoneEnc: undefined,
      phoneHash: undefined,
      studentId: undefined,
      studentIdDoc: undefined,
      photoUrl: undefined,
      department: undefined,
      emergencyContacts: [],
      driver: undefined,
      driverStatus: 'none',
      pushToken: undefined,
      status: 'deleted',
      passwordHash: 'deleted',
      tokenVersion: user.tokenVersion + 1,
    });
    await user.save();
    await Promise.all([
      RefreshToken.deleteMany({ user: user._id }),
      RideAlert.deleteMany({ rider: user._id }),
      Notification.deleteMany({ user: user._id }),
      Block.deleteMany({ blocker: user._id }),
    ]);
    res.json({ message: 'Your account and personal data have been deleted' });
  })
);

// Public profile + visible reviews
router.get(
  '/:id',
  ah(async (req, res) => {
    const user = await User.findById(req.params.id);
    if (!user || user.status === 'deleted') throw notFound('User not found');
    const reviews = await visibleReviews(user._id, 20);
    res.json({ user: user.toPublic(), reviews });
  })
);

/**
 * UC-11 business rule: a rating becomes visible only after both parties rated each other
 * or 48 hours have passed (prevents retaliation).
 */
async function visibleReviews(userId, limit = 20) {
  const ratings = await Rating.find({ to: userId }).sort({ createdAt: -1 }).limit(limit * 2).populate('from', 'name photoUrl');
  const cutoff = Date.now() - 48 * 3600e3;
  const out = [];
  for (const r of ratings) {
    let visible = r.createdAt.getTime() < cutoff;
    if (!visible) visible = !!(await Rating.exists({ offer: r.offer, from: userId, to: r.from?._id }));
    if (visible) out.push({ id: r._id, stars: r.stars, comment: r.comment, from: r.from ? { id: r.from._id, name: r.from.name, photoUrl: r.from.photoUrl } : null, createdAt: r.createdAt });
    if (out.length >= limit) break;
  }
  return out;
}

module.exports = router;
module.exports.visibleReviews = visibleReviews;
