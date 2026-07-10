import dayjs from './dayjs.js';

/**
 * Format minutes into a string like "36h 53m"
 * @param {number} totalMinutes 
 * @returns {string} Formatted string
 */
export const formatMinutesToHours = (totalMinutes) => {
  if (totalMinutes < 0 || isNaN(totalMinutes)) return '0h 0m';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = Math.floor(totalMinutes % 60);
  return `${hours}h ${minutes}m`;
};

/**
 * Parses a time string like "09:49 AM", "9:49:52 AM", "13:00", etc. into a Day.js object.
 * @param {string} timeStr 
 * @returns {dayjs.Dayjs|null}
 */
export const parseTime = (timeStr) => {
  if (!timeStr) return null;
  
  const cleanTime = timeStr.trim().replace(/\s+/g, ' ');
  
  // Try with seconds and AM/PM
  let parsed = dayjs(cleanTime, 'h:mm:ss A', true);
  if (!parsed.isValid()) {
    parsed = dayjs(cleanTime, 'h:mm A', true);
  }
  if (!parsed.isValid()) {
    parsed = dayjs(cleanTime, 'hh:mm A', true);
  }
  if (!parsed.isValid()) {
    parsed = dayjs(cleanTime, 'HH:mm:ss', true);
  }
  if (!parsed.isValid()) {
    parsed = dayjs(cleanTime, 'HH:mm', true);
  }
  // Try relaxed formats without spaces
  if (!parsed.isValid()) {
    parsed = dayjs(cleanTime, 'h:mm:ssA');
  }
  if (!parsed.isValid()) {
    parsed = dayjs(cleanTime, 'h:mmA');
  }
  
  return parsed.isValid() ? parsed : null;
};

/**
 * Parse a duration string like "9h 21m", "8h", "30m" into total minutes
 * @param {string} durationStr 
 * @returns {number} minutes
 */
export const parseDurationToMinutes = (durationStr) => {
  if (!durationStr) return 0;
  
  const cleanStr = durationStr.trim().toLowerCase();
  
  // Match hours and minutes (e.g., "9h 21m", "9 h 21 m", "9h", "21m")
  const hourMatch = cleanStr.match(/(\d+)\s*h/);
  const minMatch = cleanStr.match(/(\d+)\s*m/);
  
  let minutes = 0;
  if (hourMatch) {
    minutes += parseInt(hourMatch[1], 10) * 60;
  }
  if (minMatch) {
    minutes += parseInt(minMatch[1], 10);
  }
  
  // Fallback: if it's just a number like "9.5", treat as hours
  if (!hourMatch && !minMatch && !isNaN(parseFloat(cleanStr))) {
    minutes += Math.round(parseFloat(cleanStr) * 60);
  }
  
  return minutes;
};
