# Lumen: video narration script (7–10 minutes)

This is what to **say**, word for word, in the order of the brief:

1. Introduce yourself
2. Introduce the project
3. The tech stack and why
4. Use cases
5. Research
6. A walkthrough of the whole frontend
7. Conclusion and links

Spoken at a normal pace, the script runs about **9 minutes**.

- *Italic lines* are what to show on screen.
- **"Quoted lines"** are what to say.
- Text in [brackets] is for you to fill in.

**Links to put in the video description and the submission form:**

| What | Link |
|---|---|
| GitHub | https://github.com/SagnikBhowmik77/lumen |
| Frontend (Vercel) | https://lumen-mocha-two.vercel.app |
| Backend (Render) | https://lumen-api-us.onrender.com/api/health |
| Documentation | the README on GitHub, plus `ROADMAP.md`, `docs/KEYS.md` and the Postman collection in `docs/` |

---

## Before you press record

1. **Wake the server.** Open https://lumen-api-us.onrender.com/api/health and wait until it shows
   `"connected":true`. The free server sleeps after 15 idle minutes, and its first answer can take up to a minute.
2. **Plan around Gemini's speed.** On the free tier a reply can take anywhere from 3 to 45 seconds when Google is busy.
   - Prepare the chats you want to show **before** recording (list below), and send only **two** messages live.
   - While you wait for a live reply, keep talking, or cut the wait out when editing.
   - Each account gets 15 messages a day, and preparing the demo uses many. Prepare on the day before, or add your
     own free Gemini key in **Settings → AI key** for the demo account.
3. **Prepare the demo account** (signed in as `sagnik.kvtg@gmail.com`, which is the admin):
   - A chat with a table: ask `Make a table of 3 major rivers of India with their lengths`.
   - A chat with code: ask `Write a Python function to reverse a string`, then press **Run** on the code block once.
   - A chat with a diagram: ask `Draw a flowchart of photosynthesis`.
   - A PDF chat: attach [`docs/demo/class10-physics-notes.pdf`](demo/class10-physics-notes.pdf) to a new chat, wait
     until it shows as ready, then ask `What are the main points of chapter 1?`.
   - Flashcards: on one of those chats, open the chat menu (**⋯**) → **Make flashcards**.
   - A group room called *Physics study group* with a second account (sign it up in an Incognito window), with a few
     messages and one `@Lumen` question.
   - Telegram: @sagnik_lumen_bot is already linked to your account. Keep Telegram Desktop or your phone ready.
4. **Open these tabs, in order:**
   - the GitHub repo
   - the live app, signed out, on the landing page
   - the health link
5. **Get the window ready.**
   - Zoom Chrome to 100%.
   - Close other tabs.
   - Turn off notifications so nothing pops up while you record.
6. **Rehearse once with a timer.** If you run over, cut the lines marked *(optional)*.

---

## 1. Introduce yourself (0:00–0:20)

*Show: your face, or the landing page of the live app.*

**"Hi, I'm Sagnik Bhowmik, [a final-year B.Tech student in Computer Science at your college]. In this video I'll
present my full-stack project, Lumen: a free AI study and chat assistant, built for India."**

---

## 2. Introduction of the project (0:20–1:10)

*Show: the landing page at lumen-mocha-two.vercel.app. Scroll slowly.*

**"Apps like ChatGPT and Gemini are amazing, but they're built for someone who types in English, works alone, and can
pay for a subscription. A lot of students in India don't fit that picture. They ask in Bengali or Hindi, they switch
to English in the middle of a sentence, they study for board exams like WBBSE or CBSE, and they share one phone with
the family."**

**"Lumen is built for them. It answers in the language and script you write in, it reads aloud in Indian voices, it
explains at the right level for your exam, and it runs completely on free tiers, so nobody needs a card to use it."**

**"It started from a brief for an AI chat bot: sign-up, chat history, real-time replies, an admin panel, multilingual
replies and voice. I built that, and then kept going, one tested phase at a time, into a complete product: memory,
group rooms, learning tools, live voice and camera, tools for everyday Indian life, and Lumen outside the browser, on
Telegram, as an extension, a desktop app and an Android widget."**

---

## 3. Tech stack and why (1:10–2:40)

*Show: the README on GitHub, scrolled to "2. Tech stack and why". Then the architecture diagram in section 5.*

**"The frontend is Next.js 16 with React 19. The public pages, like the landing page and the privacy policy, are
rendered on the server, and the chat itself runs in the browser. For styling I used Tailwind CSS with my own design
tokens, so light, dark, high-contrast and the festival themes all come from one set of colours."**

**"The backend is Node.js with Express 5. Every request is validated with zod. Replies are streamed word by word over
Socket.IO, which also powers the group rooms."**

**"The database is MongoDB Atlas. A chat message in Lumen can be very different from the next one: it can have
branches, a thread, files, a table or a tool card. A document database handles that naturally. Files and PDF text are
stored in the database too, so the server keeps nothing on its own disk."**

**"The AI is Google's Gemini API on the free tier. One free key gives me chat, image understanding, embeddings for
searching by meaning, speech, transcription and live voice. If a model is busy, Lumen automatically moves to the next
one."**

**"Sign-in is my own JWT authentication with bcrypt, plus Google and GitHub sign-in, passkeys and two-step login.
Email goes through Brevo, payments through Razorpay in test mode, and the Telegram bot uses a webhook."**

**"The frontend is hosted on Vercel and the API on Render, both free, both deploying automatically when I push to
GitHub. Everything is tested: 337 API tests, 119 browser tests with Playwright, and a Postman collection with over 400
requests."**

---

## 4. Use cases (2:40–3:30)

