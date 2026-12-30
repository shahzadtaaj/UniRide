// Real-time channel (CI-2): notifications, live trip location, chat, admin SOS feed.
const { Server } = require('socket.io');
const { userFromToken } = require('../middleware/auth');
const { setIO } = require('../services/notify');
const { loadTripFor } = require('../services/trips');
const { ingestDriverLocations, ingestUserLocation } = require('../services/tracking');
const { sendChatMessage } = require('../routes/misc');

function initSockets(httpServer) {
  const io = new Server(httpServer, { cors: { origin: '*' }, pingInterval: 20000, pingTimeout: 20000 });
  setIO(io);

  io.use(async (socket, next) => {
    try {
      const { user, payload } = await userFromToken(socket.handshake.auth?.token);
      if (['banned', 'deleted'].includes(user.status)) return next(new Error('Account inactive'));
      socket.user = user;
      socket.isAdmin = user.isAdmin && payload.adm;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    socket.join(`user:${user._id}`);
    if (socket.isAdmin) socket.join('admins');

    const reply = (ack, data) => typeof ack === 'function' && ack(data);
    const handle = (fn) => async (data = {}, ack) => {
      try {
        reply(ack, { ok: true, ...(await fn(data)) });
      } catch (e) {
        reply(ack, { ok: false, error: e.message });
      }
    };

    socket.on('trip:join', handle(async ({ offerId }) => {
      const trip = await loadTripFor(offerId, user, { allowAdmin: true });
      socket.join(`trip:${offerId}`);
      return { status: trip.offer.status, location: trip.offer.lastLocation?.coordinates };
    }));

    socket.on('trip:leave', ({ offerId } = {}) => socket.leave(`trip:${offerId}`));

    // Driver streams location: { offerId, lng, lat, speed, heading } or { offerId, points: [...] }
    socket.on('trip:location', handle(async ({ offerId, points, ...single }) => {
      const trip = await loadTripFor(offerId, user);
      if (!trip.isDriver || trip.offer.status !== 'in_progress') return {};
      await ingestDriverLocations(trip.offer, user, Array.isArray(points) ? points : [single]);
      return {};
    }));

    // Any user's location while an SOS is active
    socket.on('sos:location', handle(async ({ lng, lat }) => {
      await ingestUserLocation(user, lng, lat);
      return {};
    }));

    socket.on('chat:send', handle(async ({ offerId, text }) => ({ message: await sendChatMessage(user, offerId, text) })));
  });

  return io;
}

module.exports = initSockets;
