/**
 * Creates demo accounts and a few sample rides so the app can be demonstrated immediately.
 *   npm run seed
 * All demo accounts use the password: UniRide@2026
 */
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const env = require('./config/env');
const connectDB = require('./config/db');
const { User, RideOffer } = require('./models');
const maps = require('./services/maps');
const fare = require('./services/fare');
const { point } = require('./utils/geo');

const PASSWORD = 'UniRide@2026';
const domain = env.allowedEmailDomains[0];

async function upsertUser(data) {
  let user = await User.findOne({ email: data.email });
  if (!user) user = new User({ email: data.email });
  const { phone, ...rest } = data;
  user.set({ ...rest, passwordHash: await bcrypt.hash(PASSWORD, 12), emailVerified: true, phoneVerified: true, status: 'active' });
  user.setPhone(phone);
  await user.save();
  return user;
}

async function main() {
  await connectDB();
  const { lat, lng } = env.campus;

  const admin = await upsertUser({ name: 'UniRide Admin', email: `admin@${domain}`, phone: '+920000000001', isAdmin: true, gender: 'undisclosed' });
  const driver = await upsertUser({
    name: 'Hamza Malik',
    email: `hamza@${domain}`,
    phone: '+920000000002',
    gender: 'male',
    department: 'Computer Science',
    driverStatus: 'approved',
    driver: { licenceNumber: 'LHR-123456', vehicle: { make: 'Suzuki', model: 'Cultus', color: 'White', plate: 'LEA-1234', seats: 3 } },
    emergencyContacts: [{ name: 'Malik Sahib', phone: '+920000000010', relation: 'Father' }],
    ratingAvg: 4.8,
    ratingCount: 12,
  });
  const femaleDriver = await upsertUser({
    name: 'Sara Ahmed',
    email: `sara@${domain}`,
    phone: '+920000000004',
    gender: 'female',
    department: 'Electrical Engineering',
    driverStatus: 'approved',
    driver: { licenceNumber: 'LHR-654321', vehicle: { make: 'Toyota', model: 'Yaris', color: 'Grey', plate: 'LEB-5678', seats: 3 } },
    emergencyContacts: [{ name: 'Ahmed', phone: '+920000000011', relation: 'Brother' }],
  });
  const rider = await upsertUser({
    name: 'Ayesha Khan',
    email: `ayesha@${domain}`,
    phone: '+920000000003',
    gender: 'female',
    department: 'Business',
    emergencyContacts: [{ name: 'Mother', phone: '+920000000012', relation: 'Mother' }],
  });

  // Sample rides from ~14 km and ~18 km out, heading to campus tomorrow morning
  const tomorrow830 = new Date();
  tomorrow830.setDate(tomorrow830.getDate() + 1);
  tomorrow830.setHours(7, 45, 0, 0);
  const samples = [
    { driver, from: [lng - 0.12, lat + 0.05], fromName: 'Demo Town A (north-west)', time: tomorrow830, seats: 3, prefs: {} },
    { driver: femaleDriver, from: [lng + 0.1, lat - 0.06], fromName: 'Demo Town B (south-east)', time: new Date(tomorrow830.getTime() + 15 * 60000), seats: 2, prefs: { sameGenderOnly: true } },
  ];
  await RideOffer.deleteMany({ driver: { $in: [driver._id, femaleDriver._id] }, status: 'open' });
  for (const s of samples) {
    const route = await maps.getRoute(s.from, [lng, lat]);
    await RideOffer.create({
      driver: s.driver._id,
      driverGender: s.driver.gender,
      origin: { address: s.fromName, location: point(...s.from) },
      destination: { address: env.campus.name, location: point(lng, lat) },
      departureTime: s.time,
      route: { type: 'LineString', coordinates: route.coordinates },
      routeSource: route.source,
      distanceKm: Math.round(route.distanceKm * 10) / 10,
      durationMin: Math.round(route.durationMin),
      seatsTotal: s.seats,
      seatsAvailable: s.seats,
      perKmRate: env.fare.perKmRate,
      costCap: fare.costCapFor(route.distanceKm),
      currency: env.fare.currency,
      preferences: { noSmoking: true, ...s.prefs },
    });
  }

  console.log('\nSeed complete. Password for all accounts:', PASSWORD);
  console.table([admin, driver, femaleDriver, rider].map((u) => ({ name: u.name, email: u.email, role: u.isAdmin ? 'admin' : u.driverStatus === 'approved' ? 'driver' : 'rider' })));
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await mongoose.disconnect();
  process.exit(1);
});
