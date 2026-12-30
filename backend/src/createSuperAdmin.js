/**
 * Create or promote a super admin (verified, admin, super admin).
 *
 *   npm run create-super-admin -- --email you@students.ptut.pk --name "Your Name" --roll 24-ST-001 --phone +923001234567 [--password "..."]
 *
 * If the account exists it is promoted; --password / --phone are applied only when given.
 * When a new account is created without --password, a strong random password is generated and printed once.
 */
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { User } = require('./models');
const audit = require('./services/audit');

function args() {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) out[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
  return out;
}

function generatePassword() {
  // 16 chars, guaranteed upper, lower, digit and symbol
  const pick = (set) => set[crypto.randomInt(set.length)];
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '@#$%&*!?'];
  const chars = sets.map(pick);
  while (chars.length < 16) chars.push(pick(sets.join('')));
  return chars.sort(() => crypto.randomInt(3) - 1).join('');
}

async function main() {
  const o = args();
  if (!o.email) throw new Error('--email is required');
  const email = String(o.email).trim().toLowerCase();
  await connectDB();

  let user = await User.findOne({ email }).select('+passwordHash');
  const created = !user;
  let password = o.password;
  if (created) {
    if (!o.name || !o.phone) throw new Error('New account: --name and --phone are required');
    password ||= generatePassword();
    user = new User({ email, name: o.name });
  }
  if (o.name) user.name = o.name;
  if (o.roll) user.studentId = String(o.roll).toUpperCase();
  if (o.department) user.department = o.department;
  if (o.gender) user.gender = o.gender;
  if (o.phone) user.setPhone(o.phone);
  if (password) user.passwordHash = await bcrypt.hash(password, 12);
  user.set({ emailVerified: true, phoneVerified: true, isAdmin: true, isSuperAdmin: true, status: 'active', lockUntil: undefined, failedLogins: 0 });
  await user.save();
  await audit('admin.super_admin_set', { target: user._id, targetType: 'User', meta: { created, via: 'cli' } });

  console.log(`\n${created ? 'Created' : 'Updated'} super admin: ${user.name} <${user.email}>${user.studentId ? ` (${user.studentId})` : ''}`);
  if (password && !o.password) console.log(`Password (shown once, save it now): ${password}`);
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error('Error:', e.message);
  await mongoose.disconnect();
  process.exit(1);
});
