// Background housekeeping. Runs every minute inside the API process.
const { RideRequest, RideOffer, ShareLink } = require('../models');
const { notifyUser } = require('../services/notify');

// FR-3.7: pending requests not answered in time auto-expire (UC-05 E2)
async function expireRequests() {
  const due = await RideRequest.find({ status: 'pending', expiresAt: { $lte: new Date() } }).populate('offer', 'departureTime');
  for (const r of due) {
    const updated = await RideRequest.findOneAndUpdate({ _id: r._id, status: 'pending' }, { status: 'expired' });
    if (!updated) continue;
    await notifyUser(r.rider, 'request_expired', 'Request expired', 'The driver did not respond in time. Search again to see other rides.', { requestId: String(r._id) });
  }
  return due.length;
}

// Offers whose departure passed long ago without starting are closed
async function closeStaleOffers() {
  const cutoff = new Date(Date.now() - 2 * 3600e3);
  const stale = await RideOffer.find({ status: 'open', departureTime: { $lt: cutoff } });
  for (const o of stale) {
    o.status = 'cancelled';
    o.cancelReason = 'Not started — expired automatically';
    await o.save();
    await RideRequest.updateMany({ offer: o._id, status: { $in: ['pending', 'accepted'] } }, { status: 'expired', cancelledBy: 'system' });
  }
  // Safety net: trips left "in progress" for 12+ hours are completed
  const stuck = await RideOffer.find({ status: 'in_progress', startedAt: { $lt: new Date(Date.now() - 12 * 3600e3) } });
  for (const o of stuck) {
    o.status = 'completed';
    o.completedAt = new Date();
    await o.save();
    await RideRequest.updateMany({ offer: o._id, status: 'boarded' }, { status: 'completed', droppedAt: new Date() });
    await ShareLink.updateMany({ offer: o._id }, { expiresAt: new Date() });
  }
}

function startScheduler() {
  const tick = async () => {
    try {
      await expireRequests();
      await closeStaleOffers();
    } catch (e) {
      console.error('[scheduler]', e.message);
    }
  };
  tick();
  return setInterval(tick, 60 * 1000);
}

module.exports = { startScheduler, expireRequests, closeStaleOffers };
