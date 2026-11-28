// Right-click on selected words: "Ask Lumen about …". The selection is kept for the popup, which opens.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.create({ id: 'ask-selection', title: 'Ask Lumen about “%s”', contexts: ['selection'] });
  if (reason === 'install') {
    const { apiKey } = await chrome.storage.local.get('apiKey');
    if (!apiKey) chrome.runtime.openOptionsPage();
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'ask-selection' || !tab?.id) return;
  await chrome.storage.session.set({ pending: { tabId: tab.id, selection: (info.selectionText || '').slice(0, 8000) } });
  try { await chrome.action.openPopup(); } catch { /* older Chrome: the person clicks the toolbar button */ }
});
