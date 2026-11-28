// Phase R: connect Google (Calendar, Gmail drafts, Drive) and Notion.
//   OAuth in the browser; the tokens are stored encrypted and refreshed when they run out. Each
//   provider stays off (403 not_configured) until its keys are set:
//     Google: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (the same client as "Sign in with Google",
//       with the Calendar, Gmail and Drive APIs switched on and these scopes on its consent screen)
//     Notion: NOTION_CLIENT_ID / NOTION_CLIENT_SECRET (a public integration)
//   Redirect addresses: <API_URL>/api/integrations/google/callback and …/notion/callback.
//   What they do: add a reply's event to Google Calendar, save a reply as a Gmail draft (never
//   sends), import a Drive file or a Notion page into the knowledge base.
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Integration } from '../models/index.js';
import { decryptKey, encryptKey } from './aiKey.service.js';

let fetcher = (...a) => fetch(...a);
export function __setIntegrationFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }

export const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/drive.readonly'];
const NOTION_VERSION = '2022-06-28';
const google = () => config.oauth.google;
const notion = () => config.integrations.notion;
export const configured = { google: () => Boolean(google().clientId && google().clientSecret), notion: () => Boolean(notion().clientId && notion().clientSecret) };
const NAME = { google: 'Google', notion: 'Notion' };
const redirectUri = (provider) => `${config.apiUrl}/api/integrations/${provider}/callback`;
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

async function json(res, what) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = body.error?.message ?? body.message ?? (typeof body.error === 'string' ? body.error : '');
    throw new HttpError(502, 'provider_error', `${what} failed (${res.status}${why ? `: ${clip(why, 120)}` : ''})`);
  }
  return body;
}

export async function integrationStatus(user) {
  const rows = await Integration.find({ user: user._id }).lean();
  const of = (p) => rows.find((r) => r.provider === p);
  const view = (p) => ({ configured: configured[p](), connected: Boolean(of(p)), account: of(p)?.account ?? '' });
  return { google: view('google'), notion: view('notion') };
}

// The address that opens the provider's consent screen.
export function startUrl(user, provider) {
  if (!configured[provider]?.()) throw new HttpError(403, 'not_configured', `${NAME[provider]} is not set up on this server yet`);
  const state = jwt.sign({ purpose: 'integration', sub: String(user._id), p: provider }, config.jwt.secret, { algorithm: 'HS256', expiresIn: '10m', issuer: config.jwt.issuer });
  if (provider === 'google') {
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: google().clientId, redirect_uri: redirectUri('google'), response_type: 'code', scope: GOOGLE_SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
    })}`;
  }
  return `https://api.notion.com/v1/oauth/authorize?${new URLSearchParams({ client_id: notion().clientId, response_type: 'code', owner: 'user', redirect_uri: redirectUri('notion'), state })}`;
}

async function tokenRequest(provider, params) {
  if (provider === 'google') {
    return json(await fetcher('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: google().clientId, client_secret: google().clientSecret, ...params }),
    }), 'Google sign-in');
  }
  const basic = Buffer.from(`${notion().clientId}:${notion().clientSecret}`).toString('base64');
  return json(await fetcher('https://api.notion.com/v1/oauth/token', {
    method: 'POST', headers: { authorization: `Basic ${basic}`, 'content-type': 'application/json', 'notion-version': NOTION_VERSION },
    body: JSON.stringify(params),
  }), 'Notion sign-in');
}

// The provider sends the browser back to the API with a code. Nothing is stored here: the code
// goes on to the app page, which finishes while signed in (finishConnect). So a consent link made
// by someone else can never attach this person's Google / Notion account to that someone's Lumen.
export function callbackRedirect(provider, { code, state, error }) {
  const q = error ? { provider, error: String(error).slice(0, 60) } : { provider, code: String(code ?? '').slice(0, 2000), state: String(state ?? '').slice(0, 2000) };
  return `${config.appUrl}/automations?tab=connections&${new URLSearchParams(q)}`;
}

