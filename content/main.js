import { StorageManager } from '../utils/storage.js';
import { KekaParser } from './parser.js';
import { KekaCalculator } from './calculator.js';
import { KekaWidget } from './widget.js';
import { KekaObserver } from './observer.js';
import dayjs from '../utils/dayjs.js';
import { formatMinutesToHours } from '../utils/helpers.js';

class KekaContentScript {
  constructor() {
    this.settings = null;
    this.widget = null;
    this.observer = null;
    this.lastCalculation = null;
    this.updateIntervalId = null;
  }

  /**
   * Initializes the content script.
   */
  async init() {
    console.log('[Keka Leave Calculator] Initializing content script...');

    // 1. Load initial settings
    this.settings = await StorageManager.getSettings();

    // 2. Initialize Widget
    this.widget = new KekaWidget();
    if (this.settings.widgetEnabled) {
      await this.widget.init();
    }

    // 3. Perform initial scan and calculation
    await this.runCalculation();

    // 4. Initialize and start DOM Observer
    this.observer = new KekaObserver(() => this.onDOMMutation());
    if (this.settings.autoRefresh) {
      this.observer.start();
    }

    // 5. Start real-time second-by-second updates for the countdown
    this.startRealTimeUpdates();

    // 6. Bind Chrome runtime message listeners
    this.bindMessages();
  }

  /**
   * Performs the parsing, calculation, storage updates, history logging, and badge/notification triggers.
   */
  async runCalculation() {
    try {
      // Parse data from DOM
      const parsedData = await KekaParser.parse(document);
      
      if (!parsedData.isPageSupported) {
        // If this page does not contain Keka attendance info, remove widget if it exists
        this.widget.destroy();
        return;
      }

      // Calculate results
      const results = KekaCalculator.calculate(parsedData, this.settings);
      this.lastCalculation = results;

      // 1. Update Widget if visible
      if (this.settings.widgetEnabled) {
        if (!this.widget.container) {
          await this.widget.init();
        }
        this.widget.render(results);
      } else {
        this.widget.destroy();
      }

      // 2. Save latest results to local storage (for fast popup loading)
      await chrome.storage.local.set({ keka_latest_calculation: {
        ...results,
        // Strip dayjs object before saving
        leaveTimeDayjs: undefined,
        timestamp: Date.now(),
        shift: parsedData.shift
      }});

      // 3. Update History if loginTime and completed hours are valid
      if (results.loginTimeFormatted !== 'N/A' && results.completedMinutes > 0) {
        const todayStr = dayjs().format('YYYY-MM-DD');
        await StorageManager.addHistoryEntry({
          date: todayStr,
          completedHours: formatMinutesToHours(results.completedMinutes),
          leaveTime: results.leaveTimeFormatted,
          timestamp: Date.now()
        });
      }

      // 4. Notify Background service worker (for Badge and Push notifications)
      chrome.runtime.sendMessage({
        type: 'UPDATE_STATUS',
        data: {
          remainingMinutes: results.remainingMinutes,
          isTargetMet: results.isTargetMet,
          leaveTimeFormatted: results.leaveTimeFormatted
        }
      });

    } catch (error) {
      console.error('[Keka Leave Calculator] Error during calculation run:', error);
    }
  }

  /**
   * Handles DOM mutation events (debounced by the Observer).
   */
  async onDOMMutation() {
    console.log('[Keka Leave Calculator] DOM change detected. Recalculating...');
    this.observer.pause(); // Pause to avoid observing changes we make
    await this.runCalculation();
    this.observer.resume();
  }

  /**
   * Runs an update cycle every 10 seconds to update "today's worked hours so far"
   * and countdown times in real-time.
   */
  startRealTimeUpdates() {
    if (this.updateIntervalId) {
      clearInterval(this.updateIntervalId);
    }

    this.updateIntervalId = setInterval(async () => {
      // Only recalculate if we have today's login time
      if (this.lastCalculation && this.lastCalculation.rawLoginTime) {
        await this.runCalculation();
      }
    }, 10000); // Every 10 seconds
  }

  /**
   * Binds communication listeners for messages from the popup or settings page.
   */
  bindMessages() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      (async () => {
        if (message.type === 'SETTINGS_UPDATED') {
          console.log('[Keka Leave Calculator] Settings updated. Re-initializing...');
          const oldSettings = this.settings;
          this.settings = await StorageManager.getSettings();

          // Apply theme change
          if (this.widget) {
            this.widget.applyTheme(this.settings.theme);
          }

          // Restart or stop observer
          if (this.settings.autoRefresh) {
            this.observer.start();
          } else {
            this.observer.stop();
          }

          // Enable or disable widget
          if (this.settings.widgetEnabled) {
            if (!this.widget.container) {
              await this.widget.init();
            }
          } else {
            this.widget.destroy();
          }

          await this.runCalculation();
          sendResponse({ success: true });
        } 
        
        else if (message.type === 'FORCE_REFRESH') {
          console.log('[Keka Leave Calculator] Forced refresh requested...');
          await this.runCalculation();
          sendResponse({ success: true, data: this.lastCalculation });
        } 
        
        else if (message.type === 'GET_CALCULATION') {
          sendResponse({ data: this.lastCalculation });
        }
      })();
      return true; // Keep channel open for async response
    });
  }

  /**
   * Cleans up running processes when script is unloaded/destroyed.
   */
  destroy() {
    if (this.updateIntervalId) {
      clearInterval(this.updateIntervalId);
    }
    if (this.observer) {
      this.observer.stop();
    }
    if (this.widget) {
      this.widget.destroy();
    }
  }
}

// Instantiate and start
const script = new KekaContentScript();
script.init();
