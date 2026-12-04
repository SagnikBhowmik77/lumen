# Lumen demo script: every feature, with an example to try

Follow this in order and every feature gets tried once. Each row says **where**, **what to type or click** and **what
you should see**. All example inputs are made up; use them as they are or change them.

- **Site:** https://lumen-mocha-two.vercel.app · **API:** https://lumen-api-us.onrender.com/api/health
- **⭐ = worth showing in the 7–10 minute video.** The narration for the video is in [VIDEO-SCRIPT.md](VIDEO-SCRIPT.md).
- **Where the pages are:** the grid icon at the bottom of the sidebar opens every page (Learn, Second brain, Memory and
  time, Modes, For India, Life tools, Studio, Play, Automations, Community, Grow, Saved messages, Trash).
  **Ctrl+K** opens the command palette, which can jump anywhere too.

## Before you start

1. **Wake the server:** open the API link above and wait for `"connected":true` (up to a minute).
2. **Gemini's free tier is the limit**, not the app: about 20 replies per model per day for the whole app, and 3–45 s
   per reply when Google is busy. Your admin account has no daily cap of its own. Spread this script over two or three
   days, or add a free Gemini key of your own in **Settings → AI key** (from https://aistudio.google.com).
3. **Two accounts** for the group-room parts: yours, plus one in a Chrome Incognito window signed up as
   `sagnik.kvtg+friend@gmail.com` (Gmail delivers `+` addresses to your normal inbox).
4. **Files to have ready:** the sample notes PDF in this repo,
   [`docs/demo/class10-physics-notes.pdf`](demo/class10-physics-notes.pdf) (3 pages: light, the human eye,
   electricity), a photo of a shop receipt, a photo of a handwritten maths solution, and any photo of a form (an old
   exam form or a bank form, with personal details covered). In this guide, "drop a file" means attaching the real
   file to the chat; the text in the table is what you type after it.

---

## Part 1: Account and sign-in

| # | Where | What to do | What you should see |
|---|---|---|---|
| 1.1 ⭐ | Landing page `/` | Scroll slowly; open **Privacy** and **Terms** in the footer | What Lumen does; your owner name and contact email inside the policy |
| 1.2 | **Create an account** | Name `Riya Sen`, email `sagnik.kvtg+riya@gmail.com`, a password, tick the terms box, **I am under 18**, parent's email `sagnik.kvtg+parent@gmail.com` | "Waiting for your parent or guardian to agree" |
| 1.3 | Your Gmail | Open "Riya would like to use Lumen" → click the link → **I am their parent or guardian, and I agree** | Riya can now chat: the parental consent flow |
| 1.4 | Log in page | **Forgot password?** → your email → open the email → set a new password | One-time reset link by email |
| 1.5 ⭐ | Log in page | **Continue with GitHub** (or **Continue with Google**) | Signed in as yourself |
| 1.6 | Settings → **Security** | Add a passkey (Windows Hello / phone); turn on two-step login with an authenticator app; look at the active sessions | Passkeys, 2FA, sign out other devices |

## Part 2: The chat ⭐

| # | Where | What to type or click | What you should see |
|---|---|---|---|
| 2.1 ⭐ | New chat | `এক লাইনে বলো: সুন্দরবন কোথায়?` | Streams in Bengali; follow-up chips in Bengali; the chat gets a title by itself |
| 2.2 | Same | Ask `Explain photosynthesis in detail` and press **Stop the reply** halfway | Stops mid-answer |
| 2.3 ⭐ | Under a reply | **Regenerate**, then **Previous version / Next version** (‹ 1/2 ›), then **Compare versions** | Versions and a diff between them |
| 2.4 ⭐ | Your message | **Edit message** → change one word → send | The chat branches; switch branches with ‹ › |
| 2.5 ⭐ | Under a reply | **Read aloud**; **Add a reaction** ❤️; **Good reply** / **Bad reply** with a comment | Voice, reactions, feedback (the admin sees the 👎 themes) |
| 2.6 | Under a reply | **Rewrite** → Shorter, Simpler, More formal, Bullets | One-click rewrites |
| 2.7 | Under a reply | **Complexity** → move towards "Expert" | The same answer at a different level |
| 2.8 ⭐ | Under a Bengali reply | **Change script** (Bangla ⇄ Roman); **Explain to my parents** → Hindi | Script switching; a simple, WhatsApp-ready version |
| 2.9 | Under a reply | **Translate** → Hindi | Translation in place |
| 2.10 | Under a factual reply | **Fact check with a second model**; **Why did it say that?** | ✓ Checked or ⚠ a disagreement; the reasons and confidence |
| 2.11 | Under a reply | **Open a side thread about this** → ask `why?` → merge the summary back | Side threads |
| 2.12 | Under a reply | **Copy to a new chat from here** | Fork a chat |
| 2.13 | Under a reply | **Save message** | It appears in **Saved messages** |
| 2.14 | Under a reply | **Report this reply** | Goes to the admin's reports |
| 2.15 | Select a sentence in a reply | Ask about the selection | Highlight-to-ask |
| 2.16 | Message box | Type `/` | Saved prompts (slash commands) |
| 2.17 | Message box | Type `tell me about india` → **Improve my question** | The prompt coach rewrites it |
| 2.18 | Keyboard | **Ctrl+K**, **Ctrl+Shift+O**, **?** | Command palette, new chat, all shortcuts |

## Part 3: Inputs and sources

| # | Where | What to do | What you should see |
|---|---|---|---|
| 3.1 ⭐ | Message box → **Add images** | The receipt photo + `What is the total and the GST?` | Reads the receipt |
| 3.2 ⭐ | New chat → drag [`demo/class10-physics-notes.pdf`](demo/class10-physics-notes.pdf) onto the chat (or **Add a file** under the message box) and wait until it shows as ready; **then** type the question | `What are the main points of chapter 1?` · then `What is the lens formula and which page is it on?` | Answers from the notes with **page numbers** (Chapter 1 is on pages 1–2); the file shows in the documents bar |
| 3.3 | Message box | Paste a news article URL + `Summarise this in 3 points` | Reads the page; a source chip |
| 3.4 | Message box | Paste a YouTube link + `Summarise this video lecture in 3 points` | Gemini watches the video, so the first words take 30 s to 2 min (longer for longer videos). For the recording, use a short video (under 10 minutes) and send it before you start talking about it |
| 3.5 | **Search the web** | `Who won the last IPL final?` | Source chips (falls back to Wikipedia on the free key) |
| 3.6 | **Draw a sketch** | Draw a triangle → `What shape is this and what is its area formula?` | Sketch input |
| 3.7 | Microphone | Speak a question in Bengali mixed with English | Mixed-language voice input |
| 3.8 | Paste a very long text | — | It becomes an attachment instead of filling the box |

## Part 4: What a reply can hold ⭐

| # | Type | What you should see |
|---|---|---|
| 4.1 ⭐ | `Make a table of 3 major rivers of India with their lengths` | A table with **CSV** and **Excel** buttons |
| 4.2 ⭐ | `Write a Python function to reverse a string` → press **Run** | Python runs in the browser; output under the block |
| 4.3 ⭐ | `Draw a flowchart of photosynthesis` | A drawn diagram (Mermaid) |
| 4.4 | `Show the quadratic formula and solve x² − 5x + 6 = 0` | Proper maths (KaTeX) |
| 4.5 | `Make a bar chart of India's population in 1991, 2001, 2011` | A chart |
| 4.6 | `Make a mind map of the French Revolution` | An interactive mind map |
| 4.7 | `EMI for a 5 lakh loan at 9% for 3 years` | A working EMI calculator in the reply |
| 4.8 | `Set a 5 minute timer` · `Make a checklist for a trip to Darjeeling` · `Make a poll: tea or coffee?` | Timer, checklist, poll |
| 4.9 ⭐ | `What's the weather in Kolkata right now?` · `Convert 100 USD to INR` · `Any live cricket matches now?` | Live cards: Open-Meteo, Frankfurter, CricketData |
| 4.10 | `Write a 300-word essay on Diwali` → **Open in canvas** → select a paragraph → ask to make it shorter | Canvas side panel with edits to a part |

## Part 5: The chat header and the chat menu

The header controls are small icons; hover over one to see its name. The persona menu, 🎭 and **⋯** appear once the
chat has its first message, so send any message first. On a narrow window the row of icons scrolls sideways.

| # | Where | What to do | What you should see |
|---|---|---|---|
| 5.1 | Header, first item: the dropdown showing **💬 General** (Category) | Change it to **📚 Study** | The chat moves category; filter by it in the sidebar |
| 5.2 ⭐ | Header, the dropdown saying **No persona** (after the first message) | Pick **📚 Study Tutor** → `Solve 2x + 3 = 11` | Hints, not the answer |
| 5.3 | Header, ⚔️ crossed swords (**Persona duel**) | Pick two personas → `Should students use phones in class?` | Side-by-side answers |
| 5.4 | Header, 🎭 theatre masks (**Devil's advocate**; turns red when on) | Click it, then send `Homework should be banned` | Argues the other side |
| 5.5 | **Sidebar**, 👻 ghost icon next to **New chat** (**New temporary chat**) | Chat, then open another chat | The temporary chat is deleted, not kept |
| 5.6 | Header, far right: **⋯** (**Chat options**) | **Export as Markdown**, **Export as text**, **Save as PDF** | Downloads |
| 5.7 | **⋯** → **Share link…** | Open the link in Incognito | A read-only snapshot with an "AI-generated" watermark |
| 5.8 ⭐ | **⋯** → **Make notes & to-dos**, **Make flashcards**, **Quiz me on this chat** | Pick one | Opens Learn with the new item |

## Part 6: Learn (`/learn`)

| # | Tab | What to do | What you should see |
|---|---|---|---|
| 6.1 ⭐ | 🃏 Flashcards | Open the deck from 5.8, flip cards, mark easy/hard | Spaced repetition (day 1, 3, 7) |
| 6.2 | ❓ Quizzes | Take the quiz | Score and explanations |
| 6.3 | 🔁 Review | — | Cards due today |
| 6.4 ⭐ | 📸 Check my working | Upload the handwritten maths photo | The step that went wrong |
| 6.5 | 📒 Vocabulary | Add `ubiquitous` | Meaning and an example |
| 6.6 | 🎯 Focus | Start a Pomodoro | Focus timer |
| 6.7 | 📝 Notes | Open the notes from 5.8 | Notes and to-dos |

## Part 7: Second brain (`/brain`) and Memory and time (`/time`)

| # | Where | What to do | What you should see |
|---|---|---|---|
| 7.1 ⭐ | Second brain → 🔎 Ask my chats | `What did I ask about rivers?` | Finds the chat by meaning |
| 7.2 | New chat | Ask the rivers question again | "You asked this before" |
| 7.3 | Second brain → 📚 Knowledge base | Upload the PDF; import a Notion page or a Drive file | A knowledge base with citations |
| 7.4 | Second brain → 🗂 Smart folders, 🏷 Tags & settings | — | Automatic folders and tags |
| 7.5 ⭐ | Any chat | `Remember that my board exam is on 15 March` | A memory is saved |
| 7.6 | Memory and time → 🧠 Memory timeline | — | Memories by date; edit, expire, conflicts |
| 7.7 | Any chat | `Message me on Friday to revise chemistry` → Memory and time → ⏰ Reminders | A scheduled message (and a push notification) |
| 7.8 | 💌 Future you | Write a letter | Delivered in 3 months |
| 7.9 | ☀️ Daily digest, 📓 Mood journal | Turn on the digest; write one entry | Digest; a private journal with gentle resources |

## Part 8: Group rooms ⭐ (two windows side by side)

| # | Where | What to do | What you should see |
|---|---|---|---|
| 8.1 ⭐ | New room | Template **Study group** → name `Physics study group` → invite the second account | A room with its template |
| 8.2 ⭐ | Both windows | Chat normally, then `@Lumen what is inertia? one line` | Live messages; the AI answers only when @mentioned |
| 8.3 | **Room tools** → **Catch-up** | — | A summary of what you missed |
| 8.4 | **Room tools** → **Shared to-dos** | Add `Revise chapter 5` | Shared list |
| 8.5 | **Ask anonymously** | `Is it okay if I didn't understand Newton's second law?` | Anonymous question |
| 8.6 ⭐ | **Split a bill** | Photo of the receipt (or type `Pizza 600, drinks 200, 4 people, Riya paid`) | Who owes whom |
| 8.7 | **Read the room in** → বাংলা | — | Per-member translation |
| 8.8 ⭐ | **Room games** → quiz battle, Antakshari, 20 Questions, word chain, riddles | Play one round in both windows | Timer, scores, **Room leaderboard** |
| 8.9 | **About this room** | Room icon, banner, rules, welcome message, **Room AI limit**, **When Lumen answers** | Host settings |
| 8.10 | Room | `@Lumen help us decide: Darjeeling or Puri?` | Decision helper with a poll |

## Part 9: Modes (`/modes`)

| # | Tab | What to do | What you should see |
|---|---|---|---|
| 9.1 ⭐ | 📝 Exam day | Exam `GRE`, **Starts at** a date within the next 7 days, **Leave home at** before it, topics `percentages, ratios, probability` → **Start exam-day mode** | Countdown, checklist, a one-page revision sheet, reminders; chat pauses during the exam (switch it off afterwards). An exam more than 7 days away is refused on purpose |
| 9.2 | 🧸 Kids | Set a parent PIN → ask for a bedtime story | Safe content; stories |
| 9.3 | 👵 Simple | Turn it on | Big text, voice first |
| 9.4 | 🌙 Stories | Start a story → pick one of 3 choices | Story builder |

## Part 10: For India (`/india`) and Life tools (`/life`)

| # | Where | What to do | What you should see |
|---|---|---|---|
| 10.1 ⭐ | For India → 📄 Forms | Upload the form photo, language বাংলা | Every field explained in Bengali |
| 10.2 | 🏛 Schemes | Answer the questions (student, West Bengal, family income) | Schemes, each with its official link |
| 10.3 ⭐ | 🌾 Farmer | Potato, West Bengal | Live mandi prices from data.gov.in |
| 10.4 | ✉️ Letters & RTI | `A leave application to my school principal for 3 days` | A formal letter |
| 10.5 | 📅 Calendar | — | Festivals and holidays |
| 10.6 | Life tools → 💰 Money | Type `spent 250 on lunch` | Expense tracker with charts |
| 10.7 | ✅ Habits · 🧳 Trips · 🎁 Gifts · 💊 Medicines | `Read 20 pages` · `Darjeeling, 3 days, ₹15,000` · `gift for my sister, ₹1000` · a medicine reminder | Habit check-ins, a trip plan with budget, gift ideas, reminders |
| 10.8 | Any chat | Photo of your fridge + `What can I cook for 2?` | Recipe mode with a servings scaler |

## Part 11: Studio (`/studio`): voice, camera and media

| # | Tab | What to do | What you should see |
|---|---|---|---|
| 11.1 ⭐ | 🎥 Live | Camera or screen share → ask about what you show | Live help (Gemini Live) |
| 11.2 | 🎙 Recorder | Record 30 s of yourself explaining something | Transcript + summary |
| 11.3 | 🎧 Podcast | Pick a chat | A two-voice podcast |
| 11.4 | 🎬 Video | Upload a short clip | A summary of the video |
| 11.5 | 🖼 Pictures | A prompt | Needs your own Gemini key (the free shared key can't make images); it says so if missing |
| 11.6 | Chat header → headphones icon | Hands-free voice conversation | Talk and listen without typing |

## Part 12: Automations (`/automations`) and connections

| # | Tab | What to do | What you should see |
|---|---|---|---|
| 12.1 ⭐ | ⏰ Scheduled | `Every morning at 8, give me one vocabulary word` | A scheduled prompt |
| 12.2 | ⚙️ Workflows | PDF → summary → quiz → notify | A multi-step workflow run |
| 12.3 | 🤖 Agent | Add MCP server `https://mcp.deepwiki.com/mcp` → **Test** → ask the agent about a GitHub repo | Agent mode with tools |
| 12.4 ⭐ | 🔌 Connections | Google and Notion connected; **Find** under Drive / Notion → **Import to knowledge** | Your files in the knowledge base |
| 12.5 ⭐ | Under a reply with a date (`Plan a study session tomorrow at 5 pm`) | **Add to calendar** | A Google Calendar event |
| 12.6 | Under a reply | **Save as a Gmail draft** | A draft in Gmail (Lumen never sends) |
| 12.7 | Chat **⋯** → **Send summary to Discord/Slack…** | Needs a webhook URL (Settings → Developers) | A summary posted to your channel |

## Part 13: Outside the browser

| # | Where | What to do | What you should see |
|---|---|---|---|
| 13.1 ⭐ | Telegram → @sagnik_lumen_bot | `What is photosynthesis? One line.` | Answered from your Lumen account; the chat also appears in Lumen |
| 13.2 | Settings → **Developers** | Make a personal API key; add a webhook | Developer features |
| 13.3 | Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → the `lumen/extension` folder | In its options set the API address and your personal key → select text on any page → ask | The browser extension |
| 13.4 | Android phone | Install `android/app/build/outputs/apk/debug/app-debug.apk` | The home-screen widget: messages left today, New chat |
| 13.5 | Browser address bar | **Install** icon | Lumen as an installed app with push notifications |

The extension and the Android widget were first set up against the local API; in their settings screens, set the
live address `https://lumen-api-us.onrender.com`.

## Part 14: Settings (each tab once)

| # | Tab | Try |
|---|---|---|
| 14.1 | Profile | Avatar, status line |
| 14.2 | General · Chat & formats | **App language** (বাংলা, हिन्दी), chat layout (bubbles or document), send key, reply length, streaming speed, emoji level |
| 14.3 ⭐ | Appearance | Light/dark, accent colour, wallpaper, seasonal theme (Durga Puja, Diwali, Eid) |
| 14.4 ⭐ | Accessibility | Bengali and Hindi letter size, dyslexia-friendly font, high contrast, reduced motion, large touch |
| 14.5 | Voice | Regional voice and read-aloud speed |
| 14.6 | Personas · Memory · Prompts | Make your own persona and share its link; edit memories; save a prompt |
| 14.7 | Notifications | Quiet hours, which topics push |
| 14.8 | Family & class | A managed account for a child or a class, with content filter levels |
| 14.9 | Earn messages | Invite link and feedback rewards |
| 14.10 | AI key | Add your own free Gemini key |
| 14.11 ⭐ | Your data | **Download my data** (a JSON file); delete account (don't, in the video) |

## Part 15: Community, Grow and Play

| # | Where | What to do | What you should see |
|---|---|---|---|
| 15.1 | Community → 💡 Prompt gallery | Upvote a prompt | Shared prompts by category |
| 15.2 | Community → 🏅 Badges · ✨ What's new · 🗳 Feature ideas | — | Achievements, changelog, an idea board |
| 15.3 | Grow → ⭐ Plans | Buy **Pro** with a Razorpay **test** card (from Razorpay's test-card page) | A test payment; Pro turns on by itself (webhook) |
| 15.4 | Grow → 💬 Website widget | Make a widget with its own persona | An embeddable chat for any website |
| 15.5 | Grow → 🏫 School · ✨ Creators | — | School seats; creator personas |
| 15.6 | Play | 🎯 Today's challenge | Daily challenge, ⚡ Fastest today, 🏆 This week |

## Part 16: Admin (`/admin`) ⭐

| # | Tab | What to look at |
|---|---|---|
| 16.1 ⭐ | Overview | Users, messages, retention (DAU, day-1/day-7), quota forecast, per-feature use |
| 16.2 ⭐ | Settings & content | App name, system prompt, models and their order, limits, built-in personas, blocked words, email templates, legal pages |
| 16.3 | Quality & tests | 👎 comments grouped by theme, A/B tests, prompt playground, the evaluation set |
| 16.4 | Safety & journeys | Abuse alerts, reports, user journey replay (no message text) |
| 16.5 | People & announcements | Change someone's limit, bulk announcement banner |
| 16.6 | Site switches | Turn a feature off for everyone, maintenance mode |

## Part 17: Small things that are easy to miss

| # | Where | What |
|---|---|---|
| 17.1 | Bell icon | Notifications inbox |
| 17.2 | Saved messages (`/saved`) | Everything you saved with **Save message** |
| 17.3 | Trash (`/trash`) | Delete a chat, then restore it (kept 30 days) |
| 17.4 | Sidebar | Select several chats → archive / move / export together |
| 17.5 | Any page at phone width | Everything works on a phone, light and dark |
| 17.6 | `/status` | Public status page |