// Signed in: swaps the code for tokens, only if the state was made for this same person.
export async function finishConnect(user, provider, { code, state }) {
  if (!configured[provider]?.()) throw new HttpError(403, 'not_configured', `${NAME[provider]} is not set up on this server yet`);
  let claims;
  try { claims = jwt.verify(String(state ?? ''), config.jwt.secret, { algorithms: ['HS256'], issuer: config.jwt.issuer }); } catch {
    throw new HttpError(400, 'expired', 'That connection attempt ran out. Please try again.');
  }
  if (claims.purpose !== 'integration' || claims.p !== provider || claims.sub !== String(user._id) || !code) {
    throw new HttpError(400, 'bad_state', 'That connection link was not started from this account. Please try again.');
  }
  try {
    let account; let tok;
    if (provider === 'google') {
      tok = await tokenRequest('google', { code, redirect_uri: redirectUri('google'), grant_type: 'authorization_code' });
      const info = await json(await fetcher('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tok.access_token}` } }), 'Google account');
      account = info.email ?? '';
    } else {
      tok = await tokenRequest('notion', { grant_type: 'authorization_code', code, redirect_uri: redirectUri('notion') });
      account = tok.workspace_name ?? 'Notion';
    }
    await Integration.findOneAndUpdate({ user: user._id, provider }, {
      $set: {
        account, scopes: String(tok.scope ?? '').split(' ').filter(Boolean), accessCipher: encryptKey(tok.access_token),
        expiresAt: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : null, ...(tok.refresh_token && { refreshCipher: encryptKey(tok.refresh_token) }),
      },
    }, { upsert: true });
    return { provider, account };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.warn(`Integration ${provider}: ${err.message}`);
    throw new HttpError(502, 'provider_error', `${NAME[provider]} could not be connected`);
  }
}

export async function disconnect(user, provider) {
  const row = await Integration.findOneAndDelete({ user: user._id, provider });
  if (!row) throw new HttpError(404, 'not_connected', 'Not connected');
  // Google lets an app hand its access back; best effort.
  if (provider === 'google') {
    const token = decryptKey(row.refreshCipher) || decryptKey(row.accessCipher);
    if (token) await fetcher(`https://oauth2.googleapis.com/revoke?${new URLSearchParams({ token })}`, { method: 'POST' }).catch(() => {});
  }
}

// A working access token (refreshed when it has run out).
async function tokenFor(user, provider) {
  if (!configured[provider]()) throw new HttpError(403, 'not_configured', `${NAME[provider]} is not set up on this server yet`);
  const row = await Integration.findOne({ user: user._id, provider });
  if (!row) throw new HttpError(409, 'not_connected', `Connect ${NAME[provider]} first (Automations → Connections)`);
  if (!row.expiresAt || row.expiresAt > new Date(Date.now() + 60_000)) {
    const t = decryptKey(row.accessCipher);
    if (t) return t;
  }
  const refresh = decryptKey(row.refreshCipher);
  if (!refresh) throw new HttpError(409, 'reconnect', 'Please connect again (the permission ran out)');
  const tok = await tokenRequest(provider, provider === 'google' ? { refresh_token: refresh, grant_type: 'refresh_token' } : { grant_type: 'refresh_token', refresh_token: refresh });
  row.accessCipher = encryptKey(tok.access_token);
  row.expiresAt = tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : null;
  if (tok.refresh_token) row.refreshCipher = encryptKey(tok.refresh_token);
  await row.save();
  return tok.access_token;
}

// Before spending an AI request on something that needs the provider: fails the same way as use.
export async function assertConnected(user, provider) {
  await tokenFor(user, provider);
}

// ---------------------------------------------------------------------------------------------
// Google

// event: { title, start, end, allDay, location, details } as made by extras.eventFromMessage.
export async function addCalendarEvent(user, event) {
  const token = await tokenFor(user, 'google');
  const when = (v) => (event.allDay ? { date: String(v).slice(0, 10) } : { dateTime: v, timeZone: config.timeZone });
  const body = { summary: clip(event.title, 200), location: clip(event.location, 300), description: clip(`${event.details ?? ''}\n\nAdded from Lumen.`, 4000), start: when(event.start), end: when(event.end || event.start) };
  const r = await json(await fetcher('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), 'Google Calendar');
  return { id: r.id, link: r.htmlLink };
}

const mimeWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`);
// A draft only: nothing is ever sent from Lumen.
export async function gmailDraft(user, { to = '', subject, body }) {
  if (to && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to)) throw new HttpError(400, 'bad_email', 'That email address does not look right');
  const token = await tokenFor(user, 'google');
  const mail = [...(to ? [`To: ${to}`] : []), `Subject: ${mimeWord(clip(subject, 200))}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(body).toString('base64')].join('\r\n');
  const r = await json(await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { raw: Buffer.from(mail).toString('base64url') } }),
  }), 'Gmail');
  return { id: r.id, link: 'https://mail.google.com/mail/#drafts' };
}

