(() => {
  // utils/constants.js
  var DEFAULT_SETTINGS = {
    weeklyHours: 45,
    minimumPercentage: 98.51,
    lunchBreakMinutes: 0,
    // optional additional lunch break adjustment
    calculationMode: "gross",
    // 'gross' | 'effective'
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
        data.sessions = this.parseTodayPunches(doc);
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
        let headerElements = Array.from(table.querySelectorAll("th, thead td")).filter((el) => el.closest("table") === table);
        let isFirstRowHeader = false;
        if (headerElements.length === 0) {
          const firstRow = Array.from(table.querySelectorAll("tr")).find((row) => row.closest("table") === table);
          if (firstRow) {
            headerElements = Array.from(firstRow.querySelectorAll("td")).filter((el) => el.closest("table") === table);
            isFirstRowHeader = true;
          }
        }
        const headers = headerElements.map((h) => h.innerText.trim().toLowerCase());
        if (headers.length === 0) continue;
        const dateIdx = headers.findIndex((h) => h.includes("date") || h.includes("day"));
        const grossIdx = headers.findIndex((h) => h.includes("gross") || h.includes("total hours") || h.includes("total duration") || h.includes("actual"));
        const effectiveIdx = headers.findIndex((h) => h.includes("effective") || h.includes("work hours") || h.includes("work time") || h.includes("net"));
        const breakIdx = headers.findIndex((h) => h.includes("break"));
        if (grossIdx === -1) continue;
        const rows = Array.from(table.querySelectorAll("tr")).filter((row) => row.closest("table") === table);
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          if (r === 0 && isFirstRowHeader) continue;
          if (Array.from(row.children).some((child) => child.tagName.toLowerCase() === "th")) continue;
          const cells = Array.from(row.children).filter((child) => child.tagName.toLowerCase() === "td");
          if (cells.length === 0) continue;
          const dateText = dateIdx !== -1 && cells[dateIdx] ? cells[dateIdx].innerText.trim() : cells[0] ? cells[0].innerText.trim() : "";
          const rowText = row.innerText.toLowerCase();
          const isLeave = rowText.includes("leave");
          const isWFH = rowText.includes("work from home") || rowText.includes("wfh");
          const isHoliday = rowText.includes("holiday");
          const isWeeklyOff = rowText.includes("weekly-off") || rowText.includes("w-off");
          let grossText = "";
          if (grossIdx !== -1 && cells.length > grossIdx) {
            grossText = cells[grossIdx].innerText.trim();
          }
          const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b|\b\d+\s*m\b/i;
          const hasDuration = grossText && durationRegex.test(grossText);
          if (!hasDuration && (isLeave || isWFH || isHoliday || isWeeklyOff)) {
            logs.push({
              date: dateText || `Day ${logs.length + 1}`,
              minutes: 0,
              // credited in calculator
              effectiveMinutes: 0,
              grossMinutes: 0,
              isLeave,
              isWFH,
              isHoliday,
              isWeeklyOff,
              text: cells.map((c) => c.innerText.trim()).join(" | "),
              isOngoing: false
            });
            continue;
          }
          if (cells.length <= grossIdx) continue;
          if (hasDuration) {
            const isOngoing = grossText.includes("+") || effectiveIdx !== -1 && cells[effectiveIdx] && cells[effectiveIdx].innerText.includes("+");
            let grossMinutes = parseDurationToMinutes(grossText);
            let effectiveMinutes = grossMinutes;
            if (effectiveIdx !== -1 && cells[effectiveIdx]) {
              effectiveMinutes = parseDurationToMinutes(cells[effectiveIdx].innerText);
            }
            if (effectiveIdx !== -1 && breakIdx !== -1 && cells[effectiveIdx] && cells[breakIdx]) {
              const effMins = parseDurationToMinutes(cells[effectiveIdx].innerText);
              const brkMins = parseDurationToMinutes(cells[breakIdx].innerText);
              if (grossMinutes < effMins) {
                grossMinutes = effMins + brkMins;
              }
            }
            logs.push({
              date: dateText || `Day ${logs.length + 1}`,
              minutes: grossMinutes,
              effectiveMinutes,
              grossMinutes,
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
      let cards = doc.querySelectorAll(".attendance-logs-row");
      let isSpecificQuery = true;
      if (cards.length === 0) {
        cards = doc.querySelectorAll('[class*="card"], [class*="item"], [class*="row"], .attendance-day');
        isSpecificQuery = false;
      }
      const monthRegex = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i;
      for (const card of cards) {
        const cardText = card.innerText;
        if (!isSpecificQuery) {
          const dateMatches = cardText.match(/\b\d{1,2}\s+[a-z]{3}\b/gi) || [];
          if (dateMatches.length > 1) {
            continue;
          }
        }
        const dateRegex = /\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
        const altDateRegex = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b/i;
        const hasDate = dateRegex.test(cardText) || altDateRegex.test(cardText);
        const isSpecialDay = cardText.toLowerCase().includes("leave") || cardText.toLowerCase().includes("holiday") || cardText.toLowerCase().includes("weekly-off") || cardText.toLowerCase().includes("w-off") || cardText.toLowerCase().includes("wfh") || cardText.toLowerCase().includes("work from home") || cardText.toLowerCase().includes("on duty") || cardText.toLowerCase().includes("od");
        if (dayRegex.test(cardText) && hasDate) {
          const fullDateRegex = /\b(?:mon|tue|wed|thu|fri|sat|sun)?\s*,?\s*\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
          const altDateRegex2 = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b/i;
          let dateText = "";
          const fullDateMatch = cardText.match(fullDateRegex);
          if (fullDateMatch) {
            dateText = fullDateMatch[0];
          } else {
            const altDateMatch = cardText.match(altDateRegex2);
            if (altDateMatch) {
              dateText = altDateMatch[0];
            } else {
              const dayMatch = cardText.match(dayRegex);
              dateText = dayMatch ? dayMatch[0] : "Day";
            }
          }
          let effectiveMinutes = 0;
          let grossMinutes = 0;
          let matchedText = "";
          const allDurations = cardText.match(new RegExp(durationRegex.source, "gi"));
          if (allDurations && allDurations.length > 0) {
            matchedText = allDurations[0];
            if (allDurations.length >= 3) {
              effectiveMinutes = parseDurationToMinutes(allDurations[0]);
              grossMinutes = parseDurationToMinutes(allDurations[2]);
              matchedText = allDurations[2];
            } else if (allDurations.length === 2) {
              effectiveMinutes = parseDurationToMinutes(allDurations[0]);
              grossMinutes = parseDurationToMinutes(allDurations[1]);
              matchedText = allDurations[1];
            } else {
              effectiveMinutes = parseDurationToMinutes(allDurations[0]);
              grossMinutes = effectiveMinutes;
            }
          }
          const isOngoing = cardText.includes("+") || cardText.toLowerCase().includes("ongoing") || cardText.toLowerCase().includes("punching");
          if (grossMinutes > 0 || isSpecialDay) {
            logs.push({
              date: dateText,
              minutes: grossMinutes,
              effectiveMinutes,
              grossMinutes,
              isLeave: cardText.toLowerCase().includes("leave"),
              isWFH: cardText.toLowerCase().includes("work from home") || cardText.toLowerCase().includes("wfh"),
              isHoliday: cardText.toLowerCase().includes("holiday"),
              isWeeklyOff: cardText.toLowerCase().includes("weekly-off") || cardText.toLowerCase().includes("w-off"),
              text: matchedText,
              isOngoing
            });
          }
        }
      }
      const logMap = {};
      for (const item of logs) {
        const key = item.date.toLowerCase();
        if (!logMap[key] || item.minutes > logMap[key].minutes) {
          logMap[key] = item;
        }
      }
      return Object.values(logMap);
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
                  effectiveMinutes: minutes,
                  grossMinutes: minutes,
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
    /**
     * Parses detailed punch lists (IN/OUT sessions) from open popovers/drawers in the DOM.
     */
    static parseTodayPunches(doc) {
      const punches = [];
      const timeWithSecondsRegex = /\b\d{1,2}:\d{2}:\d{2}\s*[AP]M\b/gi;
      if (!doc.body) return punches;
      const mainTables = Array.from(doc.querySelectorAll("table")).filter((table) => {
        let headerElements = Array.from(table.querySelectorAll("th, thead td")).filter((el) => el.closest("table") === table);
        if (headerElements.length === 0) {
          const firstRow = Array.from(table.querySelectorAll("tr")).find((row) => row.closest("table") === table);
          if (firstRow) {
            headerElements = Array.from(firstRow.querySelectorAll("td")).filter((el) => el.closest("table") === table);
          }
        }
        const headers = headerElements.map((h) => h.innerText.trim().toLowerCase());
        return headers.some((h) => h.includes("gross") || h.includes("effective") || h.includes("total hours"));
      });
      const textNodes = [];
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while (node = walker.nextNode()) {
        const parent = node.parentElement;
        if (parent) {
          const tagName = parent.tagName.toLowerCase();
          if (tagName === "script" || tagName === "style" || tagName === "noscript") {
            continue;
          }
          if (mainTables.some((table) => table.contains(parent))) {
            continue;
          }
        }
        const txt = node.textContent.trim();
        if (timeWithSecondsRegex.test(txt) || /^\s*MISSING\s*$/i.test(txt)) {
          timeWithSecondsRegex.lastIndex = 0;
          textNodes.push(txt);
        }
      }
      const punchItems = [];
      textNodes.forEach((txt) => {
        timeWithSecondsRegex.lastIndex = 0;
        const matches = txt.match(timeWithSecondsRegex);
        if (matches) {
          matches.forEach((m) => {
            punchItems.push({ time: m, isMissing: false });
          });
        } else if (/^\s*MISSING\s*$/i.test(txt)) {
          punchItems.push({ time: null, isMissing: true });
        }
      });
      if (punchItems.length === 0) {
        return punches;
      }
      const parsedItems = punchItems.map((item) => {
        if (item.isMissing || !item.time) return { time: null, isMissing: true, mins: Infinity };
        const parsed = parseTime(item.time);
        return {
          time: item.time,
          isMissing: false,
          mins: parsed ? parsed.hour() * 60 + parsed.minute() : 0
        };
      });
      parsedItems.sort((a, b) => a.mins - b.mins);
      for (let i = 0; i < parsedItems.length; i += 2) {
        const checkIn = parsedItems[i];
        const checkOut = parsedItems[i + 1];
        if (checkIn && !checkIn.isMissing) {
          punches.push({
            checkIn: checkIn.time,
            checkOut: checkOut ? checkOut.time : null,
            isOngoing: !checkOut || checkOut.isMissing
          });
        }
      }
      console.log("[Keka Leave Calculator] Parsed detailed punches:", punches);
      return punches;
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
      const { weeklyHours = 45, minimumPercentage = 98.51, calculationMode = "gross", lunchBreakMinutes = 0 } = settings;
      const requiredMinutes = weeklyHours * 60 * (minimumPercentage / 100);
      const now = overrideCurrentTime || dayjs_default();
      const todayName = now.format("dddd").toLowerCase();
      const todayNameShort = now.format("ddd").toLowerCase();
      const todayDateStr = now.format("D MMM").toLowerCase();
      const todayDateStrAlt = now.format("MMM D").toLowerCase();
      const isTodayEntry = (entry) => {
        if (!entry || !entry.date) return false;
        const dateLower = entry.date.toLowerCase();
        if (entry.isOngoing || dateLower.includes("today")) return true;
        const hasDigits = /\d/.test(dateLower);
        if (hasDigits) {
          return dateLower.includes(todayDateStr) || dateLower.includes(todayDateStrAlt);
        } else {
          return dateLower.includes(todayName) || dateLower.includes(todayNameShort);
        }
      };
      const isEffective = calculationMode === "effective";
      const currentDay = now.day();
      const daysSinceMonday = currentDay === 0 ? 6 : currentDay - 1;
      const startOfWeek = now.subtract(daysSinceMonday, "day").startOf("day");
      const endOfWeek = startOfWeek.add(6, "day").endOf("day");
      const parseEntryDate = (dateText) => {
        if (!dateText) return null;
        const cleanText = dateText.replace(/[^a-zA-Z0-9\s,]/g, " ").replace(/\s+/g, " ").trim();
        let parsed = dayjs_default(cleanText);
        if (parsed.isValid()) {
          return parsed.year(now.year());
        }
        const hasDigits = /\d/.test(cleanText);
        if (!hasDigits) {
          const weekdayIndex = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(cleanText.toLowerCase().substring(0, 3));
          if (weekdayIndex !== -1) {
            const offset = weekdayIndex === 0 ? 6 : weekdayIndex - 1;
            return startOfWeek.add(offset, "day").startOf("day");
          }
        }
        if (cleanText.toLowerCase() === "yesterday") {
          return now.subtract(1, "day").startOf("day");
        }
        const numMatch = cleanText.match(/\b\d{1,2}\b/);
        if (numMatch) {
          const dayNum = parseInt(numMatch[0], 10);
          const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
          const lowerText = cleanText.toLowerCase();
          const monthIndex = monthNames.findIndex((m) => lowerText.includes(m));
          let result = now.date(dayNum);
          if (monthIndex !== -1) {
            result = result.month(monthIndex);
          }
          if (result.isValid()) return result.year(now.year());
        }
        return null;
      };
      const isEntryInCurrentWeek = (entry) => {
        if (!entry || !entry.date) return false;
        const entryDate = parseEntryDate(entry.date);
        if (!entryDate) return false;
        return (entryDate.isAfter(startOfWeek) || entryDate.isSame(startOfWeek, "day")) && (entryDate.isBefore(endOfWeek) || entryDate.isSame(endOfWeek, "day"));
      };
      const dailyRequiredMinutes = weeklyHours * 60 / 5;
      console.log("[Keka Calculator] Weekly Target Required Hours:", weeklyHours, "dailyRequiredMinutes:", dailyRequiredMinutes);
      console.log("[Keka Calculator] Week start (Monday):", startOfWeek.format("YYYY-MM-DD HH:mm:ss"), "Week end (Sunday):", endOfWeek.format("YYYY-MM-DD HH:mm:ss"));
      const previousCompletedMinutes = grossHoursList.filter((entry) => {
        const isToday = isTodayEntry(entry);
        const inWeek = isEntryInCurrentWeek(entry);
        const parsedDate = parseEntryDate(entry.date);
        console.log(`[Keka Calculator] Entry Date: "${entry.date}" -> Parsed Date: ${parsedDate ? parsedDate.format("YYYY-MM-DD") : "null"} | isToday: ${isToday} | inWeek: ${inWeek}`);
        return !isToday && inWeek;
      }).reduce((sum, entry) => {
        let dailyMinutes = 0;
        if (entry.isWFH || entry.isHoliday) {
          dailyMinutes = dailyRequiredMinutes;
        } else if (entry.isLeave || entry.isWeeklyOff) {
          dailyMinutes = 0;
        } else {
          dailyMinutes = isEffective ? entry.effectiveMinutes !== void 0 ? entry.effectiveMinutes : entry.minutes : entry.grossMinutes !== void 0 ? entry.grossMinutes : entry.minutes;
        }
        console.log(`[Keka Calculator] Adding dailyMinutes: ${dailyMinutes} (${(dailyMinutes / 60).toFixed(2)}h) for date: "${entry.date}"`);
        return sum + dailyMinutes;
      }, 0);
      console.log("[Keka Calculator] previousCompletedMinutes sum:", previousCompletedMinutes, `(${(previousCompletedMinutes / 60).toFixed(2)}h)`);
      const debugEntries = grossHoursList.map((entry) => {
        const isToday = isTodayEntry(entry);
        const inWeek = isEntryInCurrentWeek(entry);
        const parsedDate = parseEntryDate(entry.date);
        let calculatedMins = 0;
        if (entry.isWFH || entry.isHoliday) {
          calculatedMins = dailyRequiredMinutes;
        } else if (entry.isLeave || entry.isWeeklyOff) {
          calculatedMins = 0;
        } else {
          calculatedMins = isEffective ? entry.effectiveMinutes !== void 0 ? entry.effectiveMinutes : entry.minutes : entry.grossMinutes !== void 0 ? entry.grossMinutes : entry.minutes;
        }
        return {
          date: entry.date,
          parsedDate: parsedDate ? parsedDate.format("YYYY-MM-DD") : "null",
          isToday,
          inWeek,
          isLeave: entry.isLeave || false,
          isWFH: entry.isWFH || false,
          isWeeklyOff: entry.isWeeklyOff || false,
          isHoliday: entry.isHoliday || false,
          calculatedMins
        };
      });
      let todayWorkedMinutes = 0;
      let parsedLoginTime = null;
      let activeSessionCheckIn = null;
      let completedSessionsSum = 0;
      const sessions = parsedData.sessions || [];
      if (sessions.length > 0) {
        sessions.forEach((session) => {
          if (!session.isOngoing && session.checkIn && session.checkOut) {
            const inTime = parseTime(session.checkIn);
            const outTime = parseTime(session.checkOut);
            if (inTime && outTime) {
              completedSessionsSum += outTime.diff(inTime, "minute");
            }
          } else if (session.isOngoing && session.checkIn) {
            activeSessionCheckIn = parseTime(session.checkIn);
          }
        });
        if (activeSessionCheckIn) {
          const firstSession = sessions[0];
          parsedLoginTime = parseTime(firstSession.checkIn);
          if (parsedLoginTime) {
            parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
          }
          const activeCheckInToday = now.hour(activeSessionCheckIn.hour()).minute(activeSessionCheckIn.minute()).second(activeSessionCheckIn.second());
          const elapsedInActive = Math.max(0, now.diff(activeCheckInToday, "minute"));
          todayWorkedMinutes = completedSessionsSum + elapsedInActive;
        } else {
          todayWorkedMinutes = completedSessionsSum;
          if (sessions.length > 0) {
            parsedLoginTime = parseTime(sessions[0].checkIn);
            if (parsedLoginTime) {
              parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
            }
          }
        }
      } else if (loginTime) {
        parsedLoginTime = parseTime(loginTime);
        if (parsedLoginTime) {
          parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
          const diffMinutes = now.diff(parsedLoginTime, "minute");
          const todayGrossMinutes = Math.max(0, diffMinutes);
          if (isEffective) {
            todayWorkedMinutes = Math.max(0, todayGrossMinutes - lunchBreakMinutes);
          } else {
            todayWorkedMinutes = todayGrossMinutes;
          }
        }
      }
      if (todayWorkedMinutes === 0) {
        const todayEntry = grossHoursList.find((entry) => isTodayEntry(entry));
        if (todayEntry) {
          if (todayEntry.isWFH || todayEntry.isHoliday) {
            todayWorkedMinutes = dailyRequiredMinutes;
          } else if (todayEntry.isLeave || todayEntry.isWeeklyOff) {
            todayWorkedMinutes = 0;
          } else {
            todayWorkedMinutes = isEffective ? todayEntry.effectiveMinutes !== void 0 ? todayEntry.effectiveMinutes : todayEntry.minutes : todayEntry.grossMinutes !== void 0 ? todayEntry.grossMinutes : todayEntry.minutes;
          }
        }
      }
      const completedMinutes = previousCompletedMinutes + todayWorkedMinutes;
      let remainingMinutes = requiredMinutes - completedMinutes;
      if (remainingMinutes < 0) remainingMinutes = 0;
      let dailyLeaveTimeFormatted = "N/A";
      let dailyLeaveTimeDayjs = null;
      let weeklyLeaveTimeFormatted = "N/A";
      let weeklyLeaveTimeDayjs = null;
      if (parsedLoginTime) {
        const dailyRequiredMinutes2 = weeklyHours * 60 / 5;
        if (sessions.length > 0) {
          if (isEffective) {
            const remainingEffectiveNeeded = Math.max(0, dailyRequiredMinutes2 - completedSessionsSum);
            const baseTime = activeSessionCheckIn ? now.hour(activeSessionCheckIn.hour()).minute(activeSessionCheckIn.minute()).second(activeSessionCheckIn.second()) : now;
            const needsBreakOffset = sessions.length <= 1;
            if (needsBreakOffset) {
              dailyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, "minute").add(lunchBreakMinutes, "minute");
            } else {
              dailyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, "minute");
            }
          } else {
            const firstCheckIn = parseTime(sessions[0].checkIn);
            if (firstCheckIn) {
              const firstCheckInToday = now.hour(firstCheckIn.hour()).minute(firstCheckIn.minute()).second(firstCheckIn.second());
              dailyLeaveTimeDayjs = firstCheckInToday.add(dailyRequiredMinutes2, "minute");
            }
          }
        } else {
          if (isEffective) {
            dailyLeaveTimeDayjs = parsedLoginTime.add(dailyRequiredMinutes2, "minute").add(lunchBreakMinutes, "minute");
          } else {
            dailyLeaveTimeDayjs = parsedLoginTime.add(dailyRequiredMinutes2, "minute");
          }
        }
        if (dailyLeaveTimeDayjs) {
          dailyLeaveTimeDayjs = dailyLeaveTimeDayjs.add(2, "minute");
          dailyLeaveTimeFormatted = dailyLeaveTimeDayjs.format("h:mm A");
        }
        const remainingWeeklyToday = requiredMinutes - previousCompletedMinutes;
        if (remainingWeeklyToday > 0) {
          if (sessions.length > 0) {
            if (isEffective) {
              const remainingEffectiveNeeded = Math.max(0, remainingWeeklyToday - completedSessionsSum);
              const baseTime = activeSessionCheckIn ? now.hour(activeSessionCheckIn.hour()).minute(activeSessionCheckIn.minute()).second(activeSessionCheckIn.second()) : now;
              const needsBreakOffset = sessions.length <= 1;
              if (needsBreakOffset) {
                weeklyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, "minute").add(lunchBreakMinutes, "minute");
              } else {
                weeklyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, "minute");
              }
            } else {
              const firstCheckIn = parseTime(sessions[0].checkIn);
              if (firstCheckIn) {
                const firstCheckInToday = now.hour(firstCheckIn.hour()).minute(firstCheckIn.minute()).second(firstCheckIn.second());
                weeklyLeaveTimeDayjs = firstCheckInToday.add(remainingWeeklyToday, "minute");
              }
            }
          } else {
            if (isEffective) {
              weeklyLeaveTimeDayjs = parsedLoginTime.add(remainingWeeklyToday, "minute").add(lunchBreakMinutes, "minute");
            } else {
              weeklyLeaveTimeDayjs = parsedLoginTime.add(remainingWeeklyToday, "minute");
            }
          }
          if (weeklyLeaveTimeDayjs) {
            weeklyLeaveTimeDayjs = weeklyLeaveTimeDayjs.add(2, "minute");
            weeklyLeaveTimeFormatted = weeklyLeaveTimeDayjs.format("h:mm A");
          }
        } else {
          weeklyLeaveTimeFormatted = "Already Met";
        }
      }
      return {
        requiredMinutes: Math.round(requiredMinutes),
        completedMinutes: Math.round(completedMinutes),
        remainingMinutes: Math.round(remainingMinutes),
        previousCompletedMinutes: Math.round(previousCompletedMinutes),
        todayWorkedMinutes: Math.round(todayWorkedMinutes),
        loginTimeFormatted: parsedLoginTime ? parsedLoginTime.format("hh:mm A") : "N/A",
        leaveTimeFormatted: dailyLeaveTimeFormatted,
        dailyLeaveTimeFormatted,
        weeklyLeaveTimeFormatted,
        isTargetMet: remainingMinutes <= 0,
        isWeeklyTargetMet: remainingMinutes <= 0,
        leaveTimeDayjs: dailyLeaveTimeDayjs,
        rawLoginTime: loginTime,
        weeklyHours,
        debugEntries,
        weekStartStr: startOfWeek.format("YYYY-MM-DD"),
        weekEndStr: endOfWeek.format("YYYY-MM-DD")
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
      const dailyLeaveAt = results.dailyLeaveTimeFormatted || "--:-- PM";
      const weeklyLeaveAt = results.weeklyLeaveTimeFormatted || "--:-- PM";
      const weeklyTargetMet = results.isWeeklyTargetMet || false;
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

        <!-- SIMULATION BANNER -->
        ${results.isSimulation && !this.collapsed ? `
          <div id="simulation-banner" class="bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-xs px-4 py-2 border-b border-amber-500/20 flex justify-between items-center transition-all">
            <span class="font-medium">Simulating: <strong>${results.simulationDateFormatted}</strong></span>
            <button id="reset-simulation-btn" class="font-bold underline hover:text-amber-800 dark:hover:text-amber-200 transition-colors focus:outline-none">Reset</button>
          </div>
        ` : ""}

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

            <!-- Earliest Logout Times Grid -->
            <div class="grid grid-cols-2 gap-3">
              <!-- Daily Earliest Logout -->
              <div class="p-3 rounded-xl flex flex-col items-center justify-center text-center bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30">
                <p class="text-[9px] text-gray-500 dark:text-gray-400 font-medium tracking-wide uppercase">Daily Logout</p>
                <p class="text-lg font-extrabold text-blue-600 dark:text-blue-400 tracking-tight mt-0.5">${dailyLeaveAt}</p>
                <p class="text-[8px] text-gray-400 dark:text-gray-500 font-medium italic mt-0.5">(${results.weeklyHours !== void 0 ? results.weeklyHours / 5 : 9}h target +2m)</p>
              </div>

              <!-- Weekly Earliest Logout -->
              <div class="p-3 rounded-xl flex flex-col items-center justify-center text-center ${weeklyTargetMet ? "bg-green-50 dark:bg-green-950/20 border border-green-100 dark:border-green-900/30" : "bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/30"}">
                <p class="text-[9px] text-gray-500 dark:text-gray-400 font-medium tracking-wide uppercase">Weekly Logout</p>
                <p class="text-lg font-extrabold ${weeklyTargetMet ? "text-green-600 dark:text-green-400" : "text-indigo-600 dark:text-indigo-400"} tracking-tight mt-0.5">${weeklyLeaveAt}</p>
                <p class="text-[8px] ${weeklyTargetMet ? "text-green-500 dark:text-green-500 font-semibold" : "text-gray-400 dark:text-gray-500 font-medium italic"} mt-0.5">${weeklyTargetMet ? "Target Completed!" : "(weekly target +2m)"}</p>
              </div>
            </div>

            <!-- Debug Info -->
            <div class="text-[9px] text-gray-500 dark:text-gray-400 border-t border-gray-150 dark:border-gray-800 pt-2 font-mono flex flex-col gap-1 select-text">
              <div class="flex justify-between font-semibold">
                <span>Week: ${results.weekStartStr || "--"} to ${results.weekEndStr || "--"}</span>
              </div>
              <div class="max-h-20 overflow-y-auto bg-gray-50 dark:bg-gray-950/40 p-1 rounded border border-gray-100 dark:border-gray-850 flex flex-col gap-0.5">
                ${results.debugEntries ? results.debugEntries.map((e) => {
        const type = e.isLeave ? "L" : e.isWFH ? "W" : e.isWeeklyOff ? "O" : e.isHoliday ? "H" : " ";
        const status = e.isToday ? "TOD" : e.inWeek ? "IN " : "OUT";
        const mins = e.calculatedMins;
        const hoursStr = mins > 0 ? `${(mins / 60).toFixed(1)}h` : "0h";
        return `<div class="truncate border-b border-gray-200/30 dark:border-gray-800/30 pb-0.5 flex justify-between">
                    <span>${e.date.split(",")[1] || e.date} (${e.parsedDate})</span>
                    <span>${type} | ${status} | ${hoursStr}</span>
                  </div>`;
      }).join("") : ""}
              </div>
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
      const resetSimulationBtn = this.shadowRoot.getElementById("reset-simulation-btn");
      if (resetSimulationBtn) {
        resetSimulationBtn.addEventListener("click", () => {
          const event = new CustomEvent("keka-reset-simulation", { bubbles: true, composed: true });
          this.widgetEl.dispatchEvent(event);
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
      this.overrideDate = null;
      this.overrideLoginTime = null;
    }
    /**
     * Initializes the content script.
     */
    async init() {
      console.log("[Keka Leave Calculator] Initializing content script (version: 1.0.0-FIX-V3)...");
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
      this.bindRowClick();
      document.addEventListener("keka-reset-simulation", () => {
        this.resetSimulation();
      });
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
        if (this.overrideDate && this.overrideLoginTime) {
          parsedData.loginTime = this.overrideLoginTime;
        }
        const results = KekaCalculator.calculate(parsedData, this.settings, this.overrideDate);
        if (this.overrideDate) {
          results.isSimulation = true;
          results.simulationDateFormatted = this.overrideDate.format("dddd, D MMM");
        }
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
        if (!this.overrideDate && results.loginTimeFormatted !== "N/A" && results.completedMinutes > 0) {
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
     * Listens for click events on the Keka attendance table rows to trigger simulations.
     */
    bindRowClick() {
      document.addEventListener("click", (event) => {
        const row = event.target.closest("table tbody tr, table tr");
        if (!row) return;
        if (row.querySelector("th") || row.closest("thead")) return;
        if (row.closest("#keka-leave-calculator-root")) return;
        const cells = Array.from(row.querySelectorAll("td"));
        if (cells.length < 2) return;
        const table = row.closest("table");
        if (!table) return;
        const headers = Array.from(table.querySelectorAll("th, thead td")).map((h) => h.innerText.trim().toLowerCase());
        const dateIdx = headers.findIndex((h) => h.includes("date") || h.includes("day"));
        const dateCell = dateIdx !== -1 && cells[dateIdx] ? cells[dateIdx] : cells[0];
        const dateText = dateCell.innerText.trim();
        if (!/\b\d{1,2}\b|\b(mon|tue|wed|thu|fri|sat|sun)\b/i.test(dateText)) return;
        console.log("[Keka Leave Calculator] Row clicked. Date text:", dateText);
        setTimeout(async () => {
          const parsedLoginTime = KekaParser.findLoginTime(document);
          if (!parsedLoginTime) {
            console.log("[Keka Leave Calculator] No login time found in DOM for the clicked row.");
            return;
          }
          const parsedDate = this.parseRowDate(dateText);
          if (!parsedDate || !parsedDate.isValid()) return;
          console.log("[Keka Leave Calculator] Setting simulation date:", parsedDate.format("YYYY-MM-DD"), "loginTime:", parsedLoginTime);
          this.overrideDate = parsedDate;
          this.overrideLoginTime = parsedLoginTime;
          await this.runCalculation();
        }, 350);
      });
    }
    /**
     * Parses various date formats shown in Keka table rows.
     */
    parseRowDate(dateText) {
      if (!dateText) return null;
      const now = dayjs_default();
      const cleanText = dateText.replace(/[^a-zA-Z0-9\s,]/g, " ").replace(/\s+/g, " ").trim();
      let parsed = dayjs_default(cleanText);
      if (parsed.isValid()) {
        return parsed.year(now.year());
      }
      const numMatch = cleanText.match(/\b\d{1,2}\b/);
      if (numMatch) {
        const dayNum = parseInt(numMatch[0], 10);
        const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
        const lowerText = cleanText.toLowerCase();
        const monthIndex = monthNames.findIndex((m) => lowerText.includes(m));
        let result = now.date(dayNum);
        if (monthIndex !== -1) {
          result = result.month(monthIndex);
        }
        if (result.isValid()) return result;
      }
      return null;
    }
    /**
     * Resets simulation and returns the calculator to today's data.
     */
    resetSimulation() {
      console.log("[Keka Leave Calculator] Resetting simulation back to today.");
      this.overrideDate = null;
      this.overrideLoginTime = null;
      this.runCalculation();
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
