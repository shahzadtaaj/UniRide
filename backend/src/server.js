const http = require('http');
const env = require('./config/env');
const connectDB = require('./config/db');
const app = require('./app');
const initSockets = require('./sockets');
const { startScheduler } = require('./jobs/scheduler');
const { providers } = require('./services/notify');

async function main() {
  await connectDB();
  const server = http.createServer(app);
  initSockets(server);
  startScheduler();
  server.listen(env.port, '0.0.0.0', () => {
    console.log(`[UniRide] API listening on http://localhost:${env.port}`);
    console.log(`[UniRide] Admin console: http://localhost:${env.port}/admin`);
    console.log(`[UniRide] Allowed email domains: ${env.allowedEmailDomains.join(', ')}`);
    if (!providers.email || !providers.sms) console.log('[UniRide] Email/SMS provider not configured — codes and alerts are printed in this console.');
    if (!env.googleMapsKey) console.log('[UniRide] GOOGLE_MAPS_API_KEY not set — using OpenStreetMap (OSRM / Nominatim) for routes and search.');
  });
}

main().catch((e) => {
  console.error('[UniRide] Failed to start:', e.message);
  process.exit(1);
});
