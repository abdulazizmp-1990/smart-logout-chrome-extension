import { StorageManager } from '../utils/storage.js';

// DOM Elements
const form = document.getElementById('settings-form');
const weeklyHoursInput = document.getElementById('weeklyHours');
const minPercentInput = document.getElementById('minimumPercentage');
const lunchInput = document.getElementById('lunchBreakMinutes');
const themeSelect = document.getElementById('theme');
const calcModeSelect = document.getElementById('calculationMode');
const notifyCheck = document.getElementById('notificationsEnabled');
const widgetCheck = document.getElementById('widgetEnabled');
const autoRefreshCheck = document.getElementById('autoRefresh');
const saveStatus = document.getElementById('save-status');

const historyTableBody = document.getElementById('history-table-body');
const clearHistoryBtn = document.getElementById('clear-history-btn');
const exportCsvBtn = document.getElementById('export-csv-btn');

// Initialize Options Page
document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await loadHistory();
  
  // Listen for system theme changes if set to system
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', async () => {
    const settings = await StorageManager.getSettings();
    if (settings.theme === 'system') {
      applyTheme('system');
    }
  });
});

// Load and populate settings
async function loadSettings() {
  const settings = await StorageManager.getSettings();
  
  weeklyHoursInput.value = settings.weeklyHours;
  minPercentInput.value = settings.minimumPercentage;
  lunchInput.value = settings.lunchBreakMinutes;
  calcModeSelect.value = settings.calculationMode || 'gross';
  themeSelect.value = settings.theme;
  
  notifyCheck.checked = settings.notificationsEnabled;
  widgetCheck.checked = settings.widgetEnabled;
  autoRefreshCheck.checked = settings.autoRefresh;

  applyTheme(settings.theme);
}

// Apply theme class to document element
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

// Form Submission (Save settings)
form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const newSettings = {
    weeklyHours: parseFloat(weeklyHoursInput.value),
    minimumPercentage: parseFloat(minPercentInput.value),
    lunchBreakMinutes: parseInt(lunchInput.value, 10) || 0,
    calculationMode: calcModeSelect.value || 'gross',
    theme: themeSelect.value,
    notificationsEnabled: notifyCheck.checked,
    widgetEnabled: widgetCheck.checked,
    autoRefresh: autoRefreshCheck.checked
  };

  await StorageManager.saveSettings(newSettings);
  applyTheme(newSettings.theme);

  // Show status success message
  saveStatus.style.opacity = '1';
  setTimeout(() => {
    saveStatus.style.opacity = '0';
  }, 2500);

  // Notify active Keka tabs to refresh their settings
  notifyActiveTabs();
});

// Notify content scripts in all Keka tabs of settings changes
function notifyActiveTabs() {
  chrome.tabs.query({ url: '*://*.keka.com/*' }, (tabs) => {
    if (tabs && tabs.length > 0) {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED' }, () => {
          // Suppress script error when tab is not loaded or content script inactive
          if (chrome.runtime.lastError) {}
        });
      });
    }
  });
}

// Load and Render History
async function loadHistory() {
  const history = await StorageManager.getHistory();
  
  if (history.length === 0) {
    historyTableBody.innerHTML = `
      <tr>
        <td colspan="3" class="px-6 py-10 text-center text-gray-400 dark:text-gray-500 font-medium">No calculation history found. Run calculations on your Keka page to log your progress.</td>
      </tr>
    `;
    return;
  }

  historyTableBody.innerHTML = '';
  history.forEach(item => {
    // Format date nicely (YYYY-MM-DD to a readable local format)
    let dateStr = item.date;
    try {
      const parsedDate = window.dayjs(item.date);
      if (parsedDate.isValid()) {
        dateStr = parsedDate.format('D MMM YYYY, dddd');
      }
    } catch (e) {}

    const row = document.createElement('tr');
    row.className = 'hover:bg-gray-50/50 dark:hover:bg-gray-800/30 transition-colors';
    row.innerHTML = `
      <td class="px-6 py-4 font-semibold text-gray-900 dark:text-gray-250">${dateStr}</td>
      <td class="px-6 py-4 font-medium text-gray-600 dark:text-gray-400">${item.completedHours}</td>
      <td class="px-6 py-4 text-blue-600 dark:text-blue-400 font-bold">${item.leaveTime}</td>
    `;
    historyTableBody.appendChild(row);
  });
}

// Clear History Handler
clearHistoryBtn.addEventListener('click', async () => {
  const confirmed = confirm('Are you sure you want to clear your attendance history? This cannot be undone.');
  if (confirmed) {
    await StorageManager.clearHistory();
    await loadHistory();
  }
});

// Export CSV Handler
exportCsvBtn.addEventListener('click', async () => {
  const history = await StorageManager.getHistory();
  if (history.length === 0) {
    alert('No history records available to export.');
    return;
  }

  let csvContent = 'data:text/csv;charset=utf-8,';
  csvContent += 'Date,Completed Hours,Earliest Logout Time\n';

  history.forEach(item => {
    csvContent += `"${item.date}","${item.completedHours}","${item.leaveTime}"\n`;
  });

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement('a');
  link.setAttribute('href', encodedUri);
  link.setAttribute('download', `keka_attendance_history_${new Date().toISOString().split('T')[0]}.csv`);
  document.body.appendChild(link);
  
  link.click();
  document.body.removeChild(link);
});
