import { parseDurationToMinutes, parseTime } from '../utils/helpers.js';

/**
 * Handles DOM parsing for Keka Attendance pages.
 * Fully modular and resilient to UI changes.
 */
export class KekaParser {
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
      // 1. Detect Shift Timing (very stable regex check)
      data.shift = this.findShiftTiming(doc);

      // 2. Detect Today's Login Time (First try API, then fallback to DOM proximity/tooltip search)
      data.loginTime = await this.fetchLoginTimeFromApi();
      if (!data.loginTime) {
        data.loginTime = this.findLoginTime(doc);
      }

      // 3. Detect Weekly Attendance Logs (using multiple strategies)
      data.grossHoursList = this.findAttendanceLogs(doc);

      // 4. Parse detailed punches from open popovers/drawers
      data.sessions = this.parseTodayPunches(doc);

      // If we found either a table of logs or today's login time, we consider the page supported.
      if (data.grossHoursList.length > 0 || data.loginTime) {
        data.isPageSupported = true;
      }
    } catch (error) {
      console.error('[Keka Leave Calculator] Parsing error:', error);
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
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!res.ok) return null;

      const response = await res.json();
      if (!response || !response.data || !Array.isArray(response.data)) return null;

      // Use local date formatted as YYYY-MM-DD (resilient to timezone boundary shifts)
      const localDateStr = new Date().toLocaleDateString('en-CA');

      const todaysInfo = response.data.find(d => d.attendanceDate && d.attendanceDate.includes(localDateStr));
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
    const bodyText = doc.body ? doc.body.innerText : '';
    
    // Pattern matches: "10:00 AM - 07:00 PM", "9:30 AM to 6:30 PM", "10:00 AM - 7:00 PM"
    // Handles any dash types, to/and, with relaxed boundaries and spacing
    const shiftRegex = /(\d{1,2}:\d{2}\s*[AP]M)\s*([^0-9a-zA-Z()]{1,5}|to|and)\s*(\d{1,2}:\d{2}\s*[AP]M)/i;
    const match = bodyText.match(shiftRegex);
    
    if (match) {
      return `${match[1]} - ${match[3]}`;
    }

    // Fallback: search for elements with "Shift" label and check nearby text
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
    // Priority labels for login time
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

    // 1. Proximity labels check (high priority, e.g. explicit fields)
    for (const label of labels) {
      const elements = this.findAllElementsByText(doc, label);
      for (const el of elements) {
        const timeStr = this.searchTimeNearElement(el, timeRegex);
        if (timeStr) return timeStr;
      }
    }

    // 2. Identify search scopes
    // Scope A: Timings card container (extremely targeted for today's logs)
    const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6, [class*="title"], [class*="heading"]');
    let timingsContainer = null;
    for (const h of headings) {
      const text = (h.innerText || h.textContent || '').trim();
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
    
    // Scope B: First row of the attendance logs table (likely today's row)
    const firstRow = doc.querySelector('table tbody tr, table tr:not(:first-child)');
    if (firstRow) {
      searchScopes.push(firstRow);
    }
    
    // Scope C: Full body fallback
    if (doc.body) {
      searchScopes.push(doc.body);
    }

    // 3. Scan scopes sequentially. The first scope that yields candidates is used.
    const candidateTimes = [];
    
    // Scan body to find shift ranges globally first (to exclude)
    const bodyText = doc.body ? (doc.body.innerText || doc.body.textContent || '') : '';
    const shiftTimes = new Set();
    
    const rangeRegex = /(\d{1,2}:\d{2}\s*[AP]M)\s*([^0-9a-zA-Z()]{1,5}|to|and)\s*(\d{1,2}:\d{2}\s*[AP]M)/gi;
    let rangeMatch;
    while ((rangeMatch = rangeRegex.exec(bodyText)) !== null) {
      shiftTimes.add(rangeMatch[1].replace(/\s+/g, '').toLowerCase());
      shiftTimes.add(rangeMatch[3].replace(/\s+/g, '').toLowerCase());
    }

    // Also get the explicit shift timing if parsed successfully
    const shift = this.findShiftTiming(doc);
    if (shift) {
      const shiftParts = shift.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/gi);
      if (shiftParts) {
        shiftParts.forEach(part => shiftTimes.add(part.replace(/\s+/g, '').toLowerCase()));
      }
    }

    const tooltipAttrs = ['tooltip', 'title', 'data-original-title', 'ng-reflect-message', 'ng-reflect-tooltip-text', 'ng-reflect-tooltip', 'aria-label'];

    for (const scope of searchScopes) {
      const timesInScope = [];

      // A. Scan visible text in scope
      const scopeText = scope.innerText || scope.textContent || '';
      const textMatches = scopeText.match(timeRegexGlobal);
      if (textMatches) timesInScope.push(...textMatches);

      // B. Scan innerHTML attributes (grabs hidden times in tooltips and divs)
      const scopeHTML = scope.innerHTML || '';
      const htmlMatches = scopeHTML.match(timeRegexGlobal);
      if (htmlMatches) timesInScope.push(...htmlMatches);

      // C. Scan attributes directly
      const elementsWithTooltips = scope.querySelectorAll('[tooltip], [title], [data-original-title], [ng-reflect-message], [ng-reflect-tooltip-text], [ng-reflect-tooltip], [aria-label]');
      for (const el of elementsWithTooltips) {
        for (const attr of tooltipAttrs) {
          const val = el.getAttribute(attr);
          if (val) {
            const matches = val.match(timeRegexGlobal);
            if (matches) timesInScope.push(...matches);
          }
        }
      }

      // Filter and parse candidates
      for (const timeStr of timesInScope) {
        const normalized = timeStr.replace(/\s+/g, '').toLowerCase();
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

      // If we found any valid candidates in this scope, use them!
      if (candidateTimes.length > 0) {
        break;
      }
    }

    // 4. Return the earliest candidate time (which represents the first punch/login time)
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

    // Strategy 1: Table-based parsing (most structured)
    logs = this.parseTableStrategy(doc);
    if (logs.length > 0) {
      console.log('[Keka Leave Calculator] Strategy 1 (Table) parsed logs:', logs.length);
      return logs;
    }

    // Strategy 2: Grid/Card list parsing
    logs = this.parseGridStrategy(doc);
    if (logs.length > 0) {
      console.log('[Keka Leave Calculator] Strategy 2 (Grid) parsed logs:', logs.length);
      return logs;
    }

    // Strategy 3: Loose text pattern parsing
    logs = this.parseTextPatternStrategy(doc);
    console.log('[Keka Leave Calculator] Strategy 3 (Text Pattern) parsed logs:', logs.length);
    return logs;
  }

  /**
   * Strategy 1: Parse standard HTML tables.
   */
  static parseTableStrategy(doc) {
    const tables = doc.querySelectorAll('table');
    const logs = [];

    for (const table of tables) {
      const headers = Array.from(table.querySelectorAll('th, thead td')).map(h => h.innerText.trim().toLowerCase());
      if (headers.length === 0) continue;

      // Find indices for date/day and gross hours
      const dateIdx = headers.findIndex(h => h.includes('date') || h.includes('day'));
      const grossIdx = headers.findIndex(h => h.includes('gross') || h.includes('total hours'));
      const effectiveIdx = headers.findIndex(h => h.includes('effective') || h.includes('work hours'));
      const breakIdx = headers.findIndex(h => h.includes('break'));

      // We need at least gross hours column. Date is optional but highly preferred.
      if (grossIdx === -1) continue;

      const rows = table.querySelectorAll('tbody tr, tr');
      for (const row of rows) {
        // Skip header rows if table doesn't use thead/tbody properly
        if (row.querySelector('th')) continue;

        const cells = Array.from(row.querySelectorAll('td'));
        if (cells.length <= grossIdx) continue;

        const grossText = cells[grossIdx].innerText.trim();
        const dateText = dateIdx !== -1 && cells[dateIdx] ? cells[dateIdx].innerText.trim() : '';

        // Validate that gross hours matches expected format: e.g. "9h 21m" or "8h" or "30m"
        // Also allow ongoing indicator like "4h 30m +"
        const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b|\b\d+\s*m\b/i;
        if (durationRegex.test(grossText)) {
          const isOngoing = grossText.includes('+') || (effectiveIdx !== -1 && cells[effectiveIdx] && cells[effectiveIdx].innerText.includes('+'));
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

      if (logs.length > 0) break; // Found a valid table, stop searching
    }

    return logs;
  }

  /**
   * Strategy 2: Parse Keka Grid or list items.
   */
  static parseGridStrategy(doc) {
    const logs = [];
    // In some Keka views, cards represent days.
    // We look for elements containing day names (Mon, Tue, Wed, Thu, Fri)
    // and extract durations within the same container.
    const dayRegex = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/i;
    const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b/i;

    const cards = doc.querySelectorAll('[class*="card"], [class*="item"], [class*="row"], .attendance-day');
    
    for (const card of cards) {
      const cardText = card.innerText;
      if (dayRegex.test(cardText) && durationRegex.test(cardText)) {
        // Extract day name
        const dayMatch = cardText.match(dayRegex);
        const dayName = dayMatch ? dayMatch[0] : 'Day';

        // Extract gross hours - in Keka card, there might be multiple hours:
        // Effective, Break, Gross.
        // Usually Gross is the maximum hour or labeled "Gross"
        let minutes = 0;
        let matchedText = '';
        
        // Let's check if there's explicit "Gross" label in this card
        const lines = cardText.split('\n');
        let grossLine = lines.find(l => l.toLowerCase().includes('gross'));
        if (grossLine) {
          const durMatch = grossLine.match(durationRegex);
          if (durMatch) {
            minutes = parseDurationToMinutes(durMatch[0]);
            matchedText = durMatch[0];
          }
        }

        // If no explicit label, find all durations and pick the largest one (since Gross = Effective + Break)
        if (minutes === 0) {
          const allDurations = cardText.match(new RegExp(durationRegex.source, 'gi'));
          if (allDurations) {
            const parsedMins = allDurations.map(d => ({ text: d, mins: parseDurationToMinutes(d) }));
            parsedMins.sort((a, b) => b.mins - a.mins); // descending
            if (parsedMins.length > 0) {
              minutes = parsedMins[0].mins;
              matchedText = parsedMins[0].text;
            }
          }
        }

        if (minutes > 0) {
          const isOngoing = cardText.includes('+') || cardText.toLowerCase().includes('ongoing') || cardText.toLowerCase().includes('punching');
          logs.push({
            date: dayName,
            minutes,
            effectiveMinutes: minutes,
            grossMinutes: minutes,
            text: matchedText,
            isOngoing
          });
        }
      }
    }

    // Deduplicate logs by day name
    const seen = new Set();
    return logs.filter(item => {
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
    const bodyText = doc.body ? doc.body.innerText : '';
    const lines = bodyText.split('\n');
    
    const dayRegex = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/i;
    const durationRegex = /\b\d+\s*h\s*\d+\s*m\b|\b\d+\s*h\b/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      
      // Look for a line starting with a day
      if (dayRegex.test(line)) {
        // Look at the next few lines (up to 5) for a duration
        for (let j = 1; j <= 5 && (i + j) < lines.length; j++) {
          const nextLine = lines[i + j].trim();
          
          // If we hit another day first, stop looking
          if (dayRegex.test(nextLine)) break;

          if (durationRegex.test(nextLine)) {
            // Check if it is gross hours
            const isGross = nextLine.toLowerCase().includes('gross') || 
                            (i + j + 1 < lines.length && lines[i + j + 1].toLowerCase().includes('gross')) ||
                            (i + j - 1 >= 0 && lines[i + j - 1].toLowerCase().includes('gross'));
            
            // If we found a duration, let's treat it as a candidate
            const durMatch = nextLine.match(durationRegex);
            if (durMatch) {
              const minutes = parseDurationToMinutes(durMatch[0]);
              const isOngoing = nextLine.includes('+') || line.includes('+');
              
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
    while ((node = walker.nextNode())) {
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
    while ((node = walker.nextNode())) {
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
    // 1. Check element's own text
    if (timeRegex.test(element.textContent)) {
      const match = element.textContent.match(timeRegex);
      if (match) return match[0];
    }

    // 2. Check direct children
    for (const child of element.children) {
      if (timeRegex.test(child.textContent)) {
        const match = child.textContent.match(timeRegex);
        if (match) return match[0];
      }
    }

    // 3. Check siblings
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

    // 4. Check parent and parent's siblings (wider scope)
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
    
    const textNodes = [];
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null, false);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (parent) {
        const tagName = parent.tagName.toLowerCase();
        if (tagName === 'script' || tagName === 'style' || tagName === 'noscript') {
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
    textNodes.forEach(txt => {
      timeWithSecondsRegex.lastIndex = 0;
      const matches = txt.match(timeWithSecondsRegex);
      if (matches) {
        matches.forEach(m => {
          punchItems.push({ time: m, isMissing: false });
        });
      } else if (/^\s*MISSING\s*$/i.test(txt)) {
        punchItems.push({ time: null, isMissing: true });
      }
    });

    if (punchItems.length === 0) {
      return punches;
    }

    // Sort punches chronologically by parsing their times
    const parsedItems = punchItems.map(item => {
      if (item.isMissing || !item.time) return { time: null, isMissing: true, mins: Infinity };
      const parsed = parseTime(item.time);
      return {
        time: item.time,
        isMissing: false,
        mins: parsed ? parsed.hour() * 60 + parsed.minute() : 0
      };
    });

    // Sort ascending
    parsedItems.sort((a, b) => a.mins - b.mins);

    // Pair check-ins and check-outs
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

    console.log('[Keka Leave Calculator] Parsed detailed punches:', punches);
    return punches;
  }
}
