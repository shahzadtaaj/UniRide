const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const { PUBLIC_DIR } = require('./middleware/upload');
const { notFoundHandler, errorHandler } = require('./middleware/error');

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://unpkg.com'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        frameSrc: ["'self'", 'blob:'], // PDF licences open in an iframe in the admin console
        upgradeInsecureRequests: env.isProd ? [] : null, // allow plain HTTP on a LAN IP during development
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
if (!env.isProd) app.use(morgan('dev'));

// NFR-S1: refuse plain HTTP in production (behind a TLS-terminating proxy)
if (env.isProd) {
  app.use((req, res, next) => (req.secure || req.headers['x-forwarded-proto'] === 'https' ? next() : res.status(403).json({ error: 'HTTPS required' })));
}

app.get('/health', (req, res) => res.json({ ok: true, service: 'uniride-api', time: new Date() }));

app.use('/uploads', express.static(PUBLIC_DIR, { maxAge: '7d' }));
app.use('/admin', express.static(path.join(__dirname, '..', 'public', 'admin')));
app.use('/static', express.static(path.join(__dirname, '..', 'public')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/drivers', require('./routes/drivers'));
app.use('/api/offers', require('./routes/offers'));
app.use('/api/rides', require('./routes/rides'));
app.use('/api/requests', require('./routes/requests'));
app.use('/api/trips', require('./routes/trips'));
app.use(require('./routes/share')); // /share/:token page + /api/share/:token (public)
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/misc')); // must come first: /api/config is public
app.use('/api', require('./routes/safety'));

app.get('/', (req, res) => res.redirect('/admin'));

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
