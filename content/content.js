// content/content.js - Dynamic Module Loader
// Loads the main ES module content script into the isolated page context.
(async () => {
  try {
    const src = chrome.runtime.getURL('content/main.js');
    await import(src);
  } catch (error) {
    console.error('[Keka Leave Calculator] ES Module loader failed:', error);
  }
})();
