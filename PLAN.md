# Lumen — build plan

Lumen is an AI chat assistant built from the "AI Chat Bot" brief, plus the starter set of extra
features chosen on 2026-11-23. Same working rules as Spendwise and Tessera: real data only (no
simulated features), one step at a time, backend first, free tiers only, keys requested before the
step that needs them.

## Stack

| Part | Choice | Why |
|---|---|---|
| Frontend | Next.js 16 + Tailwind CSS v3 | As in the brief. Checked 2026-11-23: Next's native SWC compiler loads under Smart App Control; Tailwind v4's native engine does not, so v3 (pure JS) |
| Backend | Node.js + Express 5 | One backend instead of the brief's three options; same as Tessera |
| Real time | Socket.IO 4 | Streams AI replies token by token, typing indicators, group rooms |
| Database | MongoDB Atlas (existing Cluster0, new database `lumen`) | Users, chats, messages, memories, personas, documents |
| AI | Google Gemini API, free tier (Groq as an optional second provider) | Chat, image input, embeddings for PDF search, all under one free key |
| Auth | Own JWT (bcrypt passwords) | As in the brief |
| Hosting | Vercel (web), Render (API), Atlas (database) | As in the brief |

Ports: API 8760, web 5230 (preview 5231).

## Features

From the brief: sign-up/login, chat UI, AI replies, history in MongoDB, real-time chat, personalization
(bot name, theme), ratings and feedback, chat categories, error handling and rate limits, caching of
repeated questions, admin panel and analytics, multilingual replies, voice.

Starter set added on top (numbers from the suggestion list):
1. Streaming replies with Stop and Regenerate
2. Branching chats (edit an earlier message, switch between versions)
3. Follow-up suggestion chips
6. Custom personas (name, tone, instructions)
7. Long-term memory the user can see and delete
8. Reply in the user's language (Bengali, Hindi, Hinglish, ...)
9. Voice in and out (browser Web Speech API, no key)
10. Chat with your PDF (upload, chunk, embed, cite the page)
13. Search across all chats, pinned chats, tags
16. Group rooms (invite a friend into a chat with the AI)
18. Usage meter with a visible daily limit

Later (not in the starter set): 4 slash commands, 5 code highlighting extras, 11 image questions,
12 compare mode, 14 share links, 15 export, 17 live "thinking" indicators for rooms, 19 feedback
review, 20 content filter.

## Steps

- [x] **0. Skeleton** — Express app (helmet, CORS, JSON errors, `/api/health` reporting the database),
      config from `server/.env`, tests with `node --test` (7/7). Frontend toolchain checked: Next.js OK.
- [x] **1. Database** — Atlas database `lumen` (Cluster0, shared with Spendwise/Tessera); models User
      (settings: bot name, theme, language, memory, follow-ups, voice), Persona, Conversation (tags,
      pin, archive, active branch, room members), Message (parent id for branches, status, tokens,
      latency, suggestions, citations), Feedback, Memory, Document + DocumentChunk, Usage,
      ResponseCache (TTL), RevokedToken (TTL). 21/21 tests; 11 collections live on Atlas.
- [x] **2. Auth** — `POST /api/auth/register|login|logout|logout-all`; `GET/PATCH/DELETE /api/me`,
      `PATCH /api/me/settings` (partial), `POST /api/me/password` (signs out other devices). JWT
      HS256 with revocable jti + tokenVersion; ADMIN_EMAILS → admin role; disabled accounts blocked;
      failed logins and sign-ups rate-limited; account delete removes all data (room messages kept,
      author cleared). 38/38 tests; live-checked on Atlas with a throwaway account.
- [x] **3. AI provider** — Gemini Interactions API (streamed SSE, `store:false`), first-response and
      total timeouts, retries on 429/5xx, fallback model when the main one stays busy, plain-English
      errors; provider interface for a second provider later; prompt builder (bot name, user, IST
      date, persona + tone, language rule, memories, history window); daily limit (reserve/release,
      race-safe; admins unlimited); per-user cache of repeated questions. `POST /api/ai/ask`,
      `GET /api/ai/status|usage`. Models: gemini-3.6-flash (chat), gemini-3.5-flash-lite (fast +
      fallback); gemini-3.8-flash was overloaded on the free tier. 62/62 tests; live-checked with the
      real key (English, Bengali, Hinglish, cache, multi-turn, fast model).
