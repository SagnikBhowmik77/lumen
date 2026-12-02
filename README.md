# Lumen

**A free AI study and chat assistant, built for India.** Lumen is a chat assistant in the spirit of ChatGPT and Gemini,
running entirely on free tiers, with four things those apps don't give you out of the box: it **speaks Bengali and Hindi
properly** (scripts, voices, exam boards), it **remembers and organises what you learn**, it works **together in group
rooms**, and it **reaches you outside the browser**: Telegram, an extension, a desktop app and an Android widget.

**Live:** https://lumen-mocha-two.vercel.app · **API:** https://lumen-api-us.onrender.com/api/health ·
**Keys and setup:** [docs/KEYS.md](docs/KEYS.md) · **Every feature, phase by phase:** [ROADMAP.md](ROADMAP.md) ·
**API collection:** [docs/Lumen.postman_collection.json](docs/Lumen.postman_collection.json)

![Lumen chat, dark theme](docs/design/chat/after-chat-1440-dark.png)

---

## 1. Introduction

Most AI chat apps assume English, a paid plan and one person at a keyboard. Lumen starts from a student in Kolkata
instead: someone who asks in Bengali, switches to English halfway through a sentence, studies for a board exam, shares
a phone with family, and has no card to pay with. So Lumen answers in the language and script you write in, reads
aloud in regional voices, explains like a teacher for CBSE, WBBSE, JEE, NEET and UPSC, and runs on Google Gemini's
free tier, with your own free key as an option when the shared quota runs out.

It started from a student brief: an AI chat bot with Next.js, Express and MongoDB, sign-up and login, chat history,
real-time replies, personalisation, ratings, categories, rate limits, caching, an admin panel, multilingual replies
and voice. It then grew, one tested phase at a time (A to Z in [ROADMAP.md](ROADMAP.md)), into a complete product:
streaming replies with branches and threads, files, photos, PDFs and web pages as sources, maths, diagrams and code
that runs in the reply, memory and a second brain, group rooms and games, learning tools, automations, live voice and
camera, tools for everyday Indian life, an admin console, and apps outside the browser. Nothing in it is simulated:
every answer comes from Gemini, every number from real usage, and features that need a key say so until they have one.

**Highlights**

- Bengali and Hindi done properly: replies in your script (or Roman on request), regional voices, "explain to my
  parents", and exam-board answers sized to the marks.
- Learn, don't just ask: study mode with hints instead of answers, quizzes and spaced-repetition flashcards from any
  chat or PDF, and "show me where I went wrong" on a photo of your working.
- Your own second brain: chat with your PDFs, search past chats by meaning, memories you can see, edit and expire.
- Together: group rooms where the AI joins only when @mentioned, with recaps, polls, a shared to-do list, bill
  splitting and quiz battles.
- Everywhere: Telegram bot, browser extension, desktop app, Android widget, Google Calendar, Gmail drafts, Drive and
  Notion.
- Safe by default: consent and parental consent for under-18s, prompt-injection fencing for every outside source,
  content filters, passkeys and two-step sign-in.

---

## 2. Tech stack and why

