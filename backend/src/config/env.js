require('dotenv').config();

const list = (v, def = '') => (v || def).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const num = (v, def) => (v === undefined || v === '' ? def : Number(v));

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: num(process.env.PORT, 5000),
  publicUrl: process.env.PUBLIC_URL || `http://localhost:${num(process.env.PORT, 5000)}`,

  mongoUri: process.env.MONGODB_URI,

  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-me',
  accessTokenMinutes: num(process.env.ACCESS_TOKEN_MINUTES, 60),
  refreshTokenDays: num(process.env.REFRESH_TOKEN_DAYS, 30),
  encryptionKey: process.env.ENCRYPTION_KEY, // 64 hex chars (32 bytes) for AES-256

  allowedEmailDomains: list(process.env.ALLOWED_EMAIL_DOMAINS, 'edu.pk'),
  adminEmails: list(process.env.ADMIN_EMAILS),
  // Super admins can also grant / remove admin rights and cannot be moderated by other admins
  superAdminEmails: list(process.env.SUPER_ADMIN_EMAILS),

  university: {
    name: process.env.UNIVERSITY_NAME || 'Punjab Tianjin University of Technology',
    shortName: process.env.UNIVERSITY_SHORT_NAME || 'PTUT',
  },

  googleMapsKey: process.env.GOOGLE_MAPS_API_KEY,

  smtp: {
    host: process.env.SMTP_HOST,
    port: num(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM || 'UniRide <no-reply@uniride.app>',
  },
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID,
    token: process.env.TWILIO_AUTH_TOKEN,
    from: process.env.TWILIO_FROM,
  },

  fare: {
    currency: process.env.CURRENCY || 'PKR',
    perKmRate: num(process.env.FARE_PER_KM, 12), // cost-sharing rate charged per rider-km
    vehicleCostPerKm: num(process.env.VEHICLE_COST_PER_KM, 30), // estimated fuel + wear per vehicle-km (the cap)
  },

  matching: {
    detourKm: num(process.env.DEFAULT_DETOUR_KM, 2),
    windowMinutes: num(process.env.DEFAULT_WINDOW_MINUTES, 20),
  },

  campus: {
    name: process.env.CAMPUS_NAME || 'Main Campus',
    lat: num(process.env.CAMPUS_LAT, 31.5204),
    lng: num(process.env.CAMPUS_LNG, 74.3587),
  },
};

env.isProd = env.nodeEnv === 'production';

module.exports = env;
