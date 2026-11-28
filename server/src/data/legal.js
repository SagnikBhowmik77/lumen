// Phase Z2/Z3: default legal pages and email templates. Admins edit them in Admin → Site; these are the
// starting text. The pages describe what Lumen actually does with data. They are DRAFTS for the owner
// and a lawyer to check against India's Digital Personal Data Protection Act, 2023 and its Rules before
// launch: they are not legal advice. {{placeholders}} are filled in when shown or sent.

export const DEFAULT_PAGES = {
  privacy: {
    title: 'Privacy policy',
    body: `**Who we are.** {{appName}} is an AI chat assistant run by {{ownerName}}. For anything about your data, write to our grievance officer: {{contactEmail}}.

## What we collect and why
- **Your account:** name, email, a scrambled (hashed) password, and the settings you choose. Needed to sign you in and remember your choices.
- **What you write and upload:** chats, files, photos, voice notes you choose to send, saved messages and notes. Needed to answer you and keep your history.
- **Memories:** short facts Lumen remembers about you (for example your exam date). You can see, edit, pause or delete each one in Settings → Memory, or switch memory off.
- **Usage counts:** how many messages you send each day (for the daily limit), and which features are used. If "Help improve Lumen" is on, the pages and buttons you use (never what you type) are kept for 30 days.
- **Security:** the devices and browsers signed in to your account, and failed sign-in attempts, to protect your account.
- **Payments (Pro or school plans only):** Razorpay handles card and UPI details; we keep only the order and payment ids, amount and status.

## Who processes it
- **Google Gemini API** writes the AI answers. What you send in a chat is sent to Google to produce the reply. While Lumen uses Gemini's free tier, Google may use that content to improve its products; do not share secrets, passwords, ID numbers or health details in chats.
- **Hosting:** our servers and database run with cloud providers (Render, Vercel, MongoDB Atlas). They store data for us and may keep it outside India.
- We do **not** sell your data or show ads.

## How long we keep it
Chats stay until you delete them (deleted chats go to Trash first, then are removed). Temporary chats are removed within a day. When you delete your account, everything is removed after a 14-day grace period in which you can cancel.

## Your rights
You can: see and download your data (Settings → Security → Download my data); correct it; delete chats, memories or your whole account; withdraw consent at any time (by deleting your account or switching features off); and name someone to act for you. Write to {{contactEmail}} with any complaint; we reply within 30 days. If you are not satisfied you may complain to the Data Protection Board of India.

## Children
People under 18 need a parent or guardian's consent to use {{appName}}. A parent can link their account to a child's (Settings → Family & class) and turn on kids mode. We do not track children's behaviour or show them targeted ads.

## Changes
If we change this policy we will show a notice in the app and ask for your consent again when the change matters.

*Last updated {{updatedAt}}.*`,
  },
  terms: {
    title: 'Terms of service',
    body: `By creating an account you agree to these terms. If you are under 18, a parent or guardian must agree for you.

## Using {{appName}}
- Use it lawfully. Do not use it to harass people, to make harmful or illegal content, to send spam, or to try to break or overload the service.
- In group rooms, follow the room's rules. Room hosts and admins may remove messages or people.
- Replies are written by AI. They can be wrong, out of date or incomplete. Check anything important (health, money, law, exams) with a reliable source or a professional.

## Your content
What you write and upload stays yours. You let us store and process it to run the service for you, as the privacy policy explains. Do not upload things you do not have the right to share.

## Free and paid plans
The free plan has a daily message limit, which may change. Paid plans (when offered) are charged through Razorpay; what you get and the price are shown before you pay.

## Accounts
Keep your password safe. We may suspend accounts that break these terms. You can delete your account at any time from Settings.

## Liability
{{appName}} is provided as it is. To the extent the law allows, we are not responsible for decisions made using AI answers.

## Contact
{{ownerName}} · {{contactEmail}}

*Last updated {{updatedAt}}.*`,
  },
};

export const DEFAULT_EMAILS = {
  welcome: {
    subject: 'Welcome to {{appName}}',
    body: 'Hi {{name}},\n\nWelcome to {{appName}}! Ask anything in English, বাংলা or हिन्दी, and add your PDFs and notes so answers come from your own material.\n\nOpen {{appName}}: {{link}}\n\nIf you did not create this account, reply to this email and we will remove it.',
  },
  verify: {
    subject: 'Confirm your email for {{appName}}',
    body: 'Hi {{name}},\n\nConfirm this is your email address by opening this link within 24 hours:\n{{link}}\n\nIf you did not sign up for {{appName}}, you can ignore this email.',
  },
  reset: {
    subject: 'Reset your {{appName}} password',
    body: 'Hi {{name}},\n\nSomeone asked to reset the password for your {{appName}} account. Open this link within 30 minutes to choose a new one:\n{{link}}\n\nIf it was not you, ignore this email; your password stays the same.',
  },
  parent: {
    subject: '{{name}} would like to use {{appName}}',
    body: 'Hello,\n\n{{name}} signed up for {{appName}}, an AI chat assistant, and said they are under 18. Under Indian law they need a parent or guardian to agree before they can use it.\n\nRead what we collect: {{privacyLink}}\nIf you agree, open this link within 7 days:\n{{link}}\n\nIf you do not agree or do not know {{name}}, ignore this email; the account stays locked.',
  },
  loginAlert: {
    subject: 'New sign-in to your {{appName}} account',
    body: 'Hi {{name}},\n\nYour account was just signed in on {{device}} at {{time}}.\n\nIf this was you, there is nothing to do. If not, change your password now: {{link}}',
  },
  deletion: {
    subject: 'Your {{appName}} account will be deleted on {{date}}',
    body: 'Hi {{name}},\n\nYou asked us to delete your {{appName}} account. It and everything in it will be removed on {{date}}.\n\nChanged your mind? Just sign in before then to cancel: {{link}}',
  },
};

// Replaces {{key}} with values; unknown keys are left visible so a missing value is noticed.
export function fill(text, values) {
  return String(text).replace(/\{\{(\w+)\}\}/g, (m, k) => (values[k] !== undefined && values[k] !== null && values[k] !== '' ? String(values[k]) : m));
}
