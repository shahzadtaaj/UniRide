import { io } from 'socket.io-client';
import { API_URL } from './config';
import { getAccessToken } from './api';

let socket = null;

export function connectSocket() {
  const token = getAccessToken();
  if (!token) return null;
  if (socket) {
    socket.auth = { token };
    if (!socket.connected) socket.connect();
    return socket;
  }
  socket = io(API_URL, { auth: { token }, transports: ['websocket'], reconnection: true, reconnectionDelay: 1000 });
  // token may have been refreshed between reconnects
  socket.io.on('reconnect_attempt', () => {
    socket.auth = { token: getAccessToken() };
  });
  return socket;
}

export const getSocket = () => socket;

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

/** emit with ack + timeout → resolves { ok, ... } */
export function emitAck(event, payload, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!socket?.connected) return resolve({ ok: false, error: 'offline' });
    socket.timeout(timeoutMs).emit(event, payload, (err, res) => resolve(err ? { ok: false, error: 'timeout' } : res));
  });
}
