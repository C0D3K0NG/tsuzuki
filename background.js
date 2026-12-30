import './mal.js';

// Toolbar button opens the library, reusing its tab if it is already open.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('library.html');
  const open = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
  const ctx = open.find(c => c.documentUrl?.startsWith(url));
  if (ctx) chrome.tabs.update(ctx.tabId, { active: true });
  else chrome.tabs.create({ url });
});

// The player can live in an iframe that doesn't know which episode it is
// playing. Pass its position up to the page, which does.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'player' && sender.tab) {
    chrome.tabs.sendMessage(sender.tab.id, { ...msg, type: 'player-relay' }, { frameId: 0 }).catch(() => {});
  }
});
