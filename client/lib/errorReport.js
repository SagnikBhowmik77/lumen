// Phase P: errors in the browser are reported to the server's error log (and from there to Sentry
// when it is set up). At most 5 a minute; no page text, no message content — just the error
// message, its stack and the page path.
import { API_URL, getToken } from './api';

let installed = false;
let sent = [];

function report(message, stack) {
  const now = Date.now();
  sent = sent.filter((t) => now - t < 60_000);
  if (sent.length >= 5 || !message) return;
  sent.push(now);
  const token = getToken();
  fetch(`${API_URL}/api/client-errors`, {
    method: 'POST', keepalive: true,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ message: String(message).slice(0, 500), stack: String(stack ?? '').slice(0, 4000), path: window.location.pathname }),
  }).catch(() => {});
}

export function installErrorReporting() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => {
    // Errors from other sites' scripts (browser extensions) only say "Script error.": skip them.
    if (!e.error && /^Script error\.?$/.test(e.message)) return;
    report(e.error?.message ?? e.message, e.error?.stack);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    // Network failures the app already shows to the person are not bugs.
    if (r?.name === 'AbortError' || r?.name === 'ApiError') return;
    report(r?.message ?? String(r), r?.stack);
  });
}
