// Settings: the API key and addresses. "Save and connect" asks Chrome for access to that one
// server (optional host permission), then checks the key with GET /api/v1/me.
import { DEFAULTS, api, getSettings, originPattern } from './lib.js';

const $ = (id) => document.getElementById(id);
const status = (text, ok = false) => { $('status').textContent = text; $('status').className = ok ? 'ok' : 'muted'; };

async function load() {
  const s = await getSettings();
  $('apiKey').value = s.apiKey; $('apiUrl').value = s.apiUrl; $('appUrl').value = s.appUrl;
  $('dev-link').href = `${s.appUrl}/?settings=developers`;
}

$('appUrl').addEventListener('input', () => { try { $('dev-link').href = `${new URL($('appUrl').value).origin}/?settings=developers`; } catch { /* typing */ } });

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const apiKey = $('apiKey').value.trim();
  const apiUrl = ($('apiUrl').value.trim() || DEFAULTS.apiUrl).replace(/\/+$/, '');
  const appUrl = ($('appUrl').value.trim() || DEFAULTS.appUrl).replace(/\/+$/, '');
  if (!/^lmn_[0-9a-f]{8}_[\w-]{32}$/.test(apiKey)) { status('That does not look like a Lumen API key (it starts with lmn_).'); return; }
  let origin;
  try { origin = originPattern(apiUrl); } catch { status('The server address is not a valid web address.'); return; }
  // Must run straight from the click (user gesture).
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) { status('Chrome did not allow access to that server, so the extension cannot reach it.'); return; }
  await chrome.storage.local.set({ apiKey, apiUrl, appUrl });
  status('Checking…');
  try {
    const me = await api('/api/v1/me');
    const left = me.usage?.remaining === null ? 'no daily limit' : `${me.usage.remaining} messages left today`;
    status(`Connected as ${me.name} · ${left}.`, true);
  } catch (err) {
    status(err.status === 401 ? 'The key was refused. Create a new one in Lumen and paste it again.' : err.message);
  }
});

load();
