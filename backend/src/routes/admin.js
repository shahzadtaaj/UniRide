// Admin console API (UC-14, FR-5.6). Requires admin + 2FA session.
const router = require('express').Router();
const { User, Report, SosIncident, AuditLog, RideOffer, RideRequest } = require('../models');
const { ah, badRequest, notFound, requireFields } = require('../utils/http');
const { requireAuth, requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const { readPrivate } = require('../middleware/upload');
const { moderate } = require('../services/moderation');
const { notifyUser, emitToAdmins } = require('../services/notify');
const audit = require('../services/audit');

router.use(requireAuth, requireAdmin);

// Nobody moderates a super admin or themselves; only a super admin can moderate another admin.
function assertCanModerate(actor, target) {
  if (String(actor._id) === String(target._id)) throw badRequest('You cannot take moderation action on your own account');
  if (target.isSuperAdmin) throw badRequest('A super admin cannot be moderated');
  if (target.isAdmin && !actor.isSuperAdmin) throw badRequest('Only a super admin can take action on another admin');
}

const adminUser = (u) => ({
  ...u.toPublic(),
  email: u.email,
  phone: u.getPhone(),
  studentId: u.studentId,
  status: u.status,
  suspendedUntil: u.suspendedUntil,
  warnings: u.warnings,
  driverStatus: u.driverStatus,
  driver: u.driver ? { licenceNumber: u.driver.licenceNumber, vehicle: u.driver.vehicle, hasLicenceDoc: !!u.driver.licenceDoc } : undefined,
  hasStudentIdDoc: !!u.studentIdDoc,
  emailVerified: u.emailVerified,
  phoneVerified: u.phoneVerified,
  isAdmin: u.isAdmin,
  isSuperAdmin: u.isSuperAdmin,
  lateCancellations30d: (u.lateCancellations || []).filter((d) => d > Date.now() - 30 * 864e5).length,
  createdAt: u.createdAt,
});

router.get(
  '/stats',
  ah(async (req, res) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [users, drivers, pendingDrivers, openReports, activeSos, openOffers, tripsToday, completedTrips] = await Promise.all([
      User.countDocuments({ status: { $ne: 'deleted' } }),
      User.countDocuments({ driverStatus: 'approved' }),
      User.countDocuments({ driverStatus: 'pending' }),
      Report.countDocuments({ status: 'open' }),
      SosIncident.countDocuments({ status: 'active' }),
      RideOffer.countDocuments({ status: 'open', departureTime: { $gte: new Date() } }),
      RideOffer.countDocuments({ departureTime: { $gte: today } , status: { $in: ['in_progress', 'completed'] } }),
      RideRequest.countDocuments({ status: 'completed' }),
    ]);
    res.json({ users, drivers, pendingDrivers, openReports, activeSos, openOffers, tripsToday, completedTrips });
  })
);

// ---- Driver approvals ----
router.get(
  '/drivers/pending',
  ah(async (req, res) => {
    const users = await User.find({ driverStatus: 'pending' }).select('+phoneEnc +driver.licenceDoc +studentIdDoc').sort({ updatedAt: 1 });
    res.json({ drivers: users.map(adminUser) });
  })
);

// Decrypted document stream (licence / student ID) — admin only, audited
router.get(
  '/users/:id/documents/:type',
  ah(async (req, res) => {
    const user = await User.findById(req.params.id).select('+driver.licenceDoc +studentIdDoc');
    if (!user) throw notFound('User not found');
    const name = req.params.type === 'licence' ? user.driver?.licenceDoc : req.params.type === 'student-id' ? user.studentIdDoc : null;
    if (!name) throw notFound('Document not found');
    const { buffer, mime } = await readPrivate(name);
    await audit('admin.document_viewed', { actor: req.user._id, target: user._id, targetType: 'User', meta: { type: req.params.type }, req });
    res.set({ 'Content-Type': mime, 'Cache-Control': 'no-store' }).send(buffer);
  })
);

