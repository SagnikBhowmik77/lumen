// Talks to the Lumen API. The sign-in token lives in localStorage and goes in the Authorization
// header; every error comes back as an ApiError with the server's code and plain-English message.
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8760').replace(/[/]+$/, '');
const TOKEN_KEY = 'lumen.token';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code || 'unknown';
    this.details = body?.error?.details;
  }

  // { field: message } for showing errors next to form fields.
  get fieldErrors() {
    return Object.fromEntries((Array.isArray(this.details) ? this.details : []).map((d) => [d.field, d.message]));
  }
}

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode: stays signed in for this tab only */ }
};

export async function api(path, { method = 'GET', body, form } = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiError(0, { error: { code: 'offline', message: 'Cannot reach Lumen. Check your connection and try again.' } });
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new ApiError(res.status, data);
    // A token that no longer works (logged out elsewhere, expired, disabled): sign out here too.
    if (res.status === 401 || err.code === 'account_disabled') window.dispatchEvent(new CustomEvent('lumen:signed-out', { detail: err.message }));
    // Maintenance mode: the whole app shows the maintenance notice.
    if (err.code === 'maintenance') window.dispatchEvent(new CustomEvent('lumen:maintenance', { detail: err.message }));
    throw err;
  }
  return data;
}

// Counts a browser-only feature (voice, read-aloud, copy) for the admin's usage stats. Never fails.
export function trackEvent(feature) {
  if (!getToken()) return;
  api('/api/me/events', { method: 'POST', body: { feature } }).catch(() => {});
}
