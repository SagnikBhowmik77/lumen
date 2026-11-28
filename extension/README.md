# Lumen browser extension

Ask Lumen about the page you are reading, or about words you select. Each question is saved as a
chat in your Lumen account ("About: <page title>"), so you can carry on in the app.

## Install (Chrome, Edge, Brave)
1. Open `chrome://extensions` and switch on **Developer mode**.
2. **Load unpacked** and pick this `extension` folder.
3. The settings page opens. In Lumen go to **Settings > Developers**, create a key named
   "Browser extension", paste it, check the two addresses, and press **Save and connect**.
   For a deployed server Chrome asks once for access to that one address.

## Use
- Click the Lumen button (or press **Alt+L**) on any web page, then ask or pick a quick question.
- Select words, right-click, **Ask Lumen about "..."**.
- **Open in Lumen** continues the same chat in the app.

## Privacy
The page text is read only when you open the extension on that page (`activeTab`), and is sent only
to your own Lumen server. Browser pages, the extension store and local files are never read.
Questions count towards your daily messages, like any message.

## How it works
`POST /api/v1/page` (personal API key) creates the chat with the page as a pasted attachment;
follow-ups send the `chatId`. Tests: `server/test/phaseY.test.js` and `client/e2e/extension.spec.js`
(loads this folder into real Chrome over CDP).
