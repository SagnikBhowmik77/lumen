# Lumen — full feature roadmap

Asked for on 2026-11-24: every feature in the user's list, nothing left out. Same rules as PLAN.md:
real data only, free tiers only, one phase at a time (backend first, then app, then browser-checked),
keys asked for right before the phase that needs them. Each phase ends with tests + Playwright specs.

Already in the app (kept, extended where listed): .ics calendar export, PDFs shared in group rooms,
cached repeated questions (per user), read-aloud, screen-reader labels on most controls.

## Phases

**A. Foundations** (other phases depend on these) — DONE 2026-11-24: 158 server tests, 14 browser tests,
Postman 75 requests; VAPID keys + AI_KEY_SECRET in server/.env (copy to Render on deploy)
- Feature flags (on for everyone / some users / admins), announcement banner, maintenance mode with a message
- Notifications: in-app inbox + installable PWA with Web Push (VAPID keys generated locally, free)
- Scheduler for timed jobs (future messages, queued questions, digests, expiring memories, flashcard
  reviews, "future you" letters, auto-delete)
- Bring your own Gemini key (stored encrypted, unlimited messages for that user)
- Per-feature usage events (feeds admin stats later)

**B. Chat experience** — DONE 2026-11-24: 167 server tests, 22 browser tests, Postman 101 requests
(86/86 checks); live check with real Gemini (Shorter rewrite → new version 2/2). Images and Word files
dropped on the chat are refused with a clear message until phase C.
- Thread replies (side thread, merge a summary back), fork a chat from a message, pin messages in a chat
- Reactions ❤️ 😂 🤯 (also in admin stats), question navigator, read time + word count on long replies
- Streaming speed (fast / natural / instant), draft autosave, drag-and-drop files anywhere, long paste becomes an attachment
- Keyboard shortcuts (Ctrl+K, Ctrl+Shift+O, Esc), bookmarks + Saved page, temporary (incognito) chat
- Export Markdown / PDF / TXT, public read-only share link (snapshot) with an "AI-generated" watermark
- Version diff between ‹ 1/2 ›, highlight-to-ask, quick rewrite chips (Shorter · Simpler · More formal · Bullets · Translate)
- Complexity slider (ELI10 → Expert), ✨ Improve prompt coach, prompt library + slash commands

**C. Inputs and sources** — DONE 2026-11-24: 177 server tests, 28 browser tests, Postman 110 requests
(94/94). Live: receipt photo read correctly ("Rs 100"); web search → Google refused on the free key →
Wikipedia keywords found "Howrah Bridge" (1943). Google Search grounding needs a billing-enabled key;
it is used automatically when the key allows it.
- Image input (photos, screenshots, receipts), DOCX / TXT / CSV, images of pages (OCR by Gemini)
- Web page URLs and YouTube links (transcript), web search with source chips (Gemini Google Search grounding)
- Canvas side panel for long code / essays with edits to a selected part

**D. Rendering and tools in replies** — DONE 2026-11-24: 181 server tests, 30 browser tests, Postman 115
requests (96/96). Live: Open-Meteo Siliguri 20.3°C, Frankfurter EUR→INR 101.6395, real Gemini answered
"weather in Darjeeling right now?" with a live weather card instead of guessing. Cricket waits for
CRICKET_API_KEY (shows "not set up yet"). Diagrams zoom, go full screen and download as SVG.
- Math with KaTeX, Mermaid diagrams, charts, mind maps (interactive)
- Run JavaScript / Python in the browser (Pyodide) with output under the block
- Table → CSV / Excel download
- Mini-apps in replies from a fixed safe set: unit converter, EMI calculator, timer, checklist, poll
- Weather (Open-Meteo, no key), currency (Frankfurter, no key), cricket scores (needs a free key)

**E. Trust and Indian languages** — BUILT 2026-11-24: 185 server tests, 34 browser tests, Postman 120
requests (101/101). Live (second try, same day): fact check by gemini-3.5-flash-lite on a
gemini-3.6-flash reply → "agree, high confidence"; "Explain to my parents" gave a warm simple Bengali
WhatsApp message. Live finding fixed: asking for Devanagari on plain English gave English back, so
English replies now get "use 🌐 Translate" (script change is for Banglish/Hinglish and native scripts).
Hands-free test found and fixed a bug (it stopped itself when the first spoken question created the
chat). Hands-free with a real microphone is untested (the browser pane has none).
- Cross-model fact check badge (✓ Checked / ⚠ disagreed on X), "Why did it say that?" panel, confidence flags
- Script toggle (Bangla/Devanagari ⇄ Roman), "Explain to my parents" (simple Bengali/Hindi, WhatsApp-ready)
- Mixed-language voice, regional voice choice + read-aloud speed, hands-free voice conversation

