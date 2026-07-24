import { StorageManager } from '../utils/storage.js';
import { formatMinutesToHours } from '../utils/helpers.js';

export class KekaWidget {
  constructor() {
    this.container = null;
    this.shadowRoot = null;
    this.widgetEl = null;
    this.isDragging = false;
    this.dragStart = { x: 0, y: 0 };
    this.widgetPos = { x: 20, y: 80 }; // offsets from top-right by default
    this.collapsed = false;
    this.visible = true;
    this.theme = 'system';
  }

  /**
   * Initializes the widget and injects it into the DOM.
   */
  async init() {
    // 1. Check if already injected
    if (document.getElementById('keka-leave-calculator-root')) {
      return;
    }

    // 2. Load position & collapsed state from storage
    const state = await StorageManager.getWidgetState();
    const settings = await StorageManager.getSettings();
    
    this.widgetPos = { x: state.x, y: state.y };
    this.collapsed = state.collapsed;
    this.visible = settings.widgetEnabled;
    this.theme = settings.theme;

    if (!this.visible) return;

    // 3. Create Root element in the host page
    this.container = document.createElement('div');
    this.container.id = 'keka-leave-calculator-root';
    // Style the root to sit on top of everything
    this.container.style.position = 'fixed';
    this.container.style.zIndex = '999999';
    this.container.style.top = `${this.widgetPos.y}px`;
    
    // We position relative to the right viewport boundary if x is positive,
    // or calculate absolute left
    if (this.widgetPos.x >= 0) {
      this.container.style.right = `${this.widgetPos.x}px`;
      this.container.style.left = 'auto';
    } else {
      this.container.style.left = `${Math.abs(this.widgetPos.x)}px`;
      this.container.style.right = 'auto';
    }

    document.body.appendChild(this.container);

    // 4. Attach Shadow DOM
    this.shadowRoot = this.container.attachShadow({ mode: 'open' });

    // 5. Inject Tailwind Link inside Shadow DOM
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('dist/tailwind.css');
    this.shadowRoot.appendChild(link);

    // Font awesome icons or modern SVG icons will be embedded directly
    // 6. Build the Widget Shell
    this.widgetEl = document.createElement('div');
    this.widgetEl.className = 'transition-all duration-300';
    this.shadowRoot.appendChild(this.widgetEl);

    // Apply the active theme
    this.applyTheme(settings.theme);

    // 7. Initial Render
    this.render({});

    // 8. Bind Drag and UI events
    this.setupEvents();
  }

