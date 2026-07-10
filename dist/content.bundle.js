(() => {
  // utils/constants.js
  var DEFAULT_SETTINGS = {
    weeklyHours: 45,
    minimumPercentage: 98.51,
    lunchBreakMinutes: 0,
    // optional additional lunch break adjustment
    notificationsEnabled: true,
    widgetEnabled: true,
    widgetPosition: { x: 20, y: 80 },
    // default offset from top-right
    widgetCollapsed: false,
    theme: "system",
    // 'light' | 'dark' | 'system'
    autoRefresh: true
  };
  var STORAGE_KEYS = {
    SETTINGS: "keka_settings",
    HISTORY: "keka_history",
    WIDGET_STATE: "keka_widget_state"
  };

  // utils/storage.js
  var StorageManager = {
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
      const filtered = history.filter((item) => item.date !== entry.date);
      filtered.unshift(entry);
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

  // utils/dayjs.js
  var dayjs = window.dayjs;
  if (dayjs) {
    if (window.dayjs_plugin_customParseFormat) {
      dayjs.extend(window.dayjs_plugin_customParseFormat);
    }
    if (window.dayjs_plugin_duration) {
      dayjs.extend(window.dayjs_plugin_duration);
    }
  }
  var dayjs_default = dayjs;

  // utils/helpers.js
  var formatMinutesToHours = (totalMinutes) => {
    if (totalMinutes < 0 || isNaN(totalMinutes)) return "0h 0m";
    const hours = Math.floor(totalMinutes / 60);
    const minutes = Math.floor(totalMinutes % 60);
    return `${hours}h ${minutes}m`;
  };
  var parseTime = (timeStr) => {
    if (!timeStr) return null;
    const cleanTime = timeStr.trim().replace(/\s+/g, " ");
    let parsed = dayjs_default(cleanTime, "h:mm:ss A", true);
    if (!parsed.isValid()) {
      parsed = dayjs_default(cleanTime, "h:mm A", true);
    }
    if (!parsed.isValid()) {
      parsed = dayjs_default(cleanTime, "hh:mm A", true);
    }
    if (!parsed.isValid()) {
      parsed = dayjs_default(cleanTime, "HH:mm:ss", true);
    }
    if (!parsed.isValid()) {
      parsed = dayjs_default(cleanTime, "HH:mm", true);
    }
    if (!parsed.isValid()) {
      parsed = dayjs_default(cleanTime, "h:mm:ssA");
    }
    if (!parsed.isValid()) {
      parsed = dayjs_default(cleanTime, "h:mmA");
    }
    return parsed.isValid() ? parsed : null;
  };
  var parseDurationToMinutes = (durationStr) => {
    if (!durationStr) return 0;
    const cleanStr = durationStr.trim().toLowerCase();
    const hourMatch = cleanStr.match(/(\d+)\s*h/);
    const minMatch = cleanStr.match(/(\d+)\s*m/);
    let minutes = 0;
    if (hourMatch) {
      minutes += parseInt(hourMatch[1], 10) * 60;
    }
    if (minMatch) {
      minutes += parseInt(minMatch[1], 10);
    }
    if (!hourMatch && !minMatch && !isNaN(parseFloat(cleanStr))) {
      minutes += Math.round(parseFloat(cleanStr) * 60);
    }
    return minutes;
  };

  // content/parser.js
  var KekaParser = class {
    /**
     * Main entry point to parse the Keka webpage.
     * @param {Document} doc - The document to parse (typically window.document).
     * @returns {Object} Extracted data: { grossHoursList, loginTime, shift, isPageSupported }
     */
    static async parse(doc) {
      const data = {
        grossHoursList: [],
        loginTime: null,
        shift: null,
        isPageSupported: false
      };
      try {
        data.shift = this.findShiftTiming(doc);
        data.loginTime = await this.fetchLoginTimeFromApi();
        if (!data.loginTime) {
          data.loginTime = this.findLoginTime(doc);
        }
        data.grossHoursList = this.findAttendanceLogs(doc);
        if (data.grossHoursList.length > 0 || data.loginTime) {
          data.isPageSupported = true;
        }
      } catch (error) {
        console.error("[Keka Leave Calculator] Parsing error:", error);
      }
      return data;
    }
    /**
     * Fetches today's first punch time directly from Keka's internal API.
     * This is extremely accurate and doesn't require clicking or expanding rows.
     * @returns {Promise<string|null>} Formatted time like "9:49 AM" or null
     */
    static async fetchLoginTimeFromApi() {
      try {
        const accessToken = localStorage.getItem("access_token");
        if (!accessToken) return null;
        const res = await fetch("/k/attendance/api/mytime/attendance/summary", {
          credentials: "include",
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        });
        if (!res.ok) return null;
        const response = await res.json();
        if (!response || !response.data || !Array.isArray(response.data)) return null;
        const localDateStr = (/* @__PURE__ */ new Date()).toLocaleDateString("en-CA");
        const todaysInfo = response.data.find((d) => d.attendanceDate && d.attendanceDate.includes(localDateStr));
        if (!todaysInfo) return null;
        const firstLog = todaysInfo.firstLogOfTheDay;
        if (firstLog) {
          const parts = firstLog.split("T");
          if (parts[1]) {
            const timeParts = parts[1].split(":");
            const h = parseInt(timeParts[0], 10);
            const m = timeParts[1];
            const ampm = h >= 12 ? "PM" : "AM";
            const displayH = h % 12 || 12;
            return `${displayH}:${m} ${ampm}`;
          }
        }
      } catch (e) {
        console.error("[Keka Leave Calculator] Failed to fetch login time from API:", e);
      }
      return null;
    }
    /**
     * Scans the document for shift timings (e.g., "10:00 AM - 07:00 PM").
     * Runs a regex across the body text for maximum resilience.
     * @param {Document} doc 
     * @returns {string|null}
     */
    static findShiftTiming(doc) {
      const bodyText = doc.body ? doc.body.innerText : "";
      const shiftRegex = /(\d{1,2}:\d{2}\s*[AP]M)\s*([^0-9a-zA-Z()]{1,5}|to|and)\s*(\d{1,2}:\d{2}\s*[AP]M)/i;
      const match = bodyText.match(shiftRegex);
      if (match) {
        return `${match[1]} - ${match[3]}`;
      }
      const shiftLabelElement = this.findElementByText(doc, /\bshift\b/i);
      if (shiftLabelElement) {
        const nearText = this.findTimeInProximity(shiftLabelElement, 3);
        if (nearText) return nearText;
      }
      return null;
    }
    /**
     * Finds today's login time using label-proximity search.
     * @param {Document} doc 
     * @returns {string|null}
     */
    static findLoginTime(doc) {
      const labels = [
        /\bfirst\s+punch\b/i,
        /\bfirst\s+in\b/i,
        /\blogin\s+time\b/i,
        /\bin\s+time\b/i,
        /\bclock\s+in\b/i,
        /\bpunches\b/i,
        /\bpunch\s+log\b/i
      ];
      const timeRegex = /\b\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M\b/i;
      const timeRegexGlobal = /\b\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M\b/gi;
      for (const label of labels) {
        const elements = this.findAllElementsByText(doc, label);
        for (const el of elements) {
          const timeStr = this.searchTimeNearElement(el, timeRegex);
          if (timeStr) return timeStr;
        }
      }
      const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6, [class*="title"], [class*="heading"]');
      let timingsContainer = null;
      for (const h of headings) {
        const text = (h.innerText || h.textContent || "").trim();
        if (/^timings$/i.test(text)) {
          timingsContainer = h.closest('.card, [class*="card"], [class*="container"], [class*="box"], [class*="section"]');
          if (!timingsContainer) timingsContainer = h.parentElement;
          break;
        }
      }
      const searchScopes = [];
      if (timingsContainer) {
        searchScopes.push(timingsContainer);
      }
      const firstRow = doc.querySelector("table tbody tr, table tr:not(:first-child)");
      if (firstRow) {
        searchScopes.push(firstRow);
      }
      if (doc.body) {
        searchScopes.push(doc.body);
      }
      const candidateTimes = [];
      const bodyText = doc.body ? doc.body.innerText || doc.body.textContent || "" : "";
      const shiftTimes = /* @__PURE__ */ new Set();
      const rangeRegex = /(\d{1,2}:\d{2}\s*[AP]M)\s*([^0-9a-zA-Z()]{1,5}|to|and)\s*(\d{1,2}:\d{2}\s*[AP]M)/gi;
      let rangeMatch;
      while ((rangeMatch = rangeRegex.exec(bodyText)) !== null) {
        shiftTimes.add(rangeMatch[1].replace(/\s+/g, "").toLowerCase());
        shiftTimes.add(rangeMatch[3].replace(/\s+/g, "").toLowerCase());
      }
      const shift = this.findShiftTiming(doc);
      if (shift) {
        const shiftParts = shift.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/gi);
        if (shiftParts) {
          shiftParts.forEach((part) => shiftTimes.add(part.replace(/\s+/g, "").toLowerCase()));
        }
      }
      const tooltipAttrs = ["tooltip", "title", "data-original-title", "ng-reflect-message", "ng-reflect-tooltip-text", "ng-reflect-tooltip", "aria-label"];
      for (const scope of searchScopes) {
        const timesInScope = [];
        const scopeText = scope.innerText || scope.textContent || "";
        const textMatches = scopeText.match(timeRegexGlobal);
        if (textMatches) timesInScope.push(...textMatches);
        const scopeHTML = scope.innerHTML || "";
        const htmlMatches = scopeHTML.match(timeRegexGlobal);
        if (htmlMatches) timesInScope.push(...htmlMatches);
        const elementsWithTooltips = scope.querySelectorAll("[tooltip], [title], [data-original-title], [ng-reflect-message], [ng-reflect-tooltip-text], [ng-reflect-tooltip], [aria-label]");
        for (const el of elementsWithTooltips) {
          for (const attr of tooltipAttrs) {
            const val = el.getAttribute(attr);
            if (val) {
              const matches = val.match(timeRegexGlobal);
              if (matches) timesInScope.push(...matches);
            }
          }
        }
        for (const timeStr of timesInScope) {
          const normalized = timeStr.replace(/\s+/g, "").toLowerCase();
          if (!shiftTimes.has(normalized)) {
            const parsed = parseTime(timeStr);
            if (parsed) {
              candidateTimes.push({
                timeStr,
                minutes: parsed.hour() * 60 + parsed.minute()
              });
            }
          }
        }
        if (candidateTimes.length > 0) {
          break;
        }
      }
      if (candidateTimes.length > 0) {
        candidateTimes.sort((a, b) => a.minutes - b.minutes);
        return candidateTimes[0].timeStr;
      }
      return null;
    }
    /**
     * Finds weekly attendance logs using multiple strategies.
     * @param {Document} doc 
     * @returns {Array<Object>} List of { date: string, minutes: number, text: string }
     */
    static findAttendanceLogs(doc) {
      let logs = [];
      logs = this.parseTableStrategy(doc);
      if (logs.length > 0) {
        console.log("[Keka Leave Calculator] Strategy 1 (Table) parsed logs:", logs.length);
        return logs;
      }
      logs = this.parseGridStrategy(doc);
      if (logs.length > 0) {
        console.log("[Keka Leave Calculator] Strategy 2 (Grid) parsed logs:", logs.length);
        return logs;
      }
      logs = this.parseTextPatternStrategy(doc);
      console.log("[Keka Leave Calculator] Strategy 3 (Text Pattern) parsed logs:", logs.length);
      return logs;
    }
    /**
     * Strategy 1: Parse standard HTML tables.
     */
    static parseTableStrategy(doc) {
      const tables = doc.querySelectorAll("table");
      const logs = [];
      for (const table of tables) {
        const headers = Array.from(table.querySelectorAll("th, thead td")).map((h) => h.innerText.trim().toLowerCase());
        if (headers.length === 0) continue;
        const dateIdx = headers.findIndex((h) => h.includes("date") || h.includes("day"));
        const grossIdx = headers.findIndex((h) => h.includes("gross") || h.includes("total hours"));
        const effectiveIdx = headers.findIndex((h) => h.includes("effective") || h.includes("work hours"));
        const breakIdx = headers.findIndex((h) => h.includes("break"));
        if (grossIdx === -1) continue;
        const rows = table.querySelectorAll("tbody tr, tr");
        for (const row of rows) {
          if (row.querySelector("th")) continue;
          const cells = Array.from(row.querySelectorAll("td"));
          if (cells.length <= grossIdx) continue;
          const grossText = cells[grossIdx].innerText.trim();
          const dateText = dateIdx !== -1 && cells[dateIdx] ? cells[dateIdx].innerText.trim() : "";
          const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b|\b\d+\s*m\b/i;
          if (durationRegex.test(grossText)) {
            const isOngoing = grossText.includes("+") || grossText.includes("ongoing") || row.innerText.includes("On Time") || row.innerText.includes("Punching");
            let minutes = parseDurationToMinutes(grossText);
            if (effectiveIdx !== -1 && breakIdx !== -1 && cells[effectiveIdx] && cells[breakIdx]) {
              const effMins = parseDurationToMinutes(cells[effectiveIdx].innerText);
              const brkMins = parseDurationToMinutes(cells[breakIdx].innerText);
              if (minutes < effMins) {
                minutes = effMins + brkMins;
              }
            }
            logs.push({
              date: dateText || `Day ${logs.length + 1}`,
              minutes,
              text: grossText,
              isOngoing
            });
          }
        }
        if (logs.length > 0) break;
      }
      return logs;
    }
    /**
     * Strategy 2: Parse Keka Grid or list items.
     */
    static parseGridStrategy(doc) {
      const logs = [];
      const dayRegex = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/i;
      const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b/i;
      const cards = doc.querySelectorAll('[class*="card"], [class*="item"], [class*="row"], .attendance-day');
      for (const card of cards) {
        const cardText = card.innerText;
        if (dayRegex.test(cardText) && durationRegex.test(cardText)) {
          const dayMatch = cardText.match(dayRegex);
          const dayName = dayMatch ? dayMatch[0] : "Day";
          let minutes = 0;
          let matchedText = "";
          const lines = cardText.split("\n");
          let grossLine = lines.find((l) => l.toLowerCase().includes("gross"));
          if (grossLine) {
            const durMatch = grossLine.match(durationRegex);
            if (durMatch) {
              minutes = parseDurationToMinutes(durMatch[0]);
              matchedText = durMatch[0];
            }
          }
          if (minutes === 0) {
            const allDurations = cardText.match(new RegExp(durationRegex.source, "gi"));
            if (allDurations) {
              const parsedMins = allDurations.map((d) => ({ text: d, mins: parseDurationToMinutes(d) }));
              parsedMins.sort((a, b) => b.mins - a.mins);
              if (parsedMins.length > 0) {
                minutes = parsedMins[0].mins;
                matchedText = parsedMins[0].text;
              }
            }
          }
          if (minutes > 0) {
            const isOngoing = cardText.includes("+") || cardText.toLowerCase().includes("ongoing") || cardText.toLowerCase().includes("punching");
            logs.push({
              date: dayName,
              minutes,
              text: matchedText,
              isOngoing
            });
          }
        }
      }
      const seen = /* @__PURE__ */ new Set();
      return logs.filter((item) => {
        const key = item.date.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    /**
     * Strategy 3: Fallback list parsing by text nodes.
     */
    static parseTextPatternStrategy(doc) {
      const logs = [];
      const bodyText = doc.body ? doc.body.innerText : "";
      const lines = bodyText.split("\n");
      const dayRegex = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/i;
      const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b/i;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (dayRegex.test(line)) {
          for (let j = 1; j <= 5 && i + j < lines.length; j++) {
            const nextLine = lines[i + j].trim();
            if (dayRegex.test(nextLine)) break;
            if (durationRegex.test(nextLine)) {
              const isGross = nextLine.toLowerCase().includes("gross") || i + j + 1 < lines.length && lines[i + j + 1].toLowerCase().includes("gross") || i + j - 1 >= 0 && lines[i + j - 1].toLowerCase().includes("gross");
              const durMatch = nextLine.match(durationRegex);
              if (durMatch) {
                const minutes = parseDurationToMinutes(durMatch[0]);
                const isOngoing = nextLine.includes("+") || line.includes("+");
                logs.push({
                  date: line,
                  minutes,
                  text: durMatch[0],
                  isOngoing
                });
                break;
              }
            }
          }
        }
      }
      return logs;
    }
    // --- Helper Methods for DOM Traversal ---
    /**
     * Finds the first element containing a text pattern.
     */
    static findElementByText(doc, regex) {
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while (node = walker.nextNode()) {
        if (regex.test(node.textContent)) {
          return node.parentElement;
        }
      }
      return null;
    }
    /**
     * Finds all elements containing a text pattern.
     */
    static findAllElementsByText(doc, regex) {
      const elements = [];
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while (node = walker.nextNode()) {
        if (regex.test(node.textContent)) {
          elements.push(node.parentElement);
        }
      }
      return elements;
    }
    /**
     * Searches for a time string near a given element.
     * Looks at children, siblings, parent, parent's siblings.
     */
    static searchTimeNearElement(element, timeRegex) {
      if (timeRegex.test(element.textContent)) {
        const match = element.textContent.match(timeRegex);
        if (match) return match[0];
      }
      for (const child of element.children) {
        if (timeRegex.test(child.textContent)) {
          const match = child.textContent.match(timeRegex);
          if (match) return match[0];
        }
      }
      let sibling = element.nextElementSibling;
      let count = 0;
      while (sibling && count < 3) {
        if (timeRegex.test(sibling.textContent)) {
          const match = sibling.textContent.match(timeRegex);
          if (match) return match[0];
        }
        sibling = sibling.nextElementSibling;
        count++;
      }
      sibling = element.previousElementSibling;
      count = 0;
      while (sibling && count < 3) {
        if (timeRegex.test(sibling.textContent)) {
          const match = sibling.textContent.match(timeRegex);
          if (match) return match[0];
        }
        sibling = sibling.previousElementSibling;
        count++;
      }
      const parent = element.parentElement;
      if (parent) {
        if (timeRegex.test(parent.textContent)) {
          const match = parent.textContent.match(timeRegex);
          if (match) return match[0];
        }
        let parentSibling = parent.nextElementSibling;
        count = 0;
        while (parentSibling && count < 2) {
          if (timeRegex.test(parentSibling.textContent)) {
            const match = parentSibling.textContent.match(timeRegex);
            if (match) return match[0];
          }
          parentSibling = parentSibling.nextElementSibling;
          count++;
        }
      }
      return null;
    }
    /**
     * Searches for any time string in the proximity of an element.
     */
    static findTimeInProximity(element, depth = 2) {
      let current = element;
      for (let i = 0; i < depth; i++) {
        if (!current) break;
        const text = current.innerText || current.textContent;
        const match = text.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/i);
        if (match) return match[0];
        current = current.parentElement;
      }
      return null;
    }
  };

  // content/calculator.js
  var KekaCalculator = class {
    /**
     * Calculates the logout time, completed hours, required hours, and remaining hours.
     * @param {Object} parsedData - Data parsed from the DOM: { grossHoursList, loginTime, shift }
     * @param {Object} settings - User settings from storage
     * @param {dayjs.Dayjs} [overrideCurrentTime] - Optional custom time for testing/mocking
     * @returns {Object} Calculation results
     */
    static calculate(parsedData, settings, overrideCurrentTime = null) {
      const { grossHoursList = [], loginTime } = parsedData;
      const { weeklyHours = 45, minimumPercentage = 98.51 } = settings;
      const requiredMinutes = weeklyHours * 60 * (minimumPercentage / 100);
      const now = overrideCurrentTime || dayjs_default();
      const todayName = now.format("dddd").toLowerCase();
      const todayNameShort = now.format("ddd").toLowerCase();
      const todayDateStr = now.format("D MMM").toLowerCase();
      const todayDateStrAlt = now.format("MMM D").toLowerCase();
      const isTodayEntry = (entry) => {
        if (!entry || !entry.date) return false;
        const dateLower = entry.date.toLowerCase();
        return entry.isOngoing || dateLower.includes(todayName) || dateLower.includes(todayNameShort) || dateLower.includes(todayDateStr) || dateLower.includes(todayDateStrAlt) || dateLower.includes("today");
      };
      const previousCompletedMinutes = grossHoursList.filter((entry) => !isTodayEntry(entry)).reduce((sum, entry) => sum + entry.minutes, 0);
      let todayWorkedMinutes = 0;
      let parsedLoginTime = null;
      if (loginTime) {
        parsedLoginTime = parseTime(loginTime);
        if (parsedLoginTime) {
          parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
          const diffMinutes = now.diff(parsedLoginTime, "minute");
          todayWorkedMinutes = Math.max(0, diffMinutes);
        }
      }
      if (todayWorkedMinutes === 0) {
        const todayEntry = grossHoursList.find((entry) => isTodayEntry(entry));
        if (todayEntry) {
          todayWorkedMinutes = todayEntry.minutes;
        }
      }
      const completedMinutes = previousCompletedMinutes + todayWorkedMinutes;
      let remainingMinutes = requiredMinutes - completedMinutes;
      if (remainingMinutes < 0) remainingMinutes = 0;
      let leaveTimeFormatted = "N/A";
      let leaveTimeDayjs = null;
      if (parsedLoginTime) {
        const remainingToday = requiredMinutes - previousCompletedMinutes;
        if (remainingToday > 0) {
          leaveTimeDayjs = parsedLoginTime.add(remainingToday, "minute");
          leaveTimeFormatted = leaveTimeDayjs.format("h:mm A");
        } else {
          leaveTimeDayjs = parsedLoginTime;
          leaveTimeFormatted = parsedLoginTime.format("h:mm A");
        }
      }
      return {
        requiredMinutes: Math.round(requiredMinutes),
        completedMinutes: Math.round(completedMinutes),
        remainingMinutes: Math.round(remainingMinutes),
        previousCompletedMinutes: Math.round(previousCompletedMinutes),
        todayWorkedMinutes: Math.round(todayWorkedMinutes),
        loginTimeFormatted: parsedLoginTime ? parsedLoginTime.format("hh:mm A") : "N/A",
        leaveTimeFormatted,
        isTargetMet: remainingMinutes <= 0,
        leaveTimeDayjs,
        rawLoginTime: loginTime
      };
    }
  };

  // content/widget.js
  var KekaWidget = class {
    constructor() {
      this.container = null;
      this.shadowRoot = null;
      this.widgetEl = null;
      this.isDragging = false;
      this.dragStart = { x: 0, y: 0 };
      this.widgetPos = { x: 20, y: 80 };
      this.collapsed = false;
      this.visible = true;
      this.theme = "system";
    }
    /**
     * Initializes the widget and injects it into the DOM.
     */
    async init() {
      if (document.getElementById("keka-leave-calculator-root")) {
        return;
      }
      const state = await StorageManager.getWidgetState();
      const settings = await StorageManager.getSettings();
      this.widgetPos = { x: state.x, y: state.y };
      this.collapsed = state.collapsed;
      this.visible = settings.widgetEnabled;
      this.theme = settings.theme;
      if (!this.visible) return;
      this.container = document.createElement("div");
      this.container.id = "keka-leave-calculator-root";
      this.container.style.position = "fixed";
      this.container.style.zIndex = "999999";
      this.container.style.top = `${this.widgetPos.y}px`;
      if (this.widgetPos.x >= 0) {
        this.container.style.right = `${this.widgetPos.x}px`;
        this.container.style.left = "auto";
      } else {
        this.container.style.left = `${Math.abs(this.widgetPos.x)}px`;
        this.container.style.right = "auto";
      }
      document.body.appendChild(this.container);
      this.shadowRoot = this.container.attachShadow({ mode: "open" });
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = chrome.runtime.getURL("dist/tailwind.css");
      this.shadowRoot.appendChild(link);
      this.widgetEl = document.createElement("div");
      this.widgetEl.className = "transition-all duration-300";
      this.shadowRoot.appendChild(this.widgetEl);
      this.applyTheme(settings.theme);
      this.render({});
      this.setupEvents();
    }
    /**
     * Updates theme classes inside the Shadow DOM based on settings or system.
     */
    applyTheme(theme) {
      if (!this.widgetEl) return;
      this.theme = theme;
      let isDark = false;
      if (theme === "dark") {
        isDark = true;
      } else if (theme === "system") {
        isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      }
      if (isDark) {
        this.widgetEl.classList.add("dark");
      } else {
        this.widgetEl.classList.remove("dark");
      }
    }
    /**
     * Destroys and removes the widget from the DOM.
     */
    destroy() {
      if (this.container) {
        this.container.remove();
        this.container = null;
        this.shadowRoot = null;
        this.widgetEl = null;
      }
    }
    /**
     * Renders the widget UI with calculation results.
     * @param {Object} results - Calculation outcomes
     */
    render(results = {}) {
      if (!this.widgetEl) return;
      const completed = results.completedMinutes !== void 0 ? formatMinutesToHours(results.completedMinutes) : "--h --m";
      const remaining = results.remainingMinutes !== void 0 ? formatMinutesToHours(results.remainingMinutes) : "--h --m";
      const leaveAt = results.leaveTimeFormatted || "--:-- PM";
      const targetMet = results.isTargetMet || false;
      const collapsedClass = this.collapsed ? "w-14 h-14 rounded-full" : "w-72 rounded-2xl";
      this.widgetEl.innerHTML = `
      <div class="keka-widget-body bg-white/95 dark:bg-gray-900/95 backdrop-blur-md shadow-2xl border border-gray-200 dark:border-gray-800 text-gray-900 dark:text-gray-100 ${collapsedClass} overflow-hidden font-sans transition-all duration-300 flex flex-col select-none">
        
        <!-- HEADER -->
        <div id="drag-handle" class="flex justify-between items-center px-4 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-700 dark:to-indigo-800 text-white cursor-move">
          <div class="flex items-center gap-2 font-semibold">
            <!-- Icon -->
            <svg class="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
            </svg>
            ${this.collapsed ? "" : '<span class="text-sm font-medium tracking-wide">Keka Logout</span>'}
          </div>
          
          <div class="flex items-center gap-1.5">
            <!-- Collapse Button -->
            <button id="toggle-collapse-btn" class="p-1 rounded hover:bg-white/10 transition-colors focus:outline-none" title="${this.collapsed ? "Expand" : "Collapse"}">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                ${this.collapsed ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"></path>' : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 12H6"></path>'}
              </svg>
            </button>
            
            ${this.collapsed ? "" : `
              <!-- Hide Button -->
              <button id="close-widget-btn" class="p-1 rounded hover:bg-white/10 transition-colors focus:outline-none" title="Hide Widget">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
                </svg>
              </button>
            `}
          </div>
        </div>

        <!-- COLLAPSED STATE SHORTCUT -->
        ${this.collapsed ? `
          <div id="collapsed-trigger" class="flex-1 flex items-center justify-center cursor-pointer bg-blue-50 dark:bg-blue-950/20 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors py-2.5" title="Expand Widget">
            <span class="text-xs font-bold text-blue-600 dark:text-blue-400">${leaveAt === "--:-- PM" ? "Keka" : leaveAt.split(" ")[0]}</span>
          </div>
        ` : `
          <!-- EXPANDED BODY -->
          <div class="p-4 flex flex-col gap-4">
            
            <div class="grid grid-cols-2 gap-3">
              <!-- Completed Card -->
              <div class="bg-gray-50 dark:bg-gray-800/50 p-3 rounded-xl border border-gray-100 dark:border-gray-850">
                <p class="text-[10px] text-gray-500 dark:text-gray-400 font-medium uppercase tracking-wider">Completed</p>
                <p class="text-base font-bold text-gray-800 dark:text-gray-200 mt-0.5">${completed}</p>
              </div>
              
              <!-- Remaining Card -->
              <div class="bg-gray-50 dark:bg-gray-800/50 p-3 rounded-xl border border-gray-100 dark:border-gray-850">
                <p class="text-[10px] text-gray-500 dark:text-gray-400 font-medium uppercase tracking-wider">Remaining</p>
                <p class="text-base font-bold ${targetMet ? "text-green-500" : "text-amber-500"} mt-0.5">${remaining}</p>
              </div>
            </div>

            <!-- Leave At Banner -->
            <div class="p-3.5 rounded-xl flex flex-col items-center justify-center text-center ${targetMet ? "bg-green-50 dark:bg-green-950/20 border border-green-100 dark:border-green-900/30" : "bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30"}">
              <p class="text-xs text-gray-500 dark:text-gray-400 font-medium tracking-wide uppercase">Earliest Logout Time</p>
              <p class="text-2xl font-extrabold ${targetMet ? "text-green-600 dark:text-green-400" : "text-blue-600 dark:text-blue-400"} tracking-tight mt-1">${leaveAt}</p>
              ${targetMet ? '<p class="text-[10px] text-green-600 dark:text-green-500 font-semibold mt-1">Weekly Target Completed!</p>' : ""}
            </div>

          </div>
        `}
      </div>
    `;
      this.bindDOMEvents();
    }
    /**
     * Sets up drag and drop event listeners on document level.
     */
    setupEvents() {
      this.shadowRoot.addEventListener("mousedown", (e) => {
        const handle = e.composedPath().find((el) => el.id === "drag-handle");
        if (!handle) return;
        this.isDragging = true;
        const rect = this.container.getBoundingClientRect();
        this.dragStart = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top
        };
        document.addEventListener("mousemove", this.drag);
        document.addEventListener("mouseup", this.stopDrag);
        e.preventDefault();
      });
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        this.applyTheme(this.theme);
      });
    }
    /**
     * Drags the widget. Arrow function to preserve 'this' context.
     */
    drag = (e) => {
      if (!this.isDragging) return;
      let newX = e.clientX - this.dragStart.x;
      let newY = e.clientY - this.dragStart.y;
      const padding = 10;
      const rect = this.container.getBoundingClientRect();
      newX = Math.max(padding, Math.min(window.innerWidth - rect.width - padding, newX));
      newY = Math.max(padding, Math.min(window.innerHeight - rect.height - padding, newY));
      this.container.style.top = `${newY}px`;
      this.container.style.left = `${newX}px`;
      this.container.style.right = "auto";
    };
    /**
     * Stops dragging and saves position.
     */
    stopDrag = () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      document.removeEventListener("mousemove", this.drag);
      document.removeEventListener("mouseup", this.stopDrag);
      const rect = this.container.getBoundingClientRect();
      const rightOffset = window.innerWidth - rect.right;
      this.widgetPos = {
        x: rightOffset,
        y: rect.top
      };
      StorageManager.saveWidgetState({
        x: this.widgetPos.x,
        y: this.widgetPos.y
      });
    };
    /**
     * Binds click handlers to buttons inside the Shadow DOM.
     */
    bindDOMEvents() {
      const toggleCollapseBtn = this.shadowRoot.getElementById("toggle-collapse-btn");
      if (toggleCollapseBtn) {
        toggleCollapseBtn.addEventListener("click", () => {
          this.collapsed = !this.collapsed;
          StorageManager.saveWidgetState({ collapsed: this.collapsed });
          this.render();
        });
      }
      const collapsedTrigger = this.shadowRoot.getElementById("collapsed-trigger");
      if (collapsedTrigger) {
        collapsedTrigger.addEventListener("click", () => {
          this.collapsed = false;
          StorageManager.saveWidgetState({ collapsed: false });
          this.render();
        });
      }
      const closeBtn = this.shadowRoot.getElementById("close-widget-btn");
      if (closeBtn) {
        closeBtn.addEventListener("click", () => {
          this.destroy();
          StorageManager.saveSettings({ widgetEnabled: false });
        });
      }
    }
  };

  // content/observer.js
  var KekaObserver = class {
    /**
     * @param {Function} onChangeCallback - Function to execute when mutations occur.
     */
    constructor(onChangeCallback) {
      this.onChangeCallback = onChangeCallback;
      this.observer = null;
      this.debounceTimeout = null;
      this.isPaused = false;
    }
    /**
     * Starts observing the DOM.
     */
    start() {
      if (this.observer) return;
      this.observer = new MutationObserver((mutations) => {
        if (this.isPaused) return;
        let meaningfulChange = false;
        for (const mutation of mutations) {
          const isFromWidget = mutation.target && (mutation.target.id === "keka-leave-calculator-root" || mutation.target.closest("#keka-leave-calculator-root"));
          if (!isFromWidget) {
            meaningfulChange = true;
            break;
          }
        }
        if (meaningfulChange) {
          this.triggerCallback();
        }
      });
      this.observer.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
    /**
     * Triggers the callback with a 500ms debounce.
     */
    triggerCallback() {
      if (this.debounceTimeout) {
        clearTimeout(this.debounceTimeout);
      }
      this.debounceTimeout = setTimeout(() => {
        this.onChangeCallback();
      }, 500);
    }
    /**
     * Temporarily pauses observation (useful when injecting elements).
     */
    pause() {
      this.isPaused = true;
    }
    /**
     * Resumes observation.
     */
    resume() {
      this.isPaused = false;
    }
    /**
     * Stops observing the DOM.
     */
    stop() {
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      if (this.debounceTimeout) {
        clearTimeout(this.debounceTimeout);
        this.debounceTimeout = null;
      }
    }
  };

  // content/main.js
  var KekaContentScript = class {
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
      console.log("[Keka Leave Calculator] Initializing content script...");
      this.settings = await StorageManager.getSettings();
      this.widget = new KekaWidget();
      if (this.settings.widgetEnabled) {
        await this.widget.init();
      }
      await this.runCalculation();
      this.observer = new KekaObserver(() => this.onDOMMutation());
      if (this.settings.autoRefresh) {
        this.observer.start();
      }
      this.startRealTimeUpdates();
      this.bindMessages();
    }
    /**
     * Performs the parsing, calculation, storage updates, history logging, and badge/notification triggers.
     */
    async runCalculation() {
      try {
        const parsedData = await KekaParser.parse(document);
        if (!parsedData.isPageSupported) {
          this.widget.destroy();
          return;
        }
        const results = KekaCalculator.calculate(parsedData, this.settings);
        this.lastCalculation = results;
        if (this.settings.widgetEnabled) {
          if (!this.widget.container) {
            await this.widget.init();
          }
          this.widget.render(results);
        } else {
          this.widget.destroy();
        }
        await chrome.storage.local.set({ keka_latest_calculation: {
          ...results,
          // Strip dayjs object before saving
          leaveTimeDayjs: void 0,
          timestamp: Date.now(),
          shift: parsedData.shift
        } });
        if (results.loginTimeFormatted !== "N/A" && results.completedMinutes > 0) {
          const todayStr = dayjs_default().format("YYYY-MM-DD");
          await StorageManager.addHistoryEntry({
            date: todayStr,
            completedHours: formatMinutesToHours(results.completedMinutes),
            leaveTime: results.leaveTimeFormatted,
            timestamp: Date.now()
          });
        }
        chrome.runtime.sendMessage({
          type: "UPDATE_STATUS",
          data: {
            remainingMinutes: results.remainingMinutes,
            isTargetMet: results.isTargetMet,
            leaveTimeFormatted: results.leaveTimeFormatted
          }
        });
      } catch (error) {
        console.error("[Keka Leave Calculator] Error during calculation run:", error);
      }
    }
    /**
     * Handles DOM mutation events (debounced by the Observer).
     */
    async onDOMMutation() {
      console.log("[Keka Leave Calculator] DOM change detected. Recalculating...");
      this.observer.pause();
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
        if (this.lastCalculation && this.lastCalculation.rawLoginTime) {
          await this.runCalculation();
        }
      }, 1e4);
    }
    /**
     * Binds communication listeners for messages from the popup or settings page.
     */
    bindMessages() {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        (async () => {
          if (message.type === "SETTINGS_UPDATED") {
            console.log("[Keka Leave Calculator] Settings updated. Re-initializing...");
            const oldSettings = this.settings;
            this.settings = await StorageManager.getSettings();
            if (this.widget) {
              this.widget.applyTheme(this.settings.theme);
            }
            if (this.settings.autoRefresh) {
              this.observer.start();
            } else {
              this.observer.stop();
            }
            if (this.settings.widgetEnabled) {
              if (!this.widget.container) {
                await this.widget.init();
              }
            } else {
              this.widget.destroy();
            }
            await this.runCalculation();
            sendResponse({ success: true });
          } else if (message.type === "FORCE_REFRESH") {
            console.log("[Keka Leave Calculator] Forced refresh requested...");
            await this.runCalculation();
            sendResponse({ success: true, data: this.lastCalculation });
          } else if (message.type === "GET_CALCULATION") {
            sendResponse({ data: this.lastCalculation });
          }
        })();
        return true;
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
  };
  var script = new KekaContentScript();
  script.init();
})();
