// Phase O: the UI step log behind the admin's "journey replay". It records only which page was
// opened and the label of the button / tab / menu item / link pressed. Never message text, never
// anything typed, never chat titles: anything inside an element marked data-private (the chat
// list, the messages, the composer) is skipped. People can switch it off in Settings → General.
import { API_URL, getToken } from './api';

const CLICKABLE = 'button, a[href], [role="tab"], [role="menuitem"], [role="option"], [role="radio"], [role="switch"], summary';
let queue = [];
let session = null;
let timer = null;
let stopFn = null;

const labelOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);

function push(step) {
  queue.push({ t: Date.now(), path: window.location.pathname, name: '', ...step });
  if (queue.length >= 50) flush();
}

export function flush() {
  if (!queue.length || !getToken() || !session) return;
  const steps = queue.splice(0, 100);
  fetch(`${API_URL}/api/me/journey`, {
    method: 'POST', keepalive: true,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ session, steps }),
  }).catch(() => {});
}

export function startJourney() {
  if (stopFn || typeof window === 'undefined') return;
  session = `tab-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  let lastPath = window.location.pathname;
  push({ type: 'page' });
  const onClick = (e) => {
    const el = e.target.closest?.(CLICKABLE);
    if (!el || el.closest('[data-private]')) return;
    push({ type: 'click', name: labelOf(el) });
  };
  const onRoute = () => {
    if (window.location.pathname === lastPath) return;
    lastPath = window.location.pathname;
    push({ type: 'page' });
  };
  // Next.js changes pages with history.pushState; check the path every second and on back/forward.
  const poll = setInterval(onRoute, 1000);
  const onError = () => push({ type: 'error', name: 'Script error' });
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('click', onClick, true);
  window.addEventListener('popstate', onRoute);
  window.addEventListener('error', onError);
  document.addEventListener('visibilitychange', onHide);
  timer = setInterval(flush, 15_000);
  stopFn = () => {
    document.removeEventListener('click', onClick, true);
    window.removeEventListener('popstate', onRoute);
    window.removeEventListener('error', onError);
    document.removeEventListener('visibilitychange', onHide);
    clearInterval(poll); clearInterval(timer);
  };
}

export function stopJourney() {
  flush();
  stopFn?.();
  stopFn = null; session = null; queue = [];
}
