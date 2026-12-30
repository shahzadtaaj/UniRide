const { User } = require('../models');
const audit = require('./audit');
const { notifyUser } = require('./notify');

/**
 * Apply a moderation action to a user (UC-14). Every action is written to the audit log.
 * action: warn | suspend | ban | reactivate
 */
async function moderate(user, action, { days = 7, reason, actor, req, auto = false } = {}) {
  if (action === 'warn') {
    user.warnings += 1;
    await user.save();
    await notifyUser(user._id, 'moderation', 'Warning from UniRide', reason || 'Your account received a warning. Please follow the community guidelines.');
  } else if (action === 'suspend') {
    user.status = 'suspended';
    user.suspendedUntil = new Date(Date.now() + days * 864e5);
    user.tokenVersion += 1; // force re-login
    await user.save();
    await notifyUser(user._id, 'moderation', 'Account suspended', `${reason || 'Your account has been suspended'} — until ${user.suspendedUntil.toDateString()}.`);
  } else if (action === 'ban') {
    user.status = 'banned';
    user.tokenVersion += 1;
    await user.save();
  } else if (action === 'reactivate') {
    user.status = 'active';
    user.suspendedUntil = undefined;
    await user.save();
    await notifyUser(user._id, 'moderation', 'Account reactivated', 'Your UniRide account is active again.');
  } else {
    throw new Error(`Unknown moderation action ${action}`);
  }
  await audit(`moderation.${action}`, { actor, target: user._id, targetType: 'User', meta: { reason, days, auto }, req });
  return user;
}

/**
 * Record a late cancellation (< 30 min before departure, FR-3.6) and enforce UC-13's rule:
 * 3 in 30 days -> warning, 5 in 30 days -> 7-day suspension.
 */
async function recordLateCancellation(userId) {
  const user = await User.findById(userId);
  if (!user) return;
  const cutoff = Date.now() - 30 * 864e5;
  user.lateCancellations = [...(user.lateCancellations || []).filter((d) => d > cutoff), new Date()];
  await user.save();
  const count = user.lateCancellations.length;
  if (count === 3) await moderate(user, 'warn', { reason: 'You have cancelled 3 rides late in the last 30 days. 5 late cancellations lead to a 7-day suspension.', auto: true });
  if (count >= 5 && user.status === 'active') await moderate(user, 'suspend', { days: 7, reason: '5 late cancellations in 30 days', auto: true });
}

module.exports = { moderate, recordLateCancellation };
