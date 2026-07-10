/**
 * Default configurations for the Keka Leave Calculator extension.
 */
export const DEFAULT_SETTINGS = {
  weeklyHours: 45,
  minimumPercentage: 98.51,
  lunchBreakMinutes: 0, // optional additional lunch break adjustment
  calculationMode: 'gross', // 'gross' | 'effective'
  notificationsEnabled: true,
  widgetEnabled: true,
  widgetPosition: { x: 20, y: 80 }, // default offset from top-right
  widgetCollapsed: false,
  theme: 'system', // 'light' | 'dark' | 'system'
  autoRefresh: true
};

export const STORAGE_KEYS = {
  SETTINGS: 'keka_settings',
  HISTORY: 'keka_history',
  WIDGET_STATE: 'keka_widget_state'
};

export const KEKA_DOMAINS = [
  'keka.com'
];