- [x] **4. Chats and history** — `/api/chats`: list (pinned first, then recent; archived hidden;
      filters category/tag/pinned/title; pages), create (default persona), get (active branch with
      branch positions + my ratings), PATCH (title → titleSource user, category, persona, tags, pin,
      archive), delete (messages + ratings). `POST /:id/messages` (REST, not streamed): history window,
      persona, memories, failed replies saved with their error and left out of later history, one reply
      at a time per chat (409), provisional title then AI title (fast model, never over a typed title).
      Search: whole words via text index, part words via regex, chat titles. Tags with counts.
      Ratings: PUT/DELETE `/:id/messages/:messageId/feedback`. 82/82 tests; live-checked on Atlas.
- [x] **5. Real time** — Socket.IO on the same server (`src/realtime.js`, event list at the top).
      Token in the handshake, re-checked on every action. Rooms user:<id> and chat:<id>. Events:
      chat:join/leave, message:send, message:regenerate (new sibling version), reply:stop, typing;
      out: message:new, reply:start, reply:delta, reply:done, reply:suggestions, chat:title,
      chat:updated. Replies keep going if the tab closes; REST sends stream to open devices too;
      `POST /api/chats/:id/stop` and `/messages/:messageId/regenerate` over REST. Follow-up chips
      (fast model, JSON array, off via settings). Restart recovery marks half-written replies.
      Gemini resilience from live testing during a free-tier overload: fallback model list
      (3.5-flash-lite, 3-flash-preview), 1 retry per model, stall timeouts (no first words in 25 s →
      next model; 20 s silence mid-answer → keep text, error). 99/99 tests; live socket check passed.
- [x] **6. Branching** — edit a question (`POST /api/chats/:id/messages/:messageId/edit`, socket
      `message:edit`): a new version next to the original, answered with the history before it;
      only your own questions. Switch versions (`POST /api/chats/:id/branch {messageId, index}`,
      socket `chat:branch`): shows that version and follows its branch to the newest message, saved
      on the chat; other devices get `chat:branch`. Regenerated replies switch the same way.
      105/105 tests; live-checked (fruit → vegetable edit, switch back, continue, switch forward).
- [x] **7. Personas, memory, language** — `/api/personas` (CRUD, 30 max, unique names, 5 built-ins added
      as editable copies via `POST /built-in/:key`; delete clears chats + default). `/api/memories`
      (list/add/edit/delete/clear, 50 max). Automatic memory: after a reply, the fast model reads only
      the person's own message (and only if it talks about themselves) and returns new facts; secrets
      (6+ digits, card/account/ID/password words) and repeats are dropped; `memory:added` socket event.
      Language: `src/ai/language.js` detects Bangla/Devanagari/Tamil/Telugu/Gujarati/Arabic/Japanese
      scripts and Hinglish/Banglish; saved on the message and made explicit in the prompt (a fixed
      language setting wins). `GET /api/ai/options`. 117/117 tests; live-checked (Bengali facts
      remembered in Bengali and recalled in a new chat).
- [x] **8. Chat with your PDF** — `/api/documents` (upload multipart `file` + optional `chatId`, 10 MB,
      `%PDF-` check, 202 then background processing; list/get/delete), `/api/chats/:id/documents`
      (list for members; attach/detach by the owner, 5 per chat). unpdf 2.1.0 (pinned, pure JS) reads
      text per page; ~1200-char chunks with 200 overlap, never across pages; gemini-embedding-2, 768
      dims, batches of 100. Each question in a chat with documents is embedded; the closest chunks
      (top 6 within 0.12 of the best, 9000 chars) go into the prompt with name + page; replies save
      `citations`. Clear failures for unreadable, image-only and un-indexable PDFs; document search
      failing never blocks the reply. Only text is stored. `document:updated` socket event.
      Daily free-tier quota (live: "20 requests per day" for gemini-3.6-flash) now reported as
      `ai_quota_exhausted` with the reset time, and skipped straight to the next model.
      128/128 tests; live-checked (invented café handbook: answers cited p.1/p.2).
- [x] **8b. Save free-tier quota** (asked for after step 8) — one after-reply request to the fast
      model returns title + chips + memories as one JSON object, asking only for what is needed (none
      → no request; was up to 3). `quota.service.js` + `ModelUsage` count requests per model per
      Pacific day and remember used-up models, which are skipped until the reset (all used up → instant
      `ai_quota_exhausted`, no request); admins see it in `GET /api/ai/status` (`quota`). Default
      daily limit 15. A detected language is now spelled out for English too (a small model answered an
      English question in Hinglish). 131/131 tests; live: quota marking verified on Atlas; a full
      combined-extras reply could not be shown because every model was overloaded or used up.