| Layer | Choice | Why this one |
|---|---|---|
| Web app | **Next.js 16 + React 19** | Required by the brief, and a good fit: server-rendered public pages (landing, privacy, shared chats) with a client-side chat. Next's SWC compiler also runs on Windows with Smart App Control on. |
| Styling | **Tailwind CSS v3** + own design tokens | One set of colours, type and spacing for light, dark, high-contrast and seasonal themes. v3 rather than v4: v4's native engine is blocked by Windows Smart App Control on the dev machine, v3 is pure JavaScript. |
| Real time | **Socket.IO 4** | Replies stream token by token; typing, presence and group rooms share one connection per tab. |
| API | **Node.js 22 + Express 5** | One language across client and server; Express 5 handles async errors natively. Every request validated with **zod**. |
| Database | **MongoDB Atlas + Mongoose** | Required by the brief, and a good fit for messages of very different shapes (branches, threads, files, tool cards). Uploads and PDF text live in the database too, so the free API server keeps nothing on disk. |
| AI | **Google Gemini API, free tier** | Chat, vision, embeddings, speech, transcription and Live under one free key. A fallback chain moves to the next model when one is busy, and people can add their own free key (stored encrypted). |
| Sign-in | **Own JWT auth + bcrypt**, Google and GitHub OAuth, passkeys (**SimpleWebAuthn**), TOTP | Full control: sessions per device, sign out everywhere, login alerts, two-step login. |
| Email | **Brevo** HTTP API | Free for 300 emails a day, and it is HTTPS, which Render's free tier allows (it blocks outgoing SMTP). |
| Payments | **Razorpay**, test mode | The Indian payment gateway; Pro and school plans are built and tested end to end without charging anyone. |
| Rendering in replies | **KaTeX, Mermaid, Pyodide** | Maths, diagrams and Python that runs in the browser, loaded only when a reply needs them. |
| Hosting | **Vercel** (web) + **Render** (API, Oregon) | Free tiers that deploy on every push to `main`. The API runs in the US: Gemini refuses requests from Render's Singapore region. |
| Outside the browser | **Manifest V3 extension**, **Electron**, **Android (Java)**, **Telegram Bot API** | No build step for the extension, platform APIs only for the widget, a webhook for Telegram. |
| Tests | **node:test**, **Playwright**, **Postman** | 337 API tests on a throwaway in-memory MongoDB, 119 browser tests in Chrome, and a 408-request Postman collection. |

---

## 3. Use cases

| Who | What they do with Lumen |
|---|---|
| **A Class 10 student in West Bengal** | Asks in Bengali, gets the answer in Bengali at WBBSE length for a 5-mark question, turns the chat into flashcards, and gets reminded to review them on day 1, 3 and 7. |
| **Someone preparing for JEE or NEET** | Uses study mode, which gives hints instead of answers, uploads a photo of their working to see where it went wrong, and practises in timed quiz battles with friends. |
| **A college student with a pile of PDFs** | Uploads lecture notes and asks questions with page-numbered citations, searches old chats by meaning, and builds a knowledge base from Notion and Google Drive. |
| **A study group or a family planning a trip** | Opens a group room: the AI answers only when @mentioned, keeps a shared to-do list, runs polls, splits the bill from a photo of the receipt, and recaps the day. |
| **A parent or grandparent** | Switches on elderly mode (big text, voice first), asks "explain this to my parents" for a WhatsApp-ready version, or gets help filling in a government form, field by field, in Bengali or Hindi. |
| **Someone who lives in Telegram** | Links Telegram once and keeps chatting there; the conversation also appears in Lumen. |
| **The person running Lumen** | Changes the system prompt, models, limits and legal pages without redeploying, watches quota and retention, reviews reports, and reads 👎 feedback grouped by theme. |

---

## 4. Research

Each signature feature started from how the free tools and real users actually behave.

- **Gemini's free tier.** Measured live on 2026-11-23: about 20 requests per model per day, and the newest models often
  answer 503 "high demand" or stall after the first bytes. Lumen keeps a per-person daily limit (15 messages by default),
  caches repeated questions, and moves to the next model after a short wait; the order and limits are admin settings,
  not code. People can bring their own free key for unlimited use.
- **Where the server lives.** Gemini refused every request from Render's Singapore region ("User location is not
  supported"), and calls to Telegram failed there too, so the API moved to Oregon. The extra trip to the database in
  Mumbai is about 0.2 s, small next to the model's own time.
- **Indian scripts.** Bengali and Hindi rely on zero-width joiners to form conjuncts. The cleaner that strips invisible
  characters from outside text (a prompt-injection trick) keeps ZWJ and ZWNJ, so text like "ক্ষ" survives. Noto Sans
  Bengali and Devanagari are bundled, with a separate size setting for Indic text.
- **Prompt injection.** Web pages, PDFs, YouTube transcripts, Notion and Drive files are wrapped in `<untrusted>`
  blocks, invisible characters are removed, and instructions hidden in them are detected in English, Hindi and Bengali
  and flagged to the model and the person.
