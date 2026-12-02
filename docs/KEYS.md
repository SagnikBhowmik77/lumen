# Lumen: the keys and details to give

Everything here is free. Button names on other websites change now and then, so if a label below doesn't match exactly, look for the closest one.

**How to send me a value:** paste it in the chat with its name, for example `BREVO_API_KEY = xkeysib-...`. I put it in `server/.env` (and in Render once the app is deployed). I never print a secret back.

**Already set, nothing to do:** MongoDB, Gemini, JWT secret, admin emails, web push (VAPID) keys, and the AI key secret.

---

## Part A: do these now (before deploying)

### 1. Email through Brevo (most important)
Password reset, email confirmation, the parent's consent link, sign-in alerts and the deletion notice all need this. Until it is set, those features say "email is not set up" instead of pretending they work.

1. Go to **https://www.brevo.com** and click **Sign up free**. The free plan sends 300 emails a day.
2. Confirm your email and fill in the short profile form. Pick **Transactional** if it asks what you'll send.
3. Add a sender: click your name (top right) → **Senders, Domains & Dedicated IPs** → **Senders** → **Add a sender**.
   - From name: `Lumen`
   - From email: an address you can open (your Gmail is fine for now).
   - Brevo emails a code to that address. Enter it to verify.
4. Create the key: click your name → **SMTP & API** → the **API Keys** tab → **Generate a new API key** → name it `lumen` → copy it. It starts with `xkeysib-`. **Do not pick the SMTP key**; Lumen uses the API key.
5. Send me:
   - `BREVO_API_KEY` = the key from step 4
   - `EMAIL_FROM` = the sender email you verified in step 3
   - `EMAIL_FROM_NAME` = `Lumen` (optional; it's the default)

Note: emails from a Gmail sender sometimes land in spam. That's fine for a demo. A custom domain fixes it later.

### 2. Owner details for the privacy policy and terms
No key needed. Do it yourself in the app:

1. Log in with your admin account → **Admin** → **Settings & content** tab → **Legal pages**.
2. Fill in **Owner name** (your name, or a project name like "Sagnik Labs") and **Contact email** (where people write about their data). Click **Save**.
3. Read the privacy and terms drafts on the same screen and edit anything that's wrong.

Lumen's legal pages are drafts. If real users will sign up, a lawyer should read them.

### 3. Razorpay test keys (payments)
**Test mode only. No real money moves.** Lumen refuses live keys unless `RAZORPAY_ALLOW_LIVE` is set, and we won't set it.

1. Go to **https://dashboard.razorpay.com/signup** and sign up. You don't need to finish KYC for test mode.
2. Make sure the switch at the top of the dashboard says **Test Mode**.
3. **Account & Settings** → **API Keys** (under "Website and app settings") → **Generate Test Key**. Copy both values now; the secret is shown only once.
4. Send me:
   - `RAZORPAY_KEY_ID` (starts with `rzp_test_`)
   - `RAZORPAY_KEY_SECRET`
5. The webhook comes after deploy (see step 8).

### 4. Optional live-data keys (skip any you don't want)
| What it adds | Where to get it | Send me |
|---|---|---|
| Mandi (crop) prices | https://data.gov.in → **Sign Up** → log in → **My Account** → copy the API key | `DATA_GOV_IN_KEY` |
| Live cricket scores | https://cricketdata.org → **Sign up** (free: 100 calls a day) → the dashboard shows your API key | `CRICKET_API_KEY` |
| Error alerts sent to Sentry (Lumen already logs errors in Admin → Errors) | https://sentry.io → sign up (free Developer plan) → **Create project** → platform **Node.js** → copy the **DSN** (it looks like `https://...@o123.ingest.sentry.io/456`) | `SENTRY_DSN` |

### 5. Telegram bot (optional)
1. In Telegram, open **@BotFather** → send `/newbot` → pick a name (`Lumen`) and a username ending in `bot` (for example `lumen_sagnik_bot`).
2. BotFather replies with a token like `123456789:AA...`. Send me `TELEGRAM_BOT_TOKEN`.
3. I generate `TELEGRAM_WEBHOOK_SECRET` myself. The bot goes live after deploy, because Telegram needs an https address.

WhatsApp: skip it for now. It needs a Meta business account and phone number verification.

---

## Part B: accounts for deploying
You need:
- **Render** (https://render.com) for the API. Sign in with GitHub. Free plan.
- **Vercel** (https://vercel.com) for the website. Sign in with GitHub. Free Hobby plan.

You already use both for Hopin and Spendwise, so just confirm the same accounts are fine. When we deploy, I'll tell you the two addresses:
- `API_URL`, like `https://lumen-api-xxxx.onrender.com`
- `APP_URL`, like `https://lumen-xxxx.vercel.app`

Everything in Part C uses those addresses. Wherever you see `<API_URL>`, use the real Render address with no slash at the end.

**Live addresses (since 2026-12-02):**
- `API_URL` = `https://lumen-api-us.onrender.com` (Render, **Oregon**)
- `APP_URL` = `https://lumen-mocha-two.vercel.app` (Vercel)

The API must not run in Render's Singapore region: Gemini answers "User location is not supported"
from there, and calls to Telegram failed too.

---

## Part C: after deploy (these need the live addresses)

### 6. "Continue with Google" sign-in and Google integrations
One Google client covers both sign-in and the Calendar, Gmail drafts and Drive integration.

1. Go to **https://console.cloud.google.com** → the project picker at the top → **New project** → name it `Lumen` → **Create**, then select it.
2. **APIs & Services** → **Library**. Search for and **Enable** each of these: **Google Calendar API**, **Gmail API**, **Google Drive API**.
3. **APIs & Services** → **OAuth consent screen** (it may be called **Google Auth Platform → Branding**):
   - User type: **External**
   - App name `Lumen`, support email = yours, developer contact = yours
   - Under **Data access** / **Scopes**, add: `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`, `.../auth/calendar.events`, `.../auth/gmail.compose`, `.../auth/drive.readonly`
   - Under **Audience** / **Test users**, add your own Gmail (and anyone else who will test). While the app is in Testing mode, only these people can connect Calendar, Gmail and Drive.
4. **APIs & Services** → **Credentials** → **Create credentials** → **OAuth client ID**:
   - Application type: **Web application**, name `Lumen web`
   - **Authorized JavaScript origins**: `<APP_URL>`
   - **Authorized redirect URIs**: add **both**:
     - `<API_URL>/api/auth/oauth/google/callback`
     - `<API_URL>/api/integrations/google/callback`
   - Click **Create**.
5. Send me `GOOGLE_CLIENT_ID` (ends in `.apps.googleusercontent.com`) and `GOOGLE_CLIENT_SECRET` (starts with `GOCSPX-`).

### 7. "Continue with GitHub" sign-in
1. GitHub → your picture → **Settings** → **Developer settings** (at the bottom) → **OAuth Apps** → **New OAuth App**.
2. Fill in:
   - Application name: `Lumen`
   - Homepage URL: `<APP_URL>`
   - Authorization callback URL: `<API_URL>/api/auth/oauth/github/callback`
3. **Register application** → **Generate a new client secret**.
4. Send me `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

### 8. Razorpay webhook
This tells Lumen when a test payment succeeds, so Pro turns on by itself.
1. Razorpay dashboard (still in **Test Mode**) → **Account & Settings** → **Webhooks** → **Add New Webhook**.
2. Fill in:
   - Webhook URL: `<API_URL>/api/billing/webhook`
   - Secret: make up a long random string (or ask me for one) and keep it
   - Active events: tick **payment.captured** and **order.paid**
3. **Create Webhook**, then send me `RAZORPAY_WEBHOOK_SECRET` (the string from the Secret field).

### 9. Notion integration (optional)
1. Go to **https://www.notion.so/profile/integrations** → **New integration**.
2. Name it `Lumen`, pick your workspace, set the type to **Public**.
3. Fill in the details Notion asks for: website `<APP_URL>`, privacy policy `<APP_URL>/privacy`, terms `<APP_URL>/terms`, and your email.
4. Redirect URI: `<API_URL>/api/integrations/notion/callback`.
5. Save, then open the **Configuration** tab and send me `NOTION_CLIENT_ID` and `NOTION_CLIENT_SECRET` (the OAuth client ID and secret).

### 10. Turn on the Telegram bot
After deploy, I run the admin setup (`POST /api/admin/bridges/telegram/setup`). It registers `<API_URL>/api/bridges/telegram/webhook` with Telegram. You don't need to do anything for this step.

---

## One question for you
**City in sign-in alerts.** Right now a "new sign-in" email shows the device and IP address. Showing a city ("near Kolkata") would mean sending the IP address to a free lookup service such as ipapi.co. Do you want that, or keep it IP only (more private)?

---

## Quick checklist
| # | When | You send me | Required? |
|---|---|---|---|
| 1 | Now | `BREVO_API_KEY`, `EMAIL_FROM`, (`EMAIL_FROM_NAME`) | Yes |
| 2 | Now | — (fill in Admin → Legal pages yourself) | Yes |
| 3 | Now | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | For payments |
| 4 | Now | `DATA_GOV_IN_KEY`, `CRICKET_API_KEY`, `SENTRY_DSN` | Optional |
| 5 | Now | `TELEGRAM_BOT_TOKEN` | Optional |
| B | Now | "yes, use my Render + Vercel" | Yes |
| 6 | After deploy | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For Google sign-in and integrations |
| 7 | After deploy | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | For GitHub sign-in |
| 8 | After deploy | `RAZORPAY_WEBHOOK_SECRET` | For payments |
| 9 | After deploy | `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET` | Optional |
| — | Any time | City in sign-in alerts: yes or no | Your choice |