router.post(
  '/drivers/:id/decision',
  ah(async (req, res) => {
    requireFields(req.body, ['decision']);
    const user = await User.findById(req.params.id);
    if (!user || user.driverStatus !== 'pending') throw badRequest('No pending application for this user');
    const { decision, reason } = req.body;
    if (decision === 'approve') {
      user.driverStatus = 'approved';
      user.driverRejectReason = undefined;
      await notifyUser(user._id, 'driver_approved', 'You are now a UniRide driver', 'Your driver application was approved. You can now offer rides.');
    } else if (decision === 'reject' || decision === 'resubmit') {
      if (!reason) throw badRequest('A reason is required');
      user.driverStatus = 'rejected';
      user.driverRejectReason = decision === 'resubmit' ? `Please resubmit: ${reason}` : reason; // E1 unreadable document
      await notifyUser(user._id, 'driver_rejected', decision === 'resubmit' ? 'Please resubmit your documents' : 'Driver application rejected', user.driverRejectReason);
    } else {
      throw badRequest('decision must be approve, reject or resubmit');
    }
    await user.save();
    await audit(`admin.driver_${decision}`, { actor: req.user._id, target: user._id, targetType: 'User', meta: { reason }, req });
    res.json({ user: adminUser(user) });
  })
);

// ---- Reports ----
router.get(
  '/reports',
  ah(async (req, res) => {
    const status = req.query.status || 'open';
    const reports = await Report.find(status === 'all' ? {} : { status }).sort({ createdAt: -1 }).limit(200).populate('reporter reported handledBy', 'name email ratingAvg warnings status');
    const counts = await Report.aggregate([{ $match: { reported: { $in: reports.map((r) => r.reported?._id).filter(Boolean) } } }, { $group: { _id: '$reported', n: { $sum: 1 } } }]);
    const countMap = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
    res.json({ reports: reports.map((r) => ({ ...r.toObject(), reportsAgainstUser: countMap[String(r.reported?._id)] || 0 })) });
  })
);

router.post(
  '/reports/:id/action',
  ah(async (req, res) => {
    requireFields(req.body, ['action']);
    const report = await Report.findById(req.params.id);
    if (!report) throw notFound('Report not found');
    const { action, note, days } = req.body;
    if (!['warn', 'suspend', 'ban', 'dismiss'].includes(action)) throw badRequest('Invalid action');
    if (action !== 'dismiss') {
      const user = await User.findById(report.reported);
      assertCanModerate(req.user, user);
      await moderate(user, action, { days: Number(days) || 7, reason: note || `Action taken on a ${report.category.replace('_', ' ')} report`, actor: req.user._id, req });
    } else {
      await audit('moderation.dismiss', { actor: req.user._id, target: report._id, targetType: 'Report', meta: { note }, req });
    }
    report.status = action === 'dismiss' ? 'dismissed' : 'actioned';
    report.action = action;
    report.adminNote = note;
    report.handledBy = req.user._id;
    report.handledAt = new Date();
    await report.save();
    await notifyUser(report.reporter, 'report_update', 'Update on your report', action === 'dismiss' ? 'We reviewed your report and closed it.' : 'We reviewed your report and took action. Thank you for keeping UniRide safe.');
    res.json({ report });
  })
);