const DRIVE_TYPES = ['application/vnd.google-apps.document', 'application/vnd.google-apps.spreadsheet', 'text/plain', 'text/markdown', 'application/pdf'];
export async function driveFiles(user, { q = '' } = {}) {
  const token = await tokenFor(user, 'google');
  const query = ['trashed = false', `(${DRIVE_TYPES.map((t) => `mimeType = '${t}'`).join(' or ')})`, ...(q ? [`name contains '${q.replace(/['\\]/g, '')}'`] : [])].join(' and ');
  const r = await json(await fetcher(`https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q: query, fields: 'files(id,name,mimeType,modifiedTime)', pageSize: '25', orderBy: 'modifiedTime desc' })}`, {
    headers: { authorization: `Bearer ${token}` },
  }), 'Google Drive');
  return (r.files ?? []).map((f) => ({ id: f.id, name: f.name, type: f.mimeType, modifiedAt: f.modifiedTime }));
}

async function driveText(token, id) {
  const meta = await json(await fetcher(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size`, { headers: { authorization: `Bearer ${token}` } }), 'Google Drive');
  let text;
  if (meta.mimeType === 'application/vnd.google-apps.document' || meta.mimeType === 'application/vnd.google-apps.spreadsheet') {
    const as = meta.mimeType.endsWith('document') ? 'text/plain' : 'text/csv';
    const res = await fetcher(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(as)}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new HttpError(502, 'provider_error', `Google Drive export failed (${res.status})`);
    text = await res.text();
  } else if (DRIVE_TYPES.includes(meta.mimeType)) {
    if (Number(meta.size ?? 0) > 10 * 1024 * 1024) throw new HttpError(413, 'too_large', 'That file is over 10 MB');
    const res = await fetcher(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new HttpError(502, 'provider_error', `Google Drive download failed (${res.status})`);
    if (meta.mimeType === 'application/pdf') {
      const { extractPages } = await import('./document.service.js');
      text = (await extractPages(Buffer.from(await res.arrayBuffer()))).join('\n');
    } else text = await res.text();
  } else throw new HttpError(400, 'unsupported_file', 'Only Google Docs, Sheets, text files and PDFs can be imported');
  return { name: meta.name, text: text.trim() };
}

// ---------------------------------------------------------------------------------------------
// Notion

function notionTitle(page) {
  const prop = Object.values(page.properties ?? {}).find((v) => v.type === 'title');
  return (prop?.title ?? []).map((t) => t.plain_text).join('') || 'Untitled';
}

export async function notionPages(user, { q = '' } = {}) {
  const token = await tokenFor(user, 'notion');
  const r = await json(await fetcher('https://api.notion.com/v1/search', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'notion-version': NOTION_VERSION },
    body: JSON.stringify({ query: q, filter: { property: 'object', value: 'page' }, page_size: 20 }),
  }), 'Notion');
  return (r.results ?? []).map((p) => ({ id: p.id, name: notionTitle(p), modifiedAt: p.last_edited_time, url: p.url }));
}

async function notionText(token, id) {
  const headers = { authorization: `Bearer ${token}`, 'notion-version': NOTION_VERSION };
  const page = await json(await fetcher(`https://api.notion.com/v1/pages/${encodeURIComponent(id)}`, { headers }), 'Notion');
  const lines = [];
  let cursor;
  for (let i = 0; i < 5; i++) {
    const r = await json(await fetcher(`https://api.notion.com/v1/blocks/${encodeURIComponent(id)}/children?${new URLSearchParams({ page_size: '100', ...(cursor && { start_cursor: cursor }) })}`, { headers }), 'Notion');
    for (const b of r.results ?? []) {
      const text = (b[b.type]?.rich_text ?? []).map((t) => t.plain_text).join('');
      if (!text) continue;
      const prefix = { heading_1: '# ', heading_2: '## ', heading_3: '### ', bulleted_list_item: '- ', numbered_list_item: '1. ', to_do: b.to_do?.checked ? '- [x] ' : '- [ ] ', quote: '> ' }[b.type] ?? '';
      lines.push(b.type === 'code' ? `\`\`\`\n${text}\n\`\`\`` : prefix + text);
    }
    if (!r.has_more) break;
    cursor = r.next_cursor;
  }
  return { name: notionTitle(page), text: lines.join('\n'), url: page.url };
}

// Imports a Drive file or a Notion page into the knowledge base (text kept, embedded).
export async function importToKnowledge(user, { provider, id }) {
  const token = await tokenFor(user, provider);
  const { name, text, url = '' } = provider === 'google' ? await driveText(token, id) : await notionText(token, id);
  if (!text) throw new HttpError(400, 'empty', 'That file has no text');
  const { addKnowledge } = await import('./brain.service.js');
  return addKnowledge(user, { kind: 'snippet', title: clip(name, 118) || 'Imported', text: text.slice(0, 7990), url: url.startsWith('https://') ? url : '', tags: [provider === 'google' ? 'drive' : 'notion'] });
}

export async function removeIntegrationData(userId) {
  await Integration.deleteMany({ user: userId });
}
