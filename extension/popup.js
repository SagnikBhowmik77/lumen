// The popup: reads the page (only when you open it, via activeTab), asks Lumen, keeps the
// conversation for this tab and page, and links to the full chat in the app.
import { api, getSettings, originPattern, renderMarkdown } from './lib.js';

const $ = (id) => document.getElementById(id);
const show = (id) => { for (const s of ['setup', 'blocked', 'ask']) $(s).hidden = s !== id; };
let tab;
let page = { title: '', text: '', selection: '' };
let state = { chatId: null, openUrl: null, turns: [] };
let busy = false;
const key = () => `chat:${tab.id}:${tab.url}`;

function bubble(q) { const d = document.createElement('div'); d.className = 'q'; d.textContent = q; $('thread').append(d); return d; }
function answer(md) { const d = document.createElement('div'); d.className = 'reply'; d.innerHTML = renderMarkdown(md); $('thread').append(d); return d; }
function thinking() {
  const d = document.createElement('div'); d.className = 'thinking'; d.setAttribute('role', 'status');
  const orb = document.createElement('span'); orb.className = 'orb'; orb.setAttribute('aria-hidden', 'true');
  d.append(orb, 'Reading the page…'); $('thread').append(d); return d;
}
const scrollEnd = () => { $('thread').scrollTop = $('thread').scrollHeight; };

function setUsage(u) {
  if (!u) return;
  $('usage').textContent = u.remaining === null ? 'No daily limit' : `${u.remaining} message${u.remaining === 1 ? '' : 's'} left today`;
}
function setError(msg) { $('error').hidden = !msg; $('error').textContent = msg || ''; }

async function readPage() {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const root = document.querySelector('article, main, [role="main"]') || document.body;
      const text = (root?.innerText || document.body?.innerText || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      return { title: document.title || '', text: text.slice(0, 60000), selection: String(window.getSelection() || '').trim().slice(0, 8000) };
    },
  });
  return result;
}

async function ask(question) {
  question = question.trim();
  if (!question || busy) return;
  busy = true; setError(''); $('send').disabled = true;
  const q = bubble(question); const wait = thinking(); scrollEnd();
  $('question').value = '';
  try {
    const body = state.chatId
      ? { question, url: tab.url, chatId: state.chatId }
      : { question, url: tab.url, title: page.title.slice(0, 200), text: page.text, selection: page.selection };
    const r = await api('/api/v1/page', { method: 'POST', body });
    wait.remove();
    const content = r.reply?.status === 'error' ? `Sorry, that reply failed: ${r.reply.error?.message || 'please try again'}.` : (r.reply?.content || 'No reply.');
    answer(content);
    state = { chatId: r.chatId, openUrl: r.openUrl, turns: [...state.turns, { q: question, a: content }] };
    await chrome.storage.session.set({ [key()]: state });
    $('open').href = r.openUrl; $('open').hidden = false;
    $('selection').hidden = true; page.selection = '';
    setUsage(r.usage);
  } catch (err) {
    wait.remove(); q.remove(); // it was not sent: put the words back
    $('question').value = question;
    setError(err.status === 401 ? 'Your API key was refused. Check it in the extension settings.' : err.message);
  } finally {
    busy = false; $('send').disabled = false; scrollEnd(); $('question').focus();
  }
}

async function main() {
  $('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('open-setup').addEventListener('click', () => chrome.runtime.openOptionsPage());
  const settings = await getSettings();
  const allowed = settings.apiKey && await chrome.permissions.contains({ origins: [originPattern(settings.apiUrl)] });
  if (!allowed) { show('setup'); return; }

  // ?tab=<id> opens the popup for a given tab (used when it runs in its own tab, e.g. in tests).
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  if (forced) tab = await chrome.tabs.get(forced).catch(() => null);
  else [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:/.test(tab.url)) { show('blocked'); return; }
  try { page = await readPage(); } catch { show('blocked'); return; }

  // A right-click "Ask Lumen about …" passes its selection here.
  const { pending } = await chrome.storage.session.get('pending');
  if (pending?.tabId === tab.id && pending.selection) page.selection = pending.selection;
  await chrome.storage.session.remove('pending');

  show('ask');
  const host = new URL(tab.url).hostname;
  $('page-title').textContent = page.title || host;
  $('page-host').textContent = host;
  if (page.selection) {
    $('selection').hidden = false;
    $('selection').textContent = `“${page.selection}”`;
    $('question').placeholder = 'Ask about the selected words…';
  }

  state = (await chrome.storage.session.get(key()))[key()] ?? state;
  for (const t of state.turns) { bubble(t.q); answer(t.a); }
  if (state.openUrl) { $('open').href = state.openUrl; $('open').hidden = false; }
  scrollEnd();

  $('form').addEventListener('submit', (e) => { e.preventDefault(); ask($('question').value); });
  $('question').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask($('question').value); } });
  for (const c of $('chips').querySelectorAll('button')) c.addEventListener('click', () => ask(c.textContent));
  $('question').focus();
  api('/api/v1/me').then((me) => setUsage(me.usage)).catch(() => {});
}

main();
