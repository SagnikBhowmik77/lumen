// One live connection per signed-in tab (Socket.IO): replies stream in over it.
import { io } from 'socket.io-client';
import { API_URL, getToken } from './api';

let socket = null;

export function getSocket() {
  if (socket) return socket;
  socket = io(API_URL, {
    // Read fresh on every (re)connect, so a new login is picked up.
    auth: (cb) => cb({ token: getToken() }),
    transports: ['websocket'],
  });
  return socket;
}

export function closeSocket() {
  socket?.disconnect();
  socket = null;
}

// Emit with an acknowledgement, as a promise: resolves the server's { ok, ... } answer.
export const ask = (event, payload) => new Promise((resolve) => {
  getSocket().timeout(15000).emit(event, payload, (err, answer) => {
    resolve(err ? { ok: false, error: { code: 'timeout', message: 'Lumen did not answer in time. Try again.' } } : answer);
  });
});