- **Children and consent.** India's DPDP Act (2023) requires verifiable consent from a parent for anyone under 18, so
  sign-up asks for age, emails a parent a consent link, and keeps the account waiting until the parent agrees.
  Accepting the terms is asked again whenever the privacy policy or terms change.
- **Free hosting limits.** Render's free tier sleeps after 15 idle minutes and blocks SMTP, which is why email goes
  through Brevo's HTTPS API and why timed jobs (reminders, digests, "message me on Friday") catch up when the server
  wakes.
- **What exists already.** ChatGPT, Gemini and Claude set the bar for the chat itself (streaming, branches, canvas);
  Lumen's additions came from what an Indian student or family needs that those apps leave out: regional languages and
  boards, shared rooms, life tools, and no card required.

---

## 5. How it works

> The screenshots come from the design review: the real app running locally, with a made-up account ("Asha Das") and
> made-up chats. No real person's data is shown. Each screen was captured at 1440, 768 and 360 px wide, in light and
> dark, under [`docs/design/`](docs/design/).

### Architecture

```mermaid
flowchart LR
  U[Browser or installed app] -->|HTTPS| V[Vercel: Next.js app]
  U -->|HTTPS, JWT| R[Render, Oregon: Express API]
  U <-->|Socket.IO: streamed replies, rooms| R
  R --> M[(MongoDB Atlas, Mumbai: users, chats, files, memories)]
  R -->|HTTPS| G[Google Gemini: chat, vision, embeddings, voice]
  R -->|HTTPS| B[Brevo: email]
  R -->|HTTPS| X[Open-Meteo, Frankfurter, CricketData, data.gov.in]
  T[Telegram] <-->|signed webhook| R
  RP[Razorpay, test mode] -->|signed webhook| R
  R <-->|OAuth| O[Google Calendar, Gmail, Drive, Notion]
  E[Extension, desktop app, Android widget] -->|HTTPS, personal key| R
```

The web app is served by Vercel and talks to the API on Render with a JWT. The API streams Gemini's replies over
Socket.IO, keeps everything in MongoDB Atlas (chats, branches, files, memories, embeddings), and runs a small job
scheduler for reminders, digests and queued questions. Every outside service it calls is free, and every webhook into
it (Telegram, Razorpay) is checked against a secret before anything is read.

### 5.1 Front page, sign-up and sign-in

The landing page says what Lumen does and links to the privacy policy and terms, whose text the admin edits. Sign up
with an email and password, Google or GitHub; passkeys and two-step login are optional. Under-18s give a parent's email,
and the parent agrees from a link. Forgot password and email confirmation run through Brevo.

![Landing page](docs/design/landing/after-landing-1440-light.png)

![Sign in](docs/design/login/after-login-1440-dark.png)

### 5.2 The chat

Replies stream in word by word with Stop and Regenerate; edit an earlier message to branch, and switch between
versions with ‹ 1/2 ›. Each reply has copy, read aloud, regenerate, 👍 / 👎 with a comment, reactions, and suggested
follow-ups in the language you used. Drop in photos, PDFs, Word files, web links or YouTube links; replies can hold
maths, diagrams, charts, tables with CSV/Excel download, code that runs, and small tools (EMI calculator, timer, poll).

![Chat with a table and a Bengali answer](docs/design/chat/after-chat-1440-dark.png)

### 5.3 Modes, personas and learning

Personas (built-in or your own), a complexity slider from "explain like I'm 10" to expert, study mode, exam prep by
board, writing feedback, debate and roleplay practice. Any chat or PDF becomes notes, to-dos, a quiz or flashcards
with spaced repetition.

### 5.4 Memory and a second brain

Lumen remembers what you tell it to, shows every memory with its date, flags conflicts, and lets memories expire.
"Ask my past chats" searches by meaning with Gemini embeddings; PDFs and imported Notion or Drive pages become a
knowledge base with citations.

### 5.5 Group rooms

Rooms for a study group, a trip, a project or friends. The AI answers only when @mentioned, the host sets its persona
and limits, and the room has a shared to-do list, polls, anonymous questions, per-member translation, bill splitting,
an end-of-day recap, and games: quiz battles, Antakshari, 20 Questions and word chain.