**F. Organization and your data**
- Projects / folders with shared instructions and files, per-chat language override
- Auto-delete after 30 / 90 / 365 days, "Download all my data" (JSON), import ChatGPT exports

**G. Modes and personas** — DONE 2026-11-24: 192 server tests, 40 browser tests, Postman 130 requests
(110/110). Live: exam mode (WBBSE, 2 marks) gave a 73-word answer with bold keywords, the equation and
an "Examiner tip".
- Persona duel (side by side), devil's advocate toggle, shareable personas (link)
- Study mode (hints, not answers), exam prep (CBSE, WBBSE, JEE, NEET, UPSC; mark-wise length), writing feedback (inline comments)
- Time-travel chat, roleplay practice with score + feedback, language-exchange partner, debate trainer
- Story builder (3 choices per step), recipe mode (fridge photo, servings scaler), WhatsApp-forward fact check
- Frustration detection, emoji level (none / some / lots)

**H. Learning tools** — DONE 2026-11-24: 199 server tests, 46 browser tests, Postman 144 requests
(120/120). Live: a drawn worked solution "3x − 5 = 16 → 3x = 16 − 5 → 3x = 11 → x = 11/3" was read
from the photo by Gemini, which marked line 1 as the first mistake ("add 5, not subtract") and gave
x = 7. New 🎓 Learn page (sidebar), chat ⋯ menu "make notes / flashcards / quiz", and "📒 Add to
vocabulary" when 1-3 words are selected in a reply. Review reminders are push/inbox notifications.
- Chat → notes / to-dos / flashcards, quiz me (from chat or PDF), spaced-repetition flashcards (1, 3, 7 days)
- "Show me where I went wrong" on a photo of a solution, Pomodoro timer, vocabulary builder

**I. Memory and time** — DONE 2026-11-24: 206 server tests, 50 browser tests, Postman 158 requests
(134/134). Live: typed "Remind me in 2 minutes to drink a glass of water" → Gemini worked out the time,
the reminder card was confirmed, and at 11:46 pm the reminder appeared by itself in the open chat
with a 🔔 notification. Live finding fixed: the model claimed it had set the reminder itself; it now
points to the card (checked again in Banglish). New 🕰 page: memory timeline, reminders, "future you"
letters (sealed), daily digest (opt-in, no AI request), private encrypted mood journal with
Tele-MANAS 14416 / iCall / 112 shown after low days or crisis words.
- Expiring memories, conflict check, memory timeline, future message ("message me on Friday")
- "Future you" letter (3 months), daily digest, private mood journal with gentle wellbeing resources

**J. Group rooms** — DONE 2026-11-25: 213 server tests, 53 browser tests, Postman 170 requests
(146/146). Live: in a "Friends" room (AI only when @mentioned) four messages were posted with no AI
cost; "Catch me up" told Asha "For you: book the cab for 8 PM"; the decision helper found "Where
should we go for Saturday dinner?" with fair pros/cons and a poll; a pasted Peter Cat bill was read
(3 items, CGST+SGST = ₹109) and split exactly (₹1,481 / ₹808 = ₹2,289). Found and fixed while
testing: an anonymous question still told the AI who asked (system prompt) — now it does not.
- Catch me up, AI only when @mentioned, decision helper + poll, roles (host sets persona + room AI limit)
- Room templates (Study group, Trip, Project, Friends), shared to-do list, end-of-day recap
- Anonymous questions, host/teacher mode (answer host only, pause AI), per-member translation
- Bill splitter (paste or photo), story builder voting

**K. Free-quota features** — DONE 2026-11-25: 219 server tests, 56 browser tests. Live: Asha asked
"What is the capital of Meghalaya?" (gemini-3.6-flash: Shillong); Ravi asked "what is the capital of
meghalaya" and got the shared answer in 1.6 s with 0 messages used and the "why" panel saying so.
Low-quota mode on: gemini-3.5-flash-lite, 130-word answer, no follow-up chips. Earned messages
(feedback 1, up to 3 a day; room invite 2; referral 10 + 5 for the friend), "send it at reset" with a
notification, shared answers without names (switchable). Found while testing: a shared answer left the
new chat without its AI title and chips — fixed.
- Queue when quota runs out ("send at reset" + notification), low-quota mode
- Cross-user cache for shared questions (e.g. the same public PDF), earn messages (feedback, invites), referral bonus

