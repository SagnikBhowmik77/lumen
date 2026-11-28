// Phase Z3: sending email (password reset, email confirmation, a parent's consent, welcome, sign-in
// alerts, account deletion). Uses Brevo's free plan over its HTTP API (300 emails a day, no domain
// needed: verify one sender address in Brevo). Off until BREVO_API_KEY and EMAIL_FROM are set; then
// features that need email say so plainly instead of pretending to send.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { emailFor } from './runtime.service.js';

let fetchImpl = (...args) => fetch(...args);
// Tests and the e2e server swap in a fake that records messages instead of sending them.
export function __setEmailFetch(fn) { fetchImpl = fn ?? ((...args) => fetch(...args)); }

export const emailConfigured = () => Boolean(config.email.apiKey && config.email.from);

export function assertEmailConfigured() {
  if (!emailConfigured()) throw new HttpError(503, 'email_not_configured', 'Email is not set up on this server yet, so this cannot be done by email. Please contact the team.');
}

// Sends one template (see data/legal.js and Admin → Settings & content → Email templates).
export async function sendTemplate(kind, to, values) {
  assertEmailConfigured();
  const { subject, text } = emailFor(kind, values);
  const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': config.email.apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: config.email.from, name: config.email.fromName },
      to: [{ email: to.email, ...(to.name && { name: to.name }) }],
      subject,
      textContent: text,
      tags: [kind],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.warn(`Email "${kind}" was not sent: ${res.status} ${detail.slice(0, 200)}`);
    throw new HttpError(502, 'email_failed', 'The email could not be sent just now. Please try again in a few minutes.');
  }
  return true;
}

// For notices that must not block the action (welcome, sign-in alert): failures are only logged.
export async function trySendTemplate(kind, to, values) {
  if (!emailConfigured()) return false;
  try { return await sendTemplate(kind, to, values); } catch { return false; }
}
