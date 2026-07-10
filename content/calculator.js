import dayjs from '../utils/dayjs.js';
import { formatMinutesToHours, parseTime } from '../utils/helpers.js';

/**
 * Performs attendance and logout calculations.
 */
export class KekaCalculator {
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

    // 1. Calculate Required Weekly Minutes
    const requiredMinutes = (weeklyHours * 60) * (minimumPercentage / 100);

    // 2. Identify Today's Date Info
    const now = overrideCurrentTime || dayjs();
    const todayName = now.format('dddd').toLowerCase(); // e.g. "thursday"
    const todayNameShort = now.format('ddd').toLowerCase(); // e.g. "thu"
    const todayDateStr = now.format('D MMM').toLowerCase(); // e.g. "10 jul"
    const todayDateStrAlt = now.format('MMM D').toLowerCase(); // e.g. "jul 10"

    // Helper to check if a log entry represents today
    const isTodayEntry = (entry) => {
      if (!entry || !entry.date) return false;
      const dateLower = entry.date.toLowerCase();
      return entry.isOngoing ||
             dateLower.includes(todayName) || 
             dateLower.includes(todayNameShort) || 
             dateLower.includes(todayDateStr) || 
             dateLower.includes(todayDateStrAlt) ||
             dateLower.includes('today');
    };

    // 3. Sum up Completed Minutes for PREVIOUS days
    const previousCompletedMinutes = grossHoursList
      .filter(entry => !isTodayEntry(entry))
      .reduce((sum, entry) => sum + entry.minutes, 0);

    // 4. Calculate Today's worked minutes so far
    let todayWorkedMinutes = 0;
    let parsedLoginTime = null;

    if (loginTime) {
      parsedLoginTime = parseTime(loginTime);
      if (parsedLoginTime) {
        // Set login time to today's date to calculate duration correctly
        parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
        
        // Duration in minutes since today's login
        const diffMinutes = now.diff(parsedLoginTime, 'minute');
        todayWorkedMinutes = Math.max(0, diffMinutes);
      }
    }

    // If today's login is not available (e.g., they haven't logged in yet, or it's a weekend),
    // check if there is today's entry in the parsed table list that has completed hours (e.g. historical view).
    if (todayWorkedMinutes === 0) {
      const todayEntry = grossHoursList.find(entry => isTodayEntry(entry));
      if (todayEntry) {
        todayWorkedMinutes = todayEntry.minutes;
      }
    }

    // 5. Total Completed Minutes (Previous + Today)
    const completedMinutes = previousCompletedMinutes + todayWorkedMinutes;

    // 6. Remaining Minutes (Weekly Target - Completed So Far)
    let remainingMinutes = requiredMinutes - completedMinutes;
    if (remainingMinutes < 0) remainingMinutes = 0;

    // 7. Calculate Earliest Logout Time Today
    let leaveTimeFormatted = 'N/A';
    let leaveTimeDayjs = null;

    if (parsedLoginTime) {
      // Remaining minutes to complete the target today (starting from login time)
      // Formula: Required - Previous Days Completed
      const remainingToday = requiredMinutes - previousCompletedMinutes;
      
      if (remainingToday > 0) {
        leaveTimeDayjs = parsedLoginTime.add(remainingToday, 'minute');
        leaveTimeFormatted = leaveTimeDayjs.format('h:mm A');
      } else {
        // Already met target before today!
        leaveTimeDayjs = parsedLoginTime;
        leaveTimeFormatted = parsedLoginTime.format('h:mm A');
      }
    }

    return {
      requiredMinutes: Math.round(requiredMinutes),
      completedMinutes: Math.round(completedMinutes),
      remainingMinutes: Math.round(remainingMinutes),
      previousCompletedMinutes: Math.round(previousCompletedMinutes),
      todayWorkedMinutes: Math.round(todayWorkedMinutes),
      loginTimeFormatted: parsedLoginTime ? parsedLoginTime.format('hh:mm A') : 'N/A',
      leaveTimeFormatted,
      isTargetMet: remainingMinutes <= 0,
      leaveTimeDayjs,
      rawLoginTime: loginTime
    };
  }
}
