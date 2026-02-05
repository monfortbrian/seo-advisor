console.log('SEO Advisor background script loaded');

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  console.log('Extension icon clicked, opening side panel');
  chrome.sidePanel.open({ windowId: tab.windowId });
});

// Listen for messages
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Background received message:', request);

  if (request.action === 'pageData') {
    console.log('Storing page data:', request.data);
    chrome.storage.local.set({ currentPageData: request.data }, () => {
      console.log('Page data stored');
      sendResponse({ status: 'saved' });
    });
    return true;
  }

  if (request.action === 'openSidePanel') {
    console.log('Opening side panel from floating button');
    if (sender.tab) {
      chrome.sidePanel.open({ windowId: sender.tab.windowId }, () => {
        sendResponse({ status: 'opened' });
      });
    }
    return true;
  }

  return true;
});
