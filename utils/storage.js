import { DEFAULT_SETTINGS, STORAGE_KEYS } from './constants.js';

/**
 * Handles chrome.storage.sync operations with fallbacks.
 */
export const StorageManager = {
  /**
   * Retrieves all user settings, merging with defaults.
   * @returns {Promise<Object>}
   */
  async getSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get([STORAGE_KEYS.SETTINGS], (result) => {
        const stored = result[STORAGE_KEYS.SETTINGS] || {};
        resolve({ ...DEFAULT_SETTINGS, ...stored });
      });
    });
  },

  /**
   * Saves settings.
   * @param {Object} settings 
   * @returns {Promise<void>}
   */
  async saveSettings(settings) {
    const currentSettings = await this.getSettings();
    const updated = { ...currentSettings, ...settings };
    return new Promise((resolve) => {
      chrome.storage.sync.set({ [STORAGE_KEYS.SETTINGS]: updated }, () => {
        resolve();
      });
    });
  },

  /**
   * Retrieves the floating widget state.
   * @returns {Promise<Object>}
   */
  async getWidgetState() {
    return new Promise((resolve) => {
      chrome.storage.sync.get([STORAGE_KEYS.WIDGET_STATE], (result) => {
        const defaultState = {
          x: DEFAULT_SETTINGS.widgetPosition.x,
          y: DEFAULT_SETTINGS.widgetPosition.y,
          collapsed: DEFAULT_SETTINGS.widgetCollapsed,
          visible: DEFAULT_SETTINGS.widgetEnabled
        };
        resolve(result[STORAGE_KEYS.WIDGET_STATE] || defaultState);
      });
    });
  },

  /**
   * Saves floating widget state.
   * @param {Object} state 
   * @returns {Promise<void>}
   */
  async saveWidgetState(state) {
    const currentState = await this.getWidgetState();
    const updated = { ...currentState, ...state };
    return new Promise((resolve) => {
      chrome.storage.sync.set({ [STORAGE_KEYS.WIDGET_STATE]: updated }, () => {
        resolve();
      });
    });
  },

  /**
   * Retrieves history (up to 30 entries).
   * @returns {Promise<Array>}
   */
  async getHistory() {
    return new Promise((resolve) => {
      chrome.storage.sync.get([STORAGE_KEYS.HISTORY], (result) => {
        resolve(result[STORAGE_KEYS.HISTORY] || []);
      });
    });
  },

  /**
   * Adds an entry to history. Keeps only the last 30 entries.
   * @param {Object} entry { date: string, completedHours: string, leaveTime: string }
   * @returns {Promise<void>}
   */
  async addHistoryEntry(entry) {
    const history = await this.getHistory();
    // Remove existing entry for the same date to avoid duplicates
    const filtered = history.filter(item => item.date !== entry.date);
    
    // Prepend new entry
    filtered.unshift(entry);
    
    // Cap at 30 days
    if (filtered.length > 30) {
      filtered.pop();
    }
    
    return new Promise((resolve) => {
      chrome.storage.sync.set({ [STORAGE_KEYS.HISTORY]: filtered }, () => {
        resolve();
      });
    });
  },

  /**
   * Clears the calculation history.
   * @returns {Promise<void>}
   */
  async clearHistory() {
    return new Promise((resolve) => {
      chrome.storage.sync.set({ [STORAGE_KEYS.HISTORY]: [] }, () => {
        resolve();
      });
    });
  }
};
