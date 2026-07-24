# Keka Logout Time Calculator Chrome Extension

A production-ready Manifest V3 Chrome Extension that works natively on the Keka HRMS Attendance Logs page. It parses attendance logs directly from the DOM, calculates the earliest logout time today to meet the weekly hours policy, and displays it in a sleek popup dashboard and a draggable, collapsible floating widget.

**100% Private & Local.** Everything runs in the browser. No OCR, no external APIs, no databases, and no cloud dependencies.

---

## Features

1. **Automatic Page Detection:** Natively identifies Keka HRMS attendance-related pages and starts running immediately.
2. **DOM-Based Resilient Scraper:** Uses an advanced modular parser implementing standard table scraping, card/grid item matching, and global regex text lookups. High resilience to UI changes.
3. **Draggable & Collapsible Widget:** Injects a premium glassmorphic widget inside a Shadow DOM, shielding it from Keka's styling rules. Position and collapse state are saved across reloads.
4. **Desktop Notifications:** Fires a native system notification when the weekly required hours target is met, with smart tracking to prevent duplicate alerts.
5. **Real-time Synchronization:** Updates countdowns and "hours worked so far" dynamically every 10 seconds.
6. **Popup Dashboard:** Provides instant insight into Weekly Completed, Required, and Remaining hours, Today's Login time, and Earliest Logout Time.
7. **Options Panel & History:** Custom settings panel allowing adjustment of weekly hours, target percentage, theme (Light/Dark/System), and floating widget toggles. Stores up to 30 days of attendance history locally with CSV export.
8. **Extension Icon Badge:** Displays remaining hours (e.g. `7h`, `45m`) or `Done` directly on the browser toolbar.

---

## Folder Structure

```
keka-leave-calculator/
├── manifest.json         # Extension Manifest V3 config
├── package.json          # Node scripts and dev dependencies
├── tailwind.config.js    # Tailwind CSS scanner paths
├── README.md             # Documentation
│
├── icons/                # Extension action & store icons
│   ├── 16.png
│   ├── 32.png
│   ├── 48.png
│   └── 128.png
│
├── dist/                 # Compiled assets
│   └── tailwind.css      # Mini-built Tailwind stylesheet
│
├── popup/                # Popup Panel UI
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
│
├── options/              # Settings & History Dashboard
│   ├── options.html
│   ├── options.js
│   └── options.css
│
├── content/              # Context scripts injected into Keka
│   ├── content.js        # Loader script (bootstraps ES modules)
│   ├── main.js           # Core script orchestrator
│   ├── parser.js         # Modular DOM scraper strategies
│   ├── calculator.js     # Time calculations & logic
│   ├── widget.js         # Shadow DOM floating widget
│   └── observer.js       # Dynamic AJAX/SPA observer
│
├── background/           # Service Worker
│   └── background.js     # Manages notifications & badge
│
├── utils/                # General Utilities & Bridge libraries
│   ├── storage.js        # Storage sync manager wrapper
│   ├── constants.js      # Default configs and keys
│   ├── helpers.js        # Formatting & time parsers
│   ├── dayjs.js          # ESM bridge wrapper
│   ├── dayjs.min.js      # Copy of day.js core
│   ├── customParseFormat.js # Copy of customParseFormat plugin
│   └── duration.js       # Copy of duration plugin
│
└── src/                  # Development assets
    ├── tailwind.css      # Tailwind base entrypoint
    └── icon.html         # Base vector file for icon generation
```

---

## Installation & Setup

### 1. Prerequisites
- **Google Chrome** (or Chromium-based browser like Brave/Edge).
- **Node.js** (for compiling Tailwind CSS utility styles).

### 2. Prepare the CSS
Ensure the Tailwind CSS build is compiled. Navigate to the project root and run:
```bash
npm install
npm run build:css
```

### 3. Load the Unpacked Extension into Chrome
1. Open Google Chrome.
2. In the URL bar, go to `chrome://extensions/`.
3. Toggle **Developer mode** in the top right corner to **ON**.
4. Click **Load unpacked** in the top left corner.
5. Select the `smart-logout-chrome-extension` directory (the folder containing `manifest.json`).
6. The extension is now loaded and visible in your browser toolbar!

---

## Usage

1. Open your company Keka Portal (e.g. `https://<company>.keka.com/`).
2. Log in and navigate to **Me** -> **Attendance** -> **Logs** (or the tab showing your daily clock-in details and weekly hours table).
3. The floating widget will automatically render in the top-right. Click on the header handle to drag it anywhere.
4. Click the extension toolbar icon to open the full dashboard.
5. Change settings, disable the widget, or check history by opening the **Settings** gear.

---

## Architecture Design

```mermaid
graph TD
    subgraph Chrome Extension sandbox
        Popup[popup.html / popup.js]
        Options[options.html / options.js]
        BG[background.js Service Worker]
    end

    subgraph Keka Web Page (Isolated Execution Context)
        Loader[content.js Loader]
        Main[main.js Orchestrator]
        Parser[parser.js DOM Scraper]
        Calc[calculator.js Core Logic]
        Observer[observer.js MutationObserver]
        WidgetContainer[#keka-leave-calculator-root]
        
        subgraph Shadow DOM Boundary
            Widget[widget.js UI & Drag Handler]
        end
    end
    
    KekaDOM[Keka HTML Table & Punch Logs] -->|DOM Scraping| Parser
    Parser -->|Raw Timings| Calc
    Calc -->|Time Math| Main
    
    Main -->|Saves results| Storage[(chrome.storage.sync)]
    Main -->|Injects / Renders| Widget
    Main -->|Send status| BG
    
    BG -->|Triggers| SystemNotification[Chrome OS System Notification]
    BG -->|Updates| Badge[Extension Badge Toolbar]
    
    Popup -->|Read cache| Storage
    Popup -->|Force Rescan Request| Main
    Options -->|Update Settings| Storage
    Storage -->|Broadcast Update| Main
    
    Observer -->|Observes updates| KekaDOM
    Observer -->|Triggers re-run| Main
    
    style Shadow DOM Boundary fill:#f9f9f9,stroke:#ddd,stroke-dasharray: 5 5;
    style WidgetContainer fill:#e0f2fe,stroke:#0ea5e9;
```

---

## Coding Standards & Customization

- **No Bundler dependency for runtime:** The project uses native ES Modules (`import`/`export`) in all browser environments via a dynamic injection loader in the content scripts.
- **Shadow DOM Isolation:** The widget is protected by a shadow boundary, preventing third-party website CSS from breaking the widget layout or vice versa.
- **Day.js ESM Bridge:** Integrates Day.js natively by loading the core global files and bridging them through a custom ES module module (`utils/dayjs.js`) ensuring consistency across runtime contexts.
- **Dynamic Scraper Fallbacks:** If standard `<table>` elements are not found, the parser automatically switches to parsing CSS Grid layouts and flex containers using keyword-duration pattern matching.

---

## Troubleshooting & Limitations

- **Widget doesn't appear:** Make sure you are on the actual Attendance tab where hours are displayed. Some general dashboards do not hold punch data. Navigate to **Me -> Attendance -> Logs**.
- **Calculations are not updating:** Click the **Refresh Icon** inside the Extension popup to force a manual scan of the page.
- **Permission issues:** Host permissions are strictly restricted to `*://*.keka.com/*` to maintain high user security.

---

## License

MIT - Free to use, adapt, and distribute locally.
