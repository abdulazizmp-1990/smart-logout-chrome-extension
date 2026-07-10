import { StorageManager } from '../utils/storage.js';

// Track the date of the last target met notification to prevent spamming
let lastNotificationDate = null;

// Initialize extension settings on install
chrome.runtime.onInstalled.addListener(async () => {
  console.log('[Keka Background] Extension installed. Initializing defaults...');
  const settings = await StorageManager.getSettings();
  await StorageManager.saveSettings(settings);
});

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'UPDATE_STATUS') {
    const { remainingMinutes, isTargetMet, leaveTimeFormatted } = message.data;
    
    // 1. Update Badge
    updateBadge(remainingMinutes, isTargetMet);

    // 2. Trigger Notification if target is met
    if (isTargetMet) {
      triggerCompletionNotification();
    }
    
    sendResponse({ success: true });
  }
  return true;
});

/**
 * Updates the extension icon badge based on remaining time.
 * @param {number} remainingMinutes 
 * @param {boolean} isTargetMet 
 */
function updateBadge(remainingMinutes, isTargetMet) {
  if (isTargetMet) {
    chrome.action.setBadgeText({ text: 'Done' });
    chrome.action.setBadgeBackgroundColor({ color: '#10B981' }); // Tailwind Emerald 500
    return;
  }

  if (remainingMinutes === undefined || remainingMinutes < 0) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }

  const hours = Math.floor(remainingMinutes / 60);
  const mins = Math.round(remainingMinutes % 60);

  let badgeText = '';
  if (hours > 0) {
    badgeText = `${hours}h`;
  } else {
    badgeText = `${mins}m`;
  }

  chrome.action.setBadgeText({ text: badgeText });
  chrome.action.setBadgeBackgroundColor({ color: '#F59E0B' }); // Tailwind Amber 500
}

/**
 * Triggers a system notification once per day when the target is met.
 */
async function triggerCompletionNotification() {
  const todayStr = new Date().toDateString();
  
  // If already notified today, skip
  if (lastNotificationDate === todayStr) {
    return;
  }

  const settings = await StorageManager.getSettings();
  if (!settings.notificationsEnabled) {
    return;
  }

  chrome.notifications.create('keka-target-completed', {
    type: 'basic',
    iconUrl: '/icons/128.png',
    title: 'Keka Weekly Hours Met!',
    message: 'You have completed your required weekly hours. You may log out now.',
    priority: 2,
    requireInteraction: true
  }, () => {
    lastNotificationDate = todayStr;
    console.log('[Keka Background] Notification displayed for target met.');
  });
}