![A group room](docs/design/room/after-room-1440-dark.png)

### 5.6 Settings: make it yours

Profile and avatar, theme, accent colour, wallpapers and seasonal themes, font size and a dyslexia-friendly font, chat
layout, the send key, reply length, quiet hours for notifications, and Your data: download everything as one JSON file,
or delete the account with 14 days to change your mind.

![Settings](docs/design/settings/after-settings-1440-light.png)

### 5.7 Built for India and everyday life

Answers in Bengali or Hindi script or in Roman, a government form helper (photo in, each field explained), a scheme
finder that only lists schemes with an official page, live mandi prices from data.gov.in, cricket scores, weather and
currency. Life tools: an expense tracker by chat, habits, a trip planner with a budget, recipes from a photo of the
fridge, and kids and elderly modes.

### 5.8 Live voice and camera

Talk hands-free in mixed languages, show the camera or share a screen for help (Gemini Live), record a lecture or
meeting for a transcript and summary, and turn a chat into a two-voice podcast.

### 5.9 Automations, integrations and outside the browser

Scheduled prompts ("every morning at 8"), workflows (PDF → summary → quiz → notify), an agent mode with tools and MCP
servers, Google Calendar events, Gmail drafts (Lumen never sends email itself), Drive and Notion imports, webhooks to
Discord and Slack, personal API keys, a Telegram bot, a Chrome extension that asks about the open page, a desktop app
with a global shortcut, and an Android home-screen widget.

![Browser extension](docs/design/extension/popup.png)

### 5.10 Admin

Usage, retention and quota forecasts, 👎 comments grouped by theme, A/B tests of prompts and personas, abuse alerts,
reports, a live room monitor and a prompt playground. Settings & content changes the app's name, system prompt, models,
limits, built-in personas, blocked words, email templates and legal pages without a redeploy.

![Admin dashboard](docs/design/admin/after-admin-1440-dark.png)

### 5.11 Phone, light and dark

Every screen works at phone width, in light and dark, and installs as an app with push notifications.

<p>
  <img src="docs/design/chat/after-chat-360-dark.png" alt="Chat on a phone, dark" width="300" />
  <img src="docs/design/landing/after-landing-360-light.png" alt="The landing page on a phone, light" width="300" />
</p>

### 5.12 Running it locally

```powershell
git clone https://github.com/SagnikBhowmik77/lumen
cd lumen/server; npm ci; copy .env.example .env   # fill in MONGODB_URI, JWT_SECRET, GEMINI_API_KEY (see docs/KEYS.md)
npm run dev                                        # API on http://localhost:8760
cd ../client; npm ci; npm run dev                  # web app on http://localhost:5230
```

Only `MONGODB_URI`, `JWT_SECRET` and `GEMINI_API_KEY` are needed to chat; every other feature switches on when its
key is added and says "not set up" until then. Tests: `npm test` in `server/`, `npm run test:e2e` in `client/`.

---

## 6. Conclusion

Lumen shows that a full AI assistant, with streaming chat, sources, memory, rooms, voice, integrations and apps
outside the browser, can be built and run for free, and that it can be made for the people mainstream assistants
serve least well: students and families who think in Bengali or Hindi, study for Indian boards, and share devices. It
runs end to end on free services (Vercel, Render, MongoDB Atlas, Gemini, Brevo) and is tested at every layer.

**Known limits.** Gemini's free tier allows a few dozen requests a day across the whole app and is sometimes slow
when busy, so each person gets 15 messages a day unless they add their own free key. The free API server sleeps after
15 idle minutes, so the first message after that can take up to a minute. Google sign-in, Calendar, Gmail and Drive
work for the test users added in Google Cloud until the app passes Google's verification. Emails come from a Gmail
address and can land in spam. Payments are in Razorpay's test mode. The privacy policy and terms are drafts that need
a lawyer's review before real users sign up.

**What's next.** A custom domain for email and the app, a daytime keep-awake ping, Google's app verification, and
the WhatsApp bridge.