  /**
   * Updates theme classes inside the Shadow DOM based on settings or system.
   */
  applyTheme(theme) {
    if (!this.widgetEl) return;
    this.theme = theme;
    
    let isDark = false;
    if (theme === 'dark') {
      isDark = true;
    } else if (theme === 'system') {
      isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    }

    if (isDark) {
      this.widgetEl.classList.add('dark');
    } else {
      this.widgetEl.classList.remove('dark');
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

    const completed = results.completedMinutes !== undefined ? formatMinutesToHours(results.completedMinutes) : '--h --m';
    const remaining = results.remainingMinutes !== undefined ? formatMinutesToHours(results.remainingMinutes) : '--h --m';
    const leaveAt = results.leaveTimeFormatted || '--:-- PM';
    const targetMet = results.isTargetMet || false;
    
    const dailyLeaveAt = results.dailyLeaveTimeFormatted || '--:-- PM';
    const weeklyLeaveAt = results.weeklyLeaveTimeFormatted || '--:-- PM';
    const weeklyTargetMet = results.isWeeklyTargetMet || false;
    
    const collapsedClass = this.collapsed ? 'w-14 h-14 rounded-full' : 'w-72 rounded-2xl';

    this.widgetEl.innerHTML = `
      <div class="keka-widget-body bg-white/95 dark:bg-gray-900/95 backdrop-blur-md shadow-2xl border border-gray-200 dark:border-gray-800 text-gray-900 dark:text-gray-100 ${collapsedClass} overflow-hidden font-sans transition-all duration-300 flex flex-col select-none">
        
        <!-- HEADER -->
        <div id="drag-handle" class="flex justify-between items-center px-4 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-700 dark:to-indigo-800 text-white cursor-move">
          <div class="flex items-center gap-2 font-semibold">
            <!-- Icon -->
            <svg class="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path>
            </svg>
            ${this.collapsed ? '' : '<span class="text-sm font-medium tracking-wide">Keka Logout</span>'}
          </div>
          
          <div class="flex items-center gap-1.5">
            <!-- Collapse Button -->
            <button id="toggle-collapse-btn" class="p-1 rounded hover:bg-white/10 transition-colors focus:outline-none" title="${this.collapsed ? 'Expand' : 'Collapse'}">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                ${this.collapsed 
                  ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"></path>' 
                  : '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 12H6"></path>'}
              </svg>
            </button>
            
            ${this.collapsed ? '' : `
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
        ` : ''}

        <!-- COLLAPSED STATE SHORTCUT -->
        ${this.collapsed ? `
          <div id="collapsed-trigger" class="flex-1 flex items-center justify-center cursor-pointer bg-blue-50 dark:bg-blue-950/20 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors py-2.5" title="Expand Widget">
            <span class="text-xs font-bold text-blue-600 dark:text-blue-400">${leaveAt === '--:-- PM' ? 'Keka' : leaveAt.split(' ')[0]}</span>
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
                <p class="text-base font-bold ${targetMet ? 'text-green-500' : 'text-amber-500'} mt-0.5">${remaining}</p>
              </div>
            </div>

            <!-- Earliest Logout Times Grid -->
            <div class="grid grid-cols-2 gap-3">
              <!-- Daily Earliest Logout -->
              <div class="p-3 rounded-xl flex flex-col items-center justify-center text-center bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30">
                <p class="text-[9px] text-gray-500 dark:text-gray-400 font-medium tracking-wide uppercase">Daily Logout</p>
                <p class="text-lg font-extrabold text-blue-600 dark:text-blue-400 tracking-tight mt-0.5">${dailyLeaveAt}</p>
                <p class="text-[8px] text-gray-400 dark:text-gray-500 font-medium italic mt-0.5">(${results.weeklyHours !== undefined ? (results.weeklyHours / 5) : 9}h target +2m)</p>
              </div>

              <!-- Weekly Earliest Logout -->
              <div class="p-3 rounded-xl flex flex-col items-center justify-center text-center ${weeklyTargetMet ? 'bg-green-50 dark:bg-green-950/20 border border-green-100 dark:border-green-900/30' : 'bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/30'}">
                <p class="text-[9px] text-gray-500 dark:text-gray-400 font-medium tracking-wide uppercase">Weekly Logout</p>
                <p class="text-lg font-extrabold ${weeklyTargetMet ? 'text-green-600 dark:text-green-400' : 'text-indigo-600 dark:text-indigo-400'} tracking-tight mt-0.5">${weeklyLeaveAt}</p>
                <p class="text-[8px] ${weeklyTargetMet ? 'text-green-500 dark:text-green-500 font-semibold' : 'text-gray-400 dark:text-gray-500 font-medium italic'} mt-0.5">${weeklyTargetMet ? 'Target Completed!' : '(weekly target +2m)'}</p>
              </div>
            </div>

            <!-- Debug Info -->
            <div class="text-[9px] text-gray-500 dark:text-gray-400 border-t border-gray-150 dark:border-gray-800 pt-2 font-mono flex flex-col gap-1 select-text">
              <div class="flex justify-between font-semibold">
                <span>Week: ${results.weekStartStr || '--'} to ${results.weekEndStr || '--'}</span>
              </div>
              <div class="max-h-20 overflow-y-auto bg-gray-50 dark:bg-gray-950/40 p-1 rounded border border-gray-100 dark:border-gray-850 flex flex-col gap-0.5">
                ${results.debugEntries ? results.debugEntries.map(e => {
                  const type = e.isLeave ? 'L' : (e.isWFH ? 'W' : (e.isWeeklyOff ? 'O' : (e.isHoliday ? 'H' : ' ')));
                  const status = e.isToday ? 'TOD' : (e.inWeek ? 'IN ' : 'OUT');
                  const mins = e.calculatedMins;
                  const hoursStr = mins > 0 ? `${(mins/60).toFixed(1)}h` : '0h';
                  return `<div class="truncate border-b border-gray-200/30 dark:border-gray-800/30 pb-0.5 flex justify-between">
                    <span>${e.date.split(',')[1] || e.date} (${e.parsedDate})</span>
                    <span>${type} | ${status} | ${hoursStr}</span>
                  </div>`;
                }).join('') : ''}
              </div>
            </div>

          </div>
        `}
      </div>
    `;

    // Rebind events to new DOM nodes
    this.bindDOMEvents();
  }

  /**
   * Sets up drag and drop event listeners on document level.
   */
  setupEvents() {
    this.shadowRoot.addEventListener('mousedown', (e) => {
      const handle = e.composedPath().find(el => el.id === 'drag-handle');
      if (!handle) return;

      this.isDragging = true;
      
      // Store current offsets
      const rect = this.container.getBoundingClientRect();
      
      // Keep track of the click position relative to the element's top-left corner
      this.dragStart = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };

      document.addEventListener('mousemove', this.drag);
      document.addEventListener('mouseup', this.stopDrag);
      
      e.preventDefault();
    });

    // Listen for theme preference changes in system
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      this.applyTheme(this.theme);
    });
  }

  /**
   * Drags the widget. Arrow function to preserve 'this' context.
   */
  drag = (e) => {
    if (!this.isDragging) return;

    // Calculate new position
    let newX = e.clientX - this.dragStart.x;
    let newY = e.clientY - this.dragStart.y;

    // Boundary protection (keep widget on screen)
    const padding = 10;
    const rect = this.container.getBoundingClientRect();
    
    newX = Math.max(padding, Math.min(window.innerWidth - rect.width - padding, newX));
    newY = Math.max(padding, Math.min(window.innerHeight - rect.height - padding, newY));

    // Update position
    this.container.style.top = `${newY}px`;
    this.container.style.left = `${newX}px`;
    this.container.style.right = 'auto'; // Break alignment to right
  };

  /**
   * Stops dragging and saves position.
   */
  stopDrag = () => {
    if (!this.isDragging) return;
    this.isDragging = false;

    document.removeEventListener('mousemove', this.drag);
    document.removeEventListener('mouseup', this.stopDrag);

    // Save final position in storage (relative to top and left)
    const rect = this.container.getBoundingClientRect();
    
    // We can save left as negative to indicate offset from right,
    // which behaves better on screen resize!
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
    // 1. Collapse toggle
    const toggleCollapseBtn = this.shadowRoot.getElementById('toggle-collapse-btn');
    if (toggleCollapseBtn) {
      toggleCollapseBtn.addEventListener('click', () => {
        this.collapsed = !this.collapsed;
        StorageManager.saveWidgetState({ collapsed: this.collapsed });
        this.render();
      });
    }

    // 2. Click collapsed trigger to expand
    const collapsedTrigger = this.shadowRoot.getElementById('collapsed-trigger');
    if (collapsedTrigger) {
      collapsedTrigger.addEventListener('click', () => {
        this.collapsed = false;
        StorageManager.saveWidgetState({ collapsed: false });
        this.render();
      });
    }

     // 3. Hide widget
    const closeBtn = this.shadowRoot.getElementById('close-widget-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        this.destroy();
        StorageManager.saveSettings({ widgetEnabled: false });
      });
    }

    // 4. Reset simulation
    const resetSimulationBtn = this.shadowRoot.getElementById('reset-simulation-btn');
    if (resetSimulationBtn) {
      resetSimulationBtn.addEventListener('click', () => {
        const event = new CustomEvent('keka-reset-simulation', { bubbles: true, composed: true });
        this.widgetEl.dispatchEvent(event);
      });
    }
  }
}