*Show: the README, section "3. Use cases".*

**"Who is Lumen for? A Class 10 student in West Bengal asks a question in Bengali, gets an answer the right length for a
5-mark question, and turns the chat into flashcards that come back on day 1, 3 and 7."**

**"Someone preparing for JEE or NEET picks the Study Tutor, which gives hints instead of answers, and uploads a photo
of their working to see exactly where it went wrong."**

**"A study group, or a family planning a trip, opens a group room. Lumen only answers when someone @mentions it, keeps
a shared to-do list, runs polls and even splits the bill from a photo of the receipt."**

**"And a parent or grandparent can switch on elderly mode with big text and voice, or get help filling in a
government form, field by field, in Bengali or Hindi."**

---

## 5. Research (3:30–4:40)

*Show: the README, section "4. Research".*

**"A few things I found while building it shaped the design."**

**"First, the free tier. I measured it: about 20 requests per model per day, and the newest models are often busy. So
Lumen has a daily limit per person, caches repeated questions, falls back to the next model, and lets people add
their own free key."**

**"Second, where the server runs. I first deployed the API to Render's Singapore region, close to my database in
Mumbai. Gemini refused every request from there with 'user location is not supported', and Telegram failed too. I
traced it in the logs and moved the API to Oregon, where both work."**

**"Third, Indian scripts. Bengali uses invisible joiner characters to build conjuncts. Lumen strips invisible
characters from outside text, because that's a known prompt-injection trick, but it keeps exactly the ones Bengali and
Hindi need."**

**"Fourth, safety. Every web page, PDF or Notion page is fenced off as untrusted text, so hidden instructions in it
can't take over the AI. And because India's DPDP Act requires a parent's consent for users under 18, sign-up asks for
age and emails a consent link to a parent."**

---

## 6. Walkthrough of the frontend (4:40–8:40)

### 6.1 Landing and sign-in (4:40–5:05)

*Show: the landing page, then **Log in** → **Continue with GitHub**. You land on the chat home.*

**"This is the landing page. I'll sign in with GitHub. Google, email and passkeys work too. The home screen greets me,
shows the daily message counter and suggests prompts based on what I use."**

### 6.2 A live chat in Bengali (5:05–5:50)

*Show: type `এক লাইনে বলো: সুন্দরবন কোথায়?` and send. While it streams, point at the buttons under the reply.*

**"I'll ask in Bengali where the Sundarbans are. The reply streams in word by word, in Bengali, and suggests follow-up
questions in Bengali too. Under every reply I can copy it, hear it read aloud, regenerate it, rate it, or react."**

*Show (optional): click the speaker icon for a second; then edit your question (pencil) and switch between ‹ 1/2 ›.*

**"If I edit my question, the chat branches, and I can switch between versions."** *(optional)*

### 6.3 What a reply can hold (5:50–6:30)

*Show: the prepared chats one after another: the rivers table (click **CSV**), the Python code (click **Run**), the
photosynthesis flowchart.*

**"Replies aren't just text. Tables can be downloaded as CSV or Excel. Python code runs right inside the browser, and
the output appears under it. And diagrams, maths and charts are drawn properly."**

### 6.4 PDFs and learning (6:30–7:05)

*Show: the PDF chat, pointing at the page citation in the answer; then open the flashcards and flip one; then open the
persona menu in the chat header and pick **📚 Study Tutor**.*

**"Here I dropped in my class notes. Lumen answers from the PDF and cites the page. From any chat I can make notes,
a quiz, or flashcards with spaced repetition. And the Study Tutor gives hints instead of handing over the answer."**

### 6.5 Group rooms (7:05–7:35)

*Show: the Physics study group room with the second window side by side; type `@Lumen explain Newton's third law in
one line` in one window.*

**"This is a group room with a friend. Messages appear live for both of us, and Lumen only joins in when someone
mentions it. Rooms also have polls, a shared to-do list, a daily recap and games like quiz battles."**

### 6.6 Outside the browser (7:35–8:00)

*Show: Telegram: send `What is photosynthesis? One line.` to @sagnik_lumen_bot and wait for the answer. Then in Lumen,
**Automations → Connections**, showing Google and Notion connected.*

**"Lumen also lives outside the browser. Here's the Telegram bot answering from my Lumen account. In Connections I've
linked Google, so replies can become Calendar events or Gmail drafts, and Notion, so my pages become a knowledge base.
There's also a Chrome extension, a desktop app and an Android widget."**

### 6.7 Settings and admin (8:00–8:40)

*Show: Settings, flipping between light and dark, an accent colour and the Bengali and Hindi letter size; then **Your
data**. Then the Admin dashboard and **Settings & content**.*

**"Settings let everyone make Lumen their own: theme, accent, font size for Bengali and Hindi, chat layout, and
notifications. Under Your data I can download everything as a file, or delete my account with fourteen days to change
my mind."**

**"And as the admin, I see usage, retention and the daily quota forecast, read thumbs-down feedback grouped by theme,
and change the app's name, the AI's instructions, models, limits and the privacy policy without redeploying."**

*Show (optional): resize the window to phone width for two seconds.*

**"And all of it works on a phone, in light or dark."** *(optional)*

---

## 7. Conclusion and links (8:40–9:10)

*Show: the GitHub repo, then the README's "Known limits".*

**"So that's Lumen: a complete AI assistant that runs entirely on free services, and is built for students and
families who think in Bengali or Hindi. It's honest about its limits: the free Gemini tier is sometimes slow, and the
free server sleeps when nobody is using it."**

**"The code is on GitHub, the app is live on Vercel with the API on Render, and all the links and documentation are in
the description. Thank you for watching."**
