const { AuditLog } = require('../models');

/** Write a security-relevant event to the immutable audit log (NFR-S10). Never throws. */
async function audit(action, { actor, target, targetType, meta, req } = {}) {
  try {
    await AuditLog.create({ action, actor, target, targetType, meta, ip: req?.ip });
  } catch (e) {
    console.error('[audit] failed to write', action, e.message);
  }
}

module.exports = audit;