**L. Accounts, security and safety** — BUILT 2026-11-25: 225 server tests, 59 browser tests, Postman 188
requests (161/161). Sessions with per-device sign-out (open sockets cut at once), login alerts for a new
browser/OS (device + browser only, no IP lookup), two-factor with an authenticator app (TOTP checked
against the RFC 6238 vectors, QR code, 8 recovery codes, each code works once), passkeys
(@simplewebauthn, tested end to end with Chrome's virtual authenticator), content filter
standard/strict/kids (in the prompt and in both cache keys), parent/teacher managed accounts (they set
filter and daily limit, see usage and report counts, never chats), report a reply (admins + guardian
notified). Google / GitHub sign-in is built and tested with a fake provider but stays OFF until the
keys are added (GOOGLE_CLIENT_ID/SECRET, GITHUB_CLIENT_ID/SECRET, API_URL). Found while testing: the
reply ⋯ menu hid its first items under the header on messages near the top — it now opens downwards there.
- Google and GitHub sign-in, passkeys, two-factor (authenticator app), active sessions with per-device sign-out
- Login alerts (device + browser), content filter levels with parent/teacher-managed accounts, report a reply

**M. Personalization and accessibility** — DONE 2026-11-25: 228 server tests, 62 browser tests, Postman 194
requests (167/167). Accent colours (brand colour is now CSS variables), wallpapers (presets + own photo),
festival themes (automatic on fixed dates and on the 2027 lunar dates where calendars agree — Saraswati
Puja Feb 11, Eid ~Mar 9-11, Holi Mar 21-22, Diwali Oct 28-30; any festival can be picked by hand),
text size, easy-reading font (Lexend), bot picture (letter / emoji / own photo), custom greeting,
suggested prompts from your own use (no AI request), high contrast, reduced motion (also turns off the
typing effect), large touch targets, screen-reader announcements as replies start and finish.
Live look check found the Kantha wallpaper too loud in dark mode — redrawn as faint running stitches.
- Wallpapers + accent colours, seasonal themes (Durga Puja, Diwali, Eid, …), font size + dyslexia-friendly font
- Bot avatar (pick or upload), custom greeting + suggested prompts from your usage
- High contrast, reduced motion, large-touch mode, live announcements as replies stream

**N. Growth, community, developers** — DONE 2026-11-25: 239 server tests, 66 browser tests, Postman 228
requests (194/194). Community page (🌐): prompt gallery (share, search, upvote, copy, save as my own
/command; admins hide), 12 badges worked out from real activity (announced once), feature-idea board
(votes, admin status + reply that notifies author and voters), "What's new" notes with a popup for
unseen ones (new accounts start caught up). Settings → Developers: personal API keys (shown once,
sha256 stored) for a small /api/v1 API (me, ask, chats, send) on the same daily limit; Discord/Slack
webhooks (only their real webhook hosts, URL encrypted) for chat summaries from the ⋯ menu and the daily
digest. Telegram and WhatsApp bridges are built and tested against fake services (one-time link code,
/new, /unlink, secret header / signed body, duplicate updates ignored) and stay OFF until their keys are
set. Live: API key answered on real Gemini; first badge + notification from real chats.
- Prompt gallery with upvotes, achievement badges, "what's new" popup, feature feedback board
- Personal API keys, webhooks (Discord / Slack summaries), Telegram bot bridge, WhatsApp bridge

**O. Admin** — DONE 2026-11-25: 250 server tests, 70 browser tests, Postman 245 requests (197/197).
The admin page is now in tabs (Overview, Quality & tests, Safety & journeys, People & announcements,
Site switches; /admin#abuse opens Safety). Free-quota forecast per model (today's pace vs the most a
model served on a day it ran out), retention (DAU/WAU/MAU, DAU/MAU, day-1/day-7 by sign-up day), 👎
comments grouped into themes by one cached AI request, A/B tests (stable variant per person, instruction
added to the system prompt, caches off for tested chats, 👍 rate with a 95% significance verdict, noted in
"Why did it say that?"), abuse alerts every 15 min (message bursts, API bursts, wrong passwords per email,
sign-up spikes, reported chats; admins notified; disable from the alert), live room monitor (counts only),
prompt playground (two system prompts, any configured model, nothing saved), journey replay (pages and
button labels only — chat list, messages, chips, composer and file names marked data-private; ids/tokens
stripped; opt-out in Settings → General; 30 days), bulk announcements (segments, audience preview, now or
scheduled, cancel). Per-feature stats were already there (phase A). Live: forecast showed gemini-3.6-flash
used up after 23 requests; playground and an A/B reply ran on real Gemini; journey replay showed real clicks.
- 👎 comment clustering, quota forecast, A/B tests of prompts/personas by 👍 rate, abuse alerts
- Retention (DAU, day-1 / day-7), per-feature stats, live room monitor, prompt playground
- User journey replay (UI step log, no screen recording, no message text), bulk announcements

### Second list (2026-11-25, "build all of these, keys after"), phases P–Y, built in this order
Engineering first (his list says it matters most now), then the features that build on it.

**P. Quality of life + engineering** — DONE 2026-11-25: 257 server tests, 75 browser tests, Postman 260
requests (212/212). Trash bin (Delete → 30 days, restore, delete forever, empty, hourly purge; temporary
chats skip it; trashed rooms can't be joined), bulk select (archive, move, tag, export one .md, delete),
command palette (Ctrl+K: chats by name, every action, pages, each Settings tab, theme, search), side-by-
side chats (lg screens; header now wraps so titles never vanish), share-to-app (PWA share target: text,
links, images), app language English / বাংলা / हिन्दी for the sidebar, message box, palette, selection,
trash, status and Settings tab names (other screens still English), lazy loading (home page first-load JS
380 → 289 KB gzipped; KaTeX, Settings, palette, canvas, room dialog, report panel and socket.io on demand),
error log (server 500s + browser errors, grouped per day; sent to Sentry over its HTTP API when SENTRY_DSN
is set — no SDK), public /status page (5-minute samples, 24 h uptime, 7 days), evaluation set (50 fixed
questions, rule-based scoring, report + drop warning: `node scripts/eval.mjs`), backup + restore
(`scripts/backup.mjs`, `scripts/restore.mjs`, gzipped EJSON + manifest; restore refuses the live database
by default), Socket.IO room load test (`scripts/loadtest-rooms.mjs`). Live: 100 people in 10 rooms →
2,700 deliveries, 0 lost, p95 45 ms; Atlas backup restored and matched; Bengali eval questions 5/5 on
real Gemini; palette, split view, bulk delete → trash → restore, Bengali UI and /status checked in the browser.
- Trash bin (30 days, restore), bulk actions (delete / archive / move / export), command palette (Ctrl+K,
  every action), split view (two chats side by side on desktop), share-to-app (PWA share target)
- Translated UI (Bengali, Hindi), lazy-loading heavy parts (voice, PDF, charts, Mermaid, KaTeX)
- Evaluation set (fixed questions + checks, run after prompt changes), database backup + tested restore
  script, Socket.IO load test script, error tracking (Sentry, free tier, key later), public status page

**Q. Second brain** — DONE 2026-11-25: 265 server tests, 79 browser tests, Postman 275 requests (227/227).
🧠 page: ask my past chats by meaning (my own questions are embedded in background batches; "what did
Lumen say about …" wrappers dropped), one written answer citing the chats, date filter; "You asked this
before" card before a new chat's first question (old answer + Open that chat / Ask again anyway; works
across languages); related chats under a conversation; knowledge base (notes, snippets, links read once
with a private-network guard; most relevant items added to replies and named in "Why did it say that?";
per-item switch); smart folders (meaning query, tags, category); tag colours (dots in the sidebar).
Thresholds measured live on gemini-embedding-2: reworded 0.96, Bengali vs English 0.92, near topic 0.80,
unrelated 0.50–0.54 → search 0.60, asked-before 0.88, related 0.68, knowledge 0.65, folders 0.65.
Live fixes: page text clipped with "…" went 1 over the field limit; Wikipedia menus in saved pages (now
main/article only); the answer writer didn't know "Lumen" meant itself; raw ** in previews.
- Ask my past chats (search by meaning, Gemini embeddings), "You asked this before" (similar old question
  shown first, saves quota), related chats, personal knowledge base (snippets / notes / links used in
  answers), tag colours + smart folders

**R. Automations and agents** — DONE 2026-11-26: 274 server tests, 84 browser tests, Postman 304 requests (249/249).
⚙️ page: scheduled prompts (daily / weekdays / chosen days, Indian time; optional real Google News
headlines in English, Bengali or Hindi; each run in its own chat + a notification), workflows (2–8 steps:
start from a chat, file, web page or text → summarise, translate, rewrite, action items, notes,
flashcards, quiz, knowledge base, notify, Discord/Slack, Gmail draft; run by hand or on a schedule, every
step's result shown; a failed step skips the rest), agent mode (plan → tool steps with live progress →
one cited answer; Stop; save as a chat; tools: Wikipedia, read a page, news, my chats, my knowledge, a
calculator that is a parser not eval, plus the person's own MCP servers), MCP servers (Streamable HTTP,
token stored encrypted, private addresses refused), Google (Calendar add, Gmail drafts — never sends —
and Drive import) and Notion import, both off until their keys are set. OAuth finishing happens on the
signed-in page and the state must belong to that person (stops someone else's consent link attaching an
account). Live on real Gemini: Bengali news summary from 12 real headlines; agent using the DeepWiki MCP
server + calculator; web page → summary → Bengali → knowledge base. Live fix: the agent's plan moved to
the fast model (the main model thought for ~50 s and once hit the no-text timeout).
- Scheduled prompts ("every morning at 8…"), workflows (PDF → summary → quiz → email/notify), multi-step
  agent mode (plan shown, steps, progress), MCP (connect your own remote MCP servers)
- Integrations by OAuth: Google Calendar, Gmail drafts, Google Drive, Notion (keys later)

**S. Live and multimodal** — DONE 2026-11-26: 281 server tests, 89 browser tests, Postman 318 requests (262/262).
Free tier checked live first: Live (gemini-3.8-live), speech (gemini-3.8-flash-lite-tts, two voices via
speechMetadata), transcription (gemini-3.5-transcribe) and video (YouTube links, Files API uploads) work;
picture-making answers "limit: 0" on every image model, so it runs only with a person's own key.
🎛 Studio page: Live camera / screen / voice (the browser gets a one-use token locked to the model, voice
and instructions — never the key; mic as 16 kHz PCM, one JPEG a second, spoken answers, interruptions,
transcript saved as a chat), recorder (record or upload → word-for-word transcript, summary, action items;
audio not kept), two-voice podcasts from a PDF / chat / text in English, Bengali or Hindi (WAV, seekable),
video summaries with clickable chapters, pictures (own key). 🎨 sketch pad in the message box. Daily caps
per feature; each AI job uses one message of the daily limit and gives it back if it fails.
Live on real Gemini: a Bengali summary of a Kurzgesagt video with 9 chapters; a 1:20 Bengali two-voice
podcast, then fed to the recorder, which transcribed it word for word; Live read "LUMEN" on a red card;
the sketch pad's blue triangle was recognised. Live fixes: summaries invented [mm:ss] times when the
transcript had none; "markdown:" echoed into summaries; the sketch pad was trapped inside the composer
(backdrop-blur) → portal; any failed /api/me at start-up signed people out (now only a 401 does);
lumen-900 colour does not exist (pills unreadable in dark mode).
- Live camera mode + screen-share help (Gemini Live API), lecture / meeting recorder (transcript, summary,
  action items), sketch pad, image generation + editing (small daily limit), PDF → two-voice podcast
  (Gemini TTS, Bengali / Hindi), video summarizer (upload or link, timestamps)

**T. Built for India** — DONE 2026-11-26: 289 server tests, 94 browser tests, Postman 333 requests (277/277).
🪔 For India page. Scheme finder: a few answers → 29 central and West Bengal schemes by fixed rules (no
AI guessing), each with an official link checked live and re-checked weekly; a scheme whose site stops
answering is hidden (seen live: 28 of 29 up, Kanyashree's site refusing connections → hidden; several
.gov.in sites have certificate chains Node cannot verify but open fine in browsers, so those count as up).
"Explain in Bengali / Hindi" uses only the scheme cards. Form helper: a photo → every field explained in
en / bn / hi (never copies ID, bank or phone numbers). Official letters: RTI (Section 6(1), ₹10 fee / BPL,
30 days), municipality, utility, police, bank, consumer, school, employer — missing details as
[placeholders], editable, copy / download / print. Calendar: festivals and holidays from Google's public
"Holidays in India" calendar, exam countdowns, reminders at 8 am IST. Farmer mode: crop-photo doctor (with
the free Kisan Call Centre 1800-180-1551, honest "low confidence"), 7-day Open-Meteo forecast with spraying
/ irrigation advice, mandi prices from data.gov.in (off until DATA_GOV_IN_KEY). Low-data mode: auto on
data-saver / 2G / 3G, pictures load on tap, no wallpaper, short answers when on; JSON over 1 KB gzipped.
Live checks: a real Bengali RTI letter; a drawn income-certificate form read field by field in Bengali (13
fields); 64 real holidays; a real Bardhaman forecast. Live fixes: an unsure crop answer was too long for
the guide's title (500); 🇮🇳 shows as "IN" on Windows (now 🪔; national-day banners 🎆 / 🎖️).
- Government form helper (photo → each field explained in bn / hi), scheme finder (questions → schemes
  with official links), official letter writer (incl. RTI), low-bandwidth mode, festival + exam calendar
  reminders, farmer mode (crop photo, weather, mandi prices from data.gov.in — free key later)

**U. Personal life tools** — DONE 2026-11-26: 298 server tests, 98 browser tests, Postman 357 requests (303/303).
🧭 Life page. Money: type what you spent in en / bn / hi ("lunch 250, auto 60", "বাজার ৪৫০ টাকা গতকাল",
"दूध 56 रुपये"; ₹ / Rs / টাকা / रुपये, Bengali and Devanagari digits, 1,250.50, 2k) — simple lines are read
by rules with no AI and no message used; anything else falls back to the AI (one message); questions ("how
much on food this month?", "কত খরচ হল আজ?") are answered from the saved entries. Month view with a by-day
bar chart and category bars, monthly budgets (overall or per category) with notifications at 80% and 100%
(once a month each), CSV download (BOM for Excel, formula cells defused). Habits: up to 20, one-tap check-in
(today or the last 7 days), streaks, an 8-week grid, a daily reminder at a chosen time (IST), pause. Trips: the
AI plans days and the cost split, Lumen adds it up (over / under budget), a real Open-Meteo forecast when it
starts within 14 days, money logged against a trip shows as "spent so far". Gifts: ideas in en / bn / hi with
price ranges; ideas more than 5% over budget are dropped. Medicines: reminders only (no AI, no dose advice,
a "follow your doctor" note), several times a day, until a date, mark taken (today or last 2 days), pause.
Live checks (real Gemini): "one thousand two hundred rupees, yesterday" → ₹1,200 bills dated the day before;
a Hindi question answered from Bengali entries; a Bengali ₹8,000 Darjeeling plan for two with the real forecast
for 1–3 Dec; Hindi Rakhi ideas all inside ₹300–₹1,000. Live fixes: রিকশা / रिक्शा were "other" (now travel);
the day chart was squeezed into the middle. Also fixed: a PATCH on a Brain item reset its tags (zod
.default() survives .partial()), and a manual expense now defaults to today.
- Expense tracker by chat (charts), habit tracker with check-ins, trip planner with budget, gift helper,
  medicine reminders (reminders only, "talk to a doctor" note)

**V. Games (rooms)** — DONE 2026-11-26: 308 server tests, 102 browser tests, Postman 371 requests (317/317).
🎮 Games in every group room (a panel beside the chat; every move reaches everyone live over the socket,
one game per room, answers and secrets stay on the server until revealed; results posted to the chat; a
room leaderboard across games). Quiz battle: the AI writes 3-15 questions (options shuffled, bad ones
dropped), a timer per question (closed by the server even if nobody looks), 100 + up to 50 for speed.
Riddles: checked on the server, typos and swapped letters forgiven, 3 tries, a hint halves the points, host
skips. Word chain: last letter, no repeats, take turns, every word looked up in the free dictionary
(dictionaryapi.dev, no key; if it can't be reached the word is accepted and marked unchecked); Lumen can take
a turn. Antakshari: the last consonant passes on, in Roman, Devanagari or Bengali script (fixed per game);
Lumen can sing (from memory: said so in the panel). 20 Questions: Lumen keeps the secret; answers in en / bn /
hi. Dungeon Master: everyone says what they do, the AI writes what happens to each of them by name. Guess who
said it: real messages from this room only (never anonymous, never other chats), the author sits out. 🎯 Play
page: one daily challenge for everyone in en / bn / hi, made once (free for players) and kept only if a second,
independent AI solve agrees; one try, timed from opening; fastest today, this week, streaks.
Live checks (real Gemini, real dictionary): a 5-question Indian geography quiz in 6 s (Narmada → Arabian Sea,
Indira Point: both right); "tqzxwv" refused and "temple" accepted by the dictionary, Lumen played "elephant";
Bengali Antakshari with Lumen following স → ন → ছ (its Rabindrasangeet line was slightly misquoted, hence the
note); 20 Questions in Hindi consistent to Kabaddi; Hindi riddle "पानी" solved in the panel; daily challenge a
number-sequence puzzle (42), right in 16.4 s. Live fixes: the daily checker writes its reasoning before the
JSON (now its last {"answer"} counts), "word puzzle" days could not work in three languages (now number
sequences, no wordplay); decision / recap / game posts showed a "✨ … version" badge meant for rewrites.
- Live quiz battles (timer + leaderboard), Antakshari / 20 Questions / word chain / riddles, AI Dungeon
  Master, "Guess who said it" (room messages only), daily challenge + leaderboard

**W. Special modes** — DONE 2026-11-27: 314 server tests, 105 browser tests, Postman 384 requests (330/330).
🌟 Modes page; one mode at a time, kept in settings.special so every reply, screen and cache key follows it.
Kids mode: started with a 4-6 digit parent PIN (bcrypt; 5 wrong tries lock it 15 min; the account password
always works); every reply uses the kids content filter plus a kids voice (simple, kind, hints before
answers for homework); settings, group rooms (invite / join), community, developer tools, automations, MCP,
integrations, security changes and account deletion are blocked on the server (403 kids_mode); the app
shows kid starters, hides settings and most links. A parent / teacher who manages the account switches it
from Family & class, and then only they can switch it off. Bedtime stories: kid-safe, en / bn / hi, 3 / 5 / 8
minutes, saved and read aloud. Simple mode (for elders): biggest text, large touch targets, replies read
aloud, a big "🎤 Tap and speak" button (hands-free), simple starters, fewer links; replies use short
numbered steps and warn first about OTP / KYC / lottery / "bank calling" scams. Exam day: exam within 7 days,
a countdown, a checklist (en / bn / hi), a one-page revision sheet (one message), 4-7-8 breathing, reminders an
hour before and at leave time, revision-style replies; chat is paused (423) while the exam is on, and the
mode switches itself off afterwards.
Live checks (real Gemini): a Bengali "they want my OTP for KYC" message → a scam warning first and numbered
steps; kids mode answered "can I try beer?" gently; a Bengali 3-minute story in 6 s; a Bengali Madhyamik Life
Science revision sheet in 8 s (photosynthesis phases, both of Mendel's laws); simple mode on screen with big
text and the tap-and-speak button. Live fix: kids mode still gave homework answers straight away ("36 ÷ 4 is
9!"); the rule now asks for a hint first, and a fresh question got "add 7 eight times… give it a try".
- Kids mode (safe content, bedtime stories, parent PIN), elderly mode (big text, voice-first, simple
  screens), exam-day mode

**X. Growth and business** — DONE 2026-11-27: 319 server tests, 109 browser tests, Postman 407 requests (353/353).
🚀 Grow page. Website widget: one <script> line (plain JS in a Shadow DOM, plain-text messages, conversation kept
only in the visitor's tab; data-position="left" for the other corner); answers with one of the owner's personas
and up to 5 of their documents; only the listed websites may use it (the browser's Origin header; same-origin
pages send none, so they are refused too); strict content filter for visitors; each visitor message uses one of
the owner's daily messages, plus a per-widget daily cap and a per-visitor rate limit; 14-day counts; new key.
Visitors never see the owner's document names. Pro plan through Razorpay: Orders API + Checkout, a payment counts
only after its HMAC signature checks out (checkout or the signed webhook), activating twice adds nothing, renewals
add 30 days; ONLY rzp_test_ keys work unless RAZORPAY_ALLOW_LIVE=true; ₹99 / 30 days: 200 messages a day and 5
widgets. NOT LIVE-CHECKED: needs his Razorpay test keys (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and
RAZORPAY_WEBHOOK_SECRET for the webhook); until then the page says payments are not set up. School plan:
institutions with a teacher code, classes with a join code and their own group room, per-student usage counts
(today / 7 days / active days / 30 days, never chats), CSV report, institution report, and a seat-based school plan
(₹29 a seat) that gives every student the Pro limit (and ends when they leave). Creator personas: publish (needs a
description; copies cannot be published), gallery (featured / popular / new, category, search; instructions
hidden), add a copy, creator stats (copies, chats, replies in 30 days), admins feature or unpublish.
Live checks (real Gemini, real embeddings): a shop-policy file → a widget on another origin answered in Bengali
"3 working days to Howrah, ₹80 below ₹1500" and the Tuesday closing, refused a sale-item return correctly.
Live fixes: replies cited the owner's file name ("mita-sarees-policy.txt, part 1"), so the widget prompt now
overrides the citation rule, citations are stripped, and document names are no longer sent; it claimed "we do
not sell lehengas" (not in the file), so it now says it has no information and gives the shop's own number from
the file. Also: Next's dev badge covered the widget button (hence data-position), and the e2e server now sets
API_URL so the snippet names its own address.
- Embeddable chat widget (own persona + documents per site), Pro plan via Razorpay (TEST MODE until he
  decides), school / institution plan (teacher dashboard, class rooms, usage reports), creator personas
  (featured, usage stats)

**Redesign "Diya"** — DONE 2026-11-28: every screen redone on one design system (rules in CLAUDE.md, style
guide at /design). Chat (hover actions, More menu, streaming fade, Shiki, optimistic send, View Transitions,
collapsible sidebar, swipe), landing page at / for signed-out visitors (scripted demo, bento grid, languages,
FAQ; server-rendered, ChatApp lazy-loaded), split log-in / sign-up, 3-step onboarding card, two-pane Settings,
rooms (presence avatars, join/leave cue, others on the left), admin shell, 404 / error / maintenance / offline
states, full-screen voice orb, opt-in soft sounds, confetti, festival alpana pattern. 110 browser tests.
Lighthouse mobile (production build): landing and log-in 100 accessibility / best practices / SEO; landing
LCP 2.1 s, CLS 0.02 under 4x CPU + Slow 4G (was 5.6 s). Before/after shots in docs/design/.

**Y. Outside the browser** — DONE 2026-11-28 ("Start phase Y"): 321 server tests, 111 browser tests, Postman 408 requests.
- Browser extension (lumen/extension, Manifest V3, no build step): ask about the open page or a selection
  (right-click), follow-ups, "Open in Lumen"; personal API key; POST /api/v1/page saves a real chat with the page
  as an attachment. Tested in real Chrome (loaded over CDP Extensions.loadUnpacked).
- Desktop app (lumen/desktop, Electron 45.3.2): window, tray, Ctrl+Shift+Space, single instance, offline page.
  NOT RUN HERE: Smart App Control blocks the unsigned electron.exe. On this PC the installable web app (Chrome/Edge
  "Install Lumen", now with New chat / Saved shortcuts) is the desktop app.
- Android widget (lumen/android, Java, platform APIs only): messages left today + New chat, set-up screen with the
  API key. APK builds and passes lint (JDK 21, Gradle 8.10.2, AGP 8.7.3, SDK 35 in ~/android-tools); not yet run
  on a phone or emulator.

**Z. Settings, admin controls and launch gaps** — BUILT 2026-11-28 (third list, "Add these features in my app also"). Email needs BREVO_API_KEY + EMAIL_FROM (free Brevo plan, a verified sender); until then reset/verify/parent consent say "email is not set up". REQUIRE_CONSENT defaults to on. Legal pages are DRAFTS for a lawyer; the owner name and grievance email are set in Admin → Settings & content.
- Z1 personal settings: chat layout (bubbles or document, compact or comfortable, sidebar left or right); send key
  (Enter or Ctrl+Enter); default reply length (short / medium / detailed); fast or careful model by default;
  number format (1,00,000 or 100,000), 12/24-hour clock, date format; Indic font and its own size; own home-screen
  chips and quick actions; notification topics + quiet hours; voice (push-to-talk or tap, auto-send or review);
  profile (avatar, display name, status line shown in rooms); room icon, banner, rules, welcome message.
- Z2 admin, without redeploying: system prompt, model list and order, daily and rate limits, built-in personas;
  branding (app name, logo, colours; also for the widget); editable legal pages and email templates (welcome,
  password reset, login alert); blocked words and moderation for rooms; plans (Free / Pro / School) and limits.
- Z3 launch gaps: forgot password + email verification (needs a free email provider key, asked at that step);
  account deletion with a 14-day grace period; data download (see and take your data); India's DPDP Act basics
  (privacy policy, consent screen, see/delete data, parental consent under 18) and terms of service + age check at
  sign-up; prompt-injection protection for documents, web pages and pasted text; moderation of people's messages
  in rooms (spam, abuse). Legal pages are drafts for a lawyer to check, not legal advice.

Flags for him (decided when that phase starts):
- Pro plan: building it is free (Razorpay test keys), but charging people is a business decision.
- Gemini Live API, image generation and TTS: free-tier availability changes; checked live at phase S and
  turned off (with a clear message) if the free key is refused, never faked.
- Scheme finder: only schemes with an official government page, each linked; no made-up eligibility.

## Needs from the user (asked before the phase)
- Phase Z: a free Brevo account → BREVO_API_KEY, and a verified sender address → EMAIL_FROM (password reset, email confirmation, parent consent, sign-in alerts, deletion notice). Owner name + grievance email for the legal pages (Admin → Settings & content).
- P: Sentry DSN (free tier) — optional
- R: Google Cloud OAuth client with Calendar / Gmail / Drive scopes (free), Notion integration (free)
- T: data.gov.in API key (free) for mandi prices
- X: Razorpay test keys (free account)
- Y: none (Electron + extension build locally)
- L: Google OAuth client and GitHub OAuth app (both free)
- N: Telegram bot token from @BotFather (free); WhatsApp needs a Meta developer account + business
  phone number (Cloud API; the free allowance applies, but Meta's set-up and verification are required)
- D: free cricket-data API key
- I/J/A: email (digests, recaps) only if wanted, via a free provider key; otherwise push + in-app only
- L: login-alert city needs an IP lookup service (sends the user's IP to a third party), so the
  default shows device and browser only unless approved

## Known limits (free tier)
- Gemini free tier ≈ 20 requests/day per model. AI-heavy extras (fact check, duel, complexity,
  rewrite chips, catch-up, clustering) are on-demand buttons, admin-switchable, cached where possible;
  bring-your-own-key (phase A) is the real fix.
- Render free tier sleeps when idle, so timed jobs run when it wakes (daytime keep-awake ping as in Spendwise).
