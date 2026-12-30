/**
 * Outbound messaging: email (SMTP), SMS (Twilio), push (Expo) and in-app notifications + sockets.
 * When a provider is not configured the message is printed to the server console, so the
 * project runs end-to-end in development without any paid service.
 */
const nodemailer = require('nodemailer');
const env = require('../config/env');
const { Notification, User } = require('../models');

let io = null;
const setIO = (server) => { io = server; };
const getIO = () => io;

const transporter = env.smtp.host
  ? nodemailer.createTransport({ host: env.smtp.host, port: env.smtp.port, secure: env.smtp.port === 465, auth: { user: env.smtp.user, pass: env.smtp.pass } })
  : null;

const providers = { email: !!transporter, sms: !!(env.twilio.sid && env.twilio.token && env.twilio.from) };

async function sendEmail(to, subject, text) {
  if (!transporter) {
    console.log(`\n[email -> ${to}] ${subject}\n${text}\n`);
    return { delivered: false, logged: true };
  }
  try {
    await transporter.sendMail({ from: env.smtp.from, to, subject, text });
    return { delivered: true };
  } catch (e) {
    console.error('[email] failed:', e.message);
    return { delivered: false, error: e.message };
  }
}

async function sendSms(to, body) {
  if (!providers.sms) {
    console.log(`\n[sms -> ${to}] ${body}\n`);
    return { delivered: false, logged: true };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.twilio.sid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${env.twilio.sid}:${env.twilio.token}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: to, From: env.twilio.from, Body: body }),
      });
      if (res.ok) return { delivered: true };
      throw new Error(`Twilio HTTP ${res.status}`);
    } catch (e) {
      if (attempt === 2) {
        console.error('[sms] failed:', e.message);
        return { delivered: false, error: e.message };
      }
      await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
    }
  }
}

async function sendPush(pushToken, title, body, data) {
  if (!pushToken || !pushToken.startsWith('ExponentPushToken')) return;
  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to: pushToken, title, body, data, sound: 'default', priority: 'high' }),
    });
  } catch (e) {
    console.warn('[push] failed:', e.message);
  }
}

/** Store an in-app notification, emit it over the socket and send a push (FR-3.5). */
async function notifyUser(userId, type, title, body, data = {}) {
  const n = await Notification.create({ user: userId, type, title, body, data });
  if (io) io.to(`user:${userId}`).emit('notification', n);
  const user = await User.findById(userId).select('pushToken');
  if (user?.pushToken) sendPush(user.pushToken, title, body, { type, ...data });
  return n;
}

function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}

function emitToAdmins(event, payload) {
  if (io) io.to('admins').emit(event, payload);
}

function emitToTrip(offerId, event, payload) {
  if (io) io.to(`trip:${offerId}`).emit(event, payload);
}

module.exports = { setIO, getIO, providers, sendEmail, sendSms, sendPush, notifyUser, emitToUser, emitToAdmins, emitToTrip };
