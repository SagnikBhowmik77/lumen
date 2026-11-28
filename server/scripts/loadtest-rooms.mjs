// Phase P: load test for group rooms over Socket.IO.
// Run against the e2e server (fake instant AI, throwaway in-memory database), never the live one:
//   node scripts/e2e-server.mjs            (in another terminal)
//   node scripts/loadtest-rooms.mjs --rooms 10 --members 10 --messages 5
// Each room gets a host and members (all real accounts, signed in over Socket.IO). Every member
// sends messages; the script measures how long each message takes to reach every other member
// (message:new) and how long the AI's reply takes to reach everyone (reply:done).
import { io } from 'socket.io-client';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('base', 'http://localhost:8761').replace(/\/+$/, '');
const ROOMS = Number(arg('rooms', 5));
const MEMBERS = Math.min(Number(arg('members', 5)), 10); // rooms allow 10 members
const MESSAGES = Number(arg('messages', 3));
if (!/localhost|127\.0\.0\.1/.test(BASE) && !process.argv.includes('--not-local-i-know')) {
  console.error('Refusing to load-test a non-local server. Use the e2e server (node scripts/e2e-server.mjs).');
  process.exit(2);
}

const run = Date.now();
let seq = 0;
async function api(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data.error?.code ?? ''}`);
  return data;
}
const account = async () => (await api('POST', '/api/auth/register', { body: { name: `Load ${++seq}`, email: `load-${run}-${seq}@example.com`, password: 'load test password 1' } })).token;
function connect(token) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { auth: { token }, transports: ['websocket'], reconnection: false });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}
const emit = (s, event, payload) => new Promise((resolve) => s.emit(event, payload, resolve));
const pct = (list, p) => (list.length ? list[Math.min(list.length - 1, Math.floor((p / 100) * list.length))] : null);

console.log(`Setting up ${ROOMS} rooms × ${MEMBERS} people…`);
const rooms = [];
for (let r = 0; r < ROOMS; r++) {
  const hostToken = await account();
  const chat = (await api('POST', '/api/chats', { token: hostToken, body: {} })).chat;
  const { token: invite } = await api('POST', `/api/chats/${chat.id}/room/invite`, { token: hostToken });
  const tokens = [hostToken];
  for (let m = 1; m < MEMBERS; m++) {
    const t = await account();
    await api('POST', `/api/rooms/join/${invite}`, { token: t });
    tokens.push(t);
  }
  // Only @mentions get an AI reply, so most messages are person-to-person (like a real room).
  await api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: hostToken, body: { aiMode: 'mention' } });
  const sockets = await Promise.all(tokens.map(connect));
  await Promise.all(sockets.map((s) => emit(s, 'chat:join', { chatId: chat.id })));
  rooms.push({ chatId: chat.id, sockets });
}

const delivery = []; const replies = []; let lost = 0; let errors = 0;
const started = Date.now();
await Promise.all(rooms.map(async ({ chatId, sockets }) => {
  for (let i = 0; i < MESSAGES; i++) {
    for (const [who, sender] of sockets.entries()) {
      const text = i === 0 && who === 0 ? `@lumen hello from room ${chatId.slice(-4)}` : `msg ${i} from ${who} ${Date.now()}`;
      const others = sockets.filter((s) => s !== sender);
      const t0 = Date.now();
      const arrivals = others.map((s) => new Promise((resolve) => {
        const on = (e) => { if (e.chatId === chatId && e.message?.content === text) { s.off('message:new', on); resolve(Date.now() - t0); } };
        s.on('message:new', on);
        setTimeout(() => { s.off('message:new', on); resolve(null); }, 10_000);
      }));
      const replyDone = text.startsWith('@lumen') && others.length ? new Promise((resolve) => {
        const on = (e) => { if (e.chatId === chatId) { others[0].off('reply:done', on); resolve(Date.now() - t0); } };
        others[0].on('reply:done', on);
        setTimeout(() => resolve(null), 20_000);
      }) : null;
      const ack = await emit(sender, 'message:send', { chatId, content: text });
      if (!ack?.ok) errors++;
      for (const ms of await Promise.all(arrivals)) { if (ms == null) lost++; else delivery.push(ms); }
      if (replyDone) { const ms = await replyDone; if (ms != null) replies.push(ms); }
    }
  }
}));
const seconds = (Date.now() - started) / 1000;
delivery.sort((a, b) => a - b); replies.sort((a, b) => a - b);
for (const r of rooms) r.sockets.forEach((s) => s.close());
const sent = ROOMS * MEMBERS * MESSAGES;
console.log(`\n${ROOMS} rooms, ${ROOMS * MEMBERS} people, ${sent} messages in ${seconds.toFixed(1)} s (${(sent / seconds).toFixed(1)} msg/s)`);
console.log(`Delivered to members: ${delivery.length}, lost (10 s timeout): ${lost}, send errors: ${errors}`);
console.log(`Delivery time: p50 ${pct(delivery, 50)} ms, p95 ${pct(delivery, 95)} ms, max ${delivery.at(-1) ?? '-'} ms`);
console.log(`AI reply reached members: p50 ${pct(replies, 50)} ms, p95 ${pct(replies, 95)} ms (${replies.length} replies)`);
process.exit(lost || errors ? 1 : 0);