// ---- Users ----
router.get(
  '/users',
  ah(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const filter = { status: { $ne: 'deleted' } };
    if (q) filter.$or = [{ name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { email: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
    if (req.query.status) filter.status = req.query.status;
    const users = await User.find(filter).select('+phoneEnc +driver.licenceDoc +studentIdDoc').sort({ createdAt: -1 }).limit(100);
    res.json({ users: users.map(adminUser) });
  })
);

router.post(
  '/users/:id/action',
  ah(async (req, res) => {
    requireFields(req.body, ['action']);
    const user = await User.findById(req.params.id).select('+phoneEnc');
    if (!user) throw notFound('User not found');
    assertCanModerate(req.user, user);
    if (!['warn', 'suspend', 'ban', 'reactivate'].includes(req.body.action)) throw badRequest('Invalid action');
    await moderate(user, req.body.action, { days: Number(req.body.days) || 7, reason: req.body.reason, actor: req.user._id, req });
    if (['suspend', 'ban'].includes(req.body.action)) {
      await RideOffer.updateMany({ driver: user._id, status: 'open' }, { status: 'cancelled', cancelReason: 'Driver account suspended' });
    }
    res.json({ user: adminUser(user) });
  })
);

// Super admin: grant or remove admin rights
router.post(
  '/users/:id/role',
  requireSuperAdmin,
  ah(async (req, res) => {
    const user = await User.findById(req.params.id).select('+phoneEnc');
    if (!user) throw notFound('User not found');
    if (user.isSuperAdmin) throw badRequest('Super admin rights are managed with SUPER_ADMIN_EMAILS / the create-super-admin script');
    const makeAdmin = !!req.body.admin;
    if (makeAdmin && (!user.emailVerified || !user.phoneVerified)) throw badRequest('Only verified users can become admins');
    user.isAdmin = makeAdmin;
    user.tokenVersion += 1; // new rights take effect at next sign-in
    await user.save();
    await audit(makeAdmin ? 'admin.role_granted' : 'admin.role_removed', { actor: req.user._id, target: user._id, targetType: 'User', req });
    await notifyUser(user._id, 'role', makeAdmin ? 'You are now a UniRide admin' : 'Admin access removed', makeAdmin ? 'You can sign in to the admin console.' : 'Your admin access was removed.');
    res.json({ user: adminUser(user) });
  })
);

// ---- SOS ----
router.get(
  '/sos',
  ah(async (req, res) => {
    const status = req.query.status || 'active';
    const incidents = await SosIncident.find(status === 'all' ? {} : { status })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate({ path: 'user', select: 'name email emergencyContacts +phoneEnc' })
      .populate({ path: 'offer', select: 'origin destination driver departureTime status', populate: { path: 'driver', select: 'name driver.vehicle' } });
    res.json({
      incidents: incidents.map((i) => ({
        ...i.toObject(),
        user: i.user ? { id: i.user._id, name: i.user.name, email: i.user.email, phone: i.user.getPhone(), emergencyContacts: i.user.emergencyContacts } : null,
        lastLocation: i.locations[i.locations.length - 1]?.coordinates,
        locations: undefined,
      })),
    });
  })
);

router.post(
  '/sos/:id/resolve',
  ah(async (req, res) => {
    const incident = await SosIncident.findById(req.params.id);
    if (!incident) throw notFound('Incident not found');
    incident.status = 'resolved';
    incident.resolvedBy = req.user._id;
    incident.resolvedAt = new Date();
    incident.note = req.body.note;
    await incident.save();
    await audit('sos.resolved_by_admin', { actor: req.user._id, target: incident._id, targetType: 'SosIncident', meta: { note: req.body.note }, req });
    emitToAdmins('sos:update', { incidentId: incident._id, status: incident.status });
    res.json({ incident });
  })
);

// ---- Rides overview ----
router.get(
  '/offers',
  ah(async (req, res) => {
    const filter = req.query.status ? { status: req.query.status } : { status: { $in: ['open', 'in_progress'] } };
    const offers = await RideOffer.find(filter).sort({ departureTime: -1 }).limit(100).populate('driver', 'name email');
    res.json({ offers: offers.map((o) => ({ ...o.summary(), driver: o.driver ? { id: o.driver._id, name: o.driver.name, email: o.driver.email } : null })) });
  })
);

// ---- Audit trail ----
router.get(
  '/audit',
  ah(async (req, res) => {
    const filter = {};
    if (req.query.action) filter.action = new RegExp(`^${String(req.query.action).replace(/[^a-z_.]/gi, '')}`);
    if (req.query.target) filter.target = req.query.target;
    const logs = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(300).populate('actor', 'name email');
    res.json({ logs });
  })
);

module.exports = router;