- [x] **9. Group rooms** — `POST/DELETE /api/chats/:id/room/invite` (owner; 32-char token, only its
      sha256 stored, a new link ends the old), `GET /api/rooms/invite/:token` (preview),
      `POST /api/rooms/join/:token` (atomic, max 10 members, `ROOM_MAX_MEMBERS`), `GET /api/chats/:id/room`,
      `DELETE /api/chats/:id/room/members/:userId` (owner removes anyone, members leave),
      `DELETE /api/chats/:id/room` (close: everyone else out). Live: `room:presence`, `room:updated`,
      `room:removed` (removed sockets leave the chat room at once). Replies in rooms: history lines
      carry the speaker's name, the prompt lists the people and who wrote last; no memories used or
      collected in rooms (privacy). 137/137 tests; live-checked with two throwaway accounts.
- [x] **10. Admin and analytics** — `/api/admin` (admins only): `overview?days=1..90` (totals: users,
      active today, chats, rooms, ready documents; per IST day: messages, failures, cache hits, tokens,
      active users; replies: count, average/median/p90 response time, by model; AI errors by code;
      👍/👎 and positive share; top 5 users; today's free-tier quota), `users?q=&page=` (with today's
      messages), `PATCH users/:id` (disable/enable, daily limit, role; never disable or demote
      yourself; disabling closes their open connections), `feedback?rating=` (comment + excerpts of
      the rated reply and its question; no general access to chats). 142/142 tests; live-checked.
- [~] **11. Frontend** — A DONE 2026-11-24 (`lumen/client`, Next.js 16.4.5 + Tailwind 3.4.19, port 5230;
      preview configs lumen-api / lumen-web): sign-up / login with field errors, auto sign-out when the
      session ends, chat list with usage meter, new-chat welcome with starters, live streaming over
      Socket.IO with Markdown (sanitised), Stop, Regenerate, versions ‹ 1/2 ›, 👍/👎, copy, chips (latest
      reply only), PDF citation badges, light/dark/system, phone slide-over menu. Browser-checked.
      B DONE 2026-11-24: sidebar search (titles + message snippets), ⋯ menu (rename, pin, delete /
      leave room), ⚙ Settings dialog (General: bot name, theme, reply language, default persona,
      chips, memory, auto read-aloud; Personas: built-ins, create, delete; Memory: list, add, forget,
      forget all), ✏️ edit own question (new version), persona picker in the chat header, 🔊 read
      aloud and 🎤 voice input (browser Web Speech API, language from settings). Browser-checked
      (mic/speaker not testable in the automated browser).
      C DONE 2026-11-24: 📎 PDF bar (upload, live Reading… → Ready, detach; owner only), citation
      badges, 👥 room dialog (invite link, copy, revoke, members, remove, close), /join/[token] page,
      "n here" presence, /admin dashboard (cards, messages-per-day chart, quota, errors, people table
      with limit + disable, feedback). Browser-checked with two throwaway accounts (deleted).
      STEP 11 DONE. Old notes: B leftovers none; B: sidebar, search, branches, personas,
      memory, settings, voice; C: PDFs, rooms, usage meter, admin dashboard. Phone + dark/light.
- [x] **11D. Gaps from the brief + extras** (asked for 2026-11-24, "add items 1 to 4 and option 6") —
      category picker in the chat header (also before the first message) and category / tag filters
      in the sidebar; ⋯ menu Tags… and Archive / Unarchive, 📦 Archived view; 👎 opens "What went
      wrong?" (comment saved with the rating, 💬 to edit; replies return `myComment`); the first
      question of a new chat is answered from the per-user cache when asked again (not follow-ups,
      rooms, PDFs or when memories exist). Option 6: 🌐 Translate a reply
      (`POST /api/chats/:id/messages/:messageId/translate {language}`) and 📅 Add to calendar
      (`POST …/calendar` → Google Calendar "create event" link + .ics download, no Google sign-in),
      both on the fast model, cached per message, not counted in the daily limit. Postman collection
      `docs/Lumen.postman_collection.json` (62 requests, built by `docs/build-postman.mjs`, signs up and
      deletes a throwaway account; 52/52 checks pass against the e2e API). `server/scripts/e2e-server.mjs`:
      the real API on in-memory MongoDB + fake Gemini (port 8761) for automated runs. 146/146 tests;
      browser-checked live (real Gemini: calendar 4–6 PM IST correct, Bengali translation, filters,
      archive, feedback comment). Playwright browser tests (`cd client && npm run test:e2e`, @playwright/test
      1.65.0, uses installed Chrome; starts the e2e API on 8761 + its own Next dev server on 5231 in
      .next-e2e): 8/8 pass: sign-up/login errors, streaming + title + chips + meter, regenerate versions,
      category/tags/archive filters, 👎 comment, translate + calendar + .ics download, settings + dark
      theme after reload, PDF upload with page citation.
- [ ] **12. Deploy** — Render + Vercel + Atlas, environment variables, live checks.
- [ ] **13. Docs** — README, API docs (Postman collection), submission video outline.
