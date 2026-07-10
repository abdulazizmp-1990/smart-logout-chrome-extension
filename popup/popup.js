import { StorageManager } from '../utils/storage.js';
import { formatMinutesToHours } from '../utils/helpers.js';

// DOM States
const stateNotOnKeka = document.getElementById('state-not-on-keka');
const stateNotSupported = document.getElementById('state-not-supported');
const stateNoLogin = document.getElementById('state-no-login');
const stateDashboard = document.getElementById('state-dashboard');

// Dashboard Elements
const resultLeaveAt = document.getElementById('result-leave-at');
const targetMetBadge = document.getElementById('target-met-badge');
const statCompleted = document.getElementById('stat-completed');
const statRequired = document.getElementById('stat-required');
const statRemaining = document.getElementById('stat-remaining');
const detailLogin = document.getElementById('detail-login');
const detailShift = document.getElementById('detail-shift');
const leaveBanner = document.getElementById('leave-banner');

// Control Buttons
const refreshBtn = document.getElementById('refresh-btn');
const refreshIcon = document.getElementById('refresh-icon');
const settingsBtn = document.getElementById('settings-btn');
const openKekaBtn = document.getElementById('open-keka-btn');
const viewHistoryLink = document.getElementById('view-history-link');

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Sync theme preference first
  const settings = await StorageManager.getSettings();
  applyTheme(settings.theme);

  // 2. Load latest calculations
  await updatePopupData();
});

// Apply theme to popup body
function applyTheme(theme) {
  let isDark = false;
  if (theme === 'dark') {
    isDark = true;
  } else if (theme === 'system') {
    isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  if (isDark) {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

// Main logic to fetch data and update UI
async function updatePopupData(isManualRefresh = false) {
  if (isManualRefresh) {
    refreshIcon.classList.add('animate-spin');
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab) {
      showState(stateNotOnKeka);
      return;
    }

    const url = tab.url || '';
    const isKeka = url.includes('keka.com');

    if (!isKeka) {
      showState(stateNotOnKeka);
      return;
    }

    // 1. Render cache immediately for speed
    const cached = await chrome.storage.local.get('keka_latest_calculation');
    const hasCache = cached && cached.keka_latest_calculation;
    
    if (hasCache) {
      renderDashboard(cached.keka_latest_calculation);
    }

    // 2. Request fresh scan from content script
    chrome.tabs.sendMessage(tab.id, { type: 'FORCE_REFRESH' }, (response) => {
      if (isManualRefresh) {
        setTimeout(() => refreshIcon.classList.remove('animate-spin'), 600);
      }

      if (chrome.runtime.lastError || !response || !response.success || !response.data) {
        // Content script not loaded or not on attendance page
        if (!hasCache) {
          showState(stateNotSupported);
        }
        return;
      }

      renderDashboard(response.data);
    });

  } catch (error) {
    console.error('[Keka Extension Popup] Error updating data:', error);
    if (isManualRefresh) {
      refreshIcon.classList.remove('animate-spin');
    }
  }
}

// Show a specific UI state overlay and hide others
function showState(activeState) {
  stateNotOnKeka.classList.add('hidden');
  stateNotSupported.classList.add('hidden');
  stateNoLogin.classList.add('hidden');
  stateDashboard.classList.add('hidden');

  activeState.classList.remove('hidden');
}

// Render calculation results on the dashboard
function renderDashboard(data) {
  // If today's login time is missing, we cannot calculate leave time
  if (data.loginTimeFormatted === 'N/A' && data.completedMinutes === 0) {
    showState(stateNoLogin);
    return;
  }

  showState(stateDashboard);

  // Render values
  resultLeaveAt.innerText = data.leaveTimeFormatted || 'N/A';
  statCompleted.innerText = formatMinutesToHours(data.completedMinutes);
  statRequired.innerText = formatMinutesToHours(data.requiredMinutes);
  statRemaining.innerText = formatMinutesToHours(data.remainingMinutes);
  
  detailLogin.innerText = data.loginTimeFormatted || 'N/A';
  detailShift.innerText = data.shift || 'N/A';

  // Highlight style if target is met
  if (data.isTargetMet) {
    targetMetBadge.classList.remove('hidden');
    resultLeaveAt.className = 'text-3xl font-extrabold text-green-600 dark:text-green-400 tracking-tight mt-1';
    leaveBanner.className = 'bg-green-50 dark:bg-green-950/20 border border-green-100 dark:border-green-900/30 rounded-2xl p-4 flex flex-col items-center text-center';
    statRemaining.className = 'text-sm font-extrabold text-green-500 mt-1';
  } else {
    targetMetBadge.classList.add('hidden');
    resultLeaveAt.className = 'text-3xl font-extrabold text-blue-600 dark:text-blue-400 tracking-tight mt-1';
    leaveBanner.className = 'bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl p-4 flex flex-col items-center text-center';
    statRemaining.className = 'text-sm font-extrabold text-amber-500 mt-1';
  }
}

// BIND ACTIONS

refreshBtn.addEventListener('click', () => {
  updatePopupData(true);
});

settingsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

viewHistoryLink.addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

openKekaBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://app.keka.com/' });
});
