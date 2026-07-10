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
    const { weeklyHours = 45, minimumPercentage = 98.51, calculationMode = 'gross', lunchBreakMinutes = 0 } = settings;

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
    const isEffective = calculationMode === 'effective';
    const previousCompletedMinutes = grossHoursList
      .filter(entry => !isTodayEntry(entry))
      .reduce((sum, entry) => {
        const dailyMinutes = isEffective
          ? (entry.effectiveMinutes !== undefined ? entry.effectiveMinutes : entry.minutes)
          : (entry.grossMinutes !== undefined ? entry.grossMinutes : entry.minutes);
        return sum + dailyMinutes;
      }, 0);

    // 4. Calculate Today's worked minutes so far
    let todayWorkedMinutes = 0;
    let parsedLoginTime = null;
    let activeSessionCheckIn = null;
    let completedSessionsSum = 0;

    const sessions = parsedData.sessions || [];

    if (sessions.length > 0) {
      // Calculate total completed minutes of all closed sessions today
      sessions.forEach(session => {
        if (!session.isOngoing && session.checkIn && session.checkOut) {
          const inTime = parseTime(session.checkIn);
          const outTime = parseTime(session.checkOut);
          if (inTime && outTime) {
            completedSessionsSum += outTime.diff(inTime, 'minute');
          }
        } else if (session.isOngoing && session.checkIn) {
          activeSessionCheckIn = parseTime(session.checkIn);
        }
      });

      // If we have an active ongoing session:
      if (activeSessionCheckIn) {
        const firstSession = sessions[0];
        parsedLoginTime = parseTime(firstSession.checkIn);
        if (parsedLoginTime) {
          parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
        }
        
        // Active check-in time converted to today's date
        const activeCheckInToday = now.hour(activeSessionCheckIn.hour()).minute(activeSessionCheckIn.minute()).second(activeSessionCheckIn.second());
        const elapsedInActive = Math.max(0, now.diff(activeCheckInToday, 'minute'));
        todayWorkedMinutes = completedSessionsSum + elapsedInActive;
      } else {
        // No ongoing session (e.g. checked out already)
        todayWorkedMinutes = completedSessionsSum;
        if (sessions.length > 0) {
          parsedLoginTime = parseTime(sessions[0].checkIn);
          if (parsedLoginTime) {
            parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
          }
        }
      }
    } else if (loginTime) {
      // Fallback to single login time strategy
      parsedLoginTime = parseTime(loginTime);
      if (parsedLoginTime) {
        parsedLoginTime = now.hour(parsedLoginTime.hour()).minute(parsedLoginTime.minute()).second(parsedLoginTime.second());
        const diffMinutes = now.diff(parsedLoginTime, 'minute');
        const todayGrossMinutes = Math.max(0, diffMinutes);
        
        if (isEffective) {
          todayWorkedMinutes = Math.max(0, todayGrossMinutes - lunchBreakMinutes);
        } else {
          todayWorkedMinutes = todayGrossMinutes;
        }
      }
    }

    // If today's login is not available (e.g., they haven't logged in yet, or it's a weekend),
    // check if there is today's entry in the parsed table list that has completed hours (e.g. historical view).
    if (todayWorkedMinutes === 0) {
      const todayEntry = grossHoursList.find(entry => isTodayEntry(entry));
      if (todayEntry) {
        todayWorkedMinutes = isEffective
          ? (todayEntry.effectiveMinutes !== undefined ? todayEntry.effectiveMinutes : todayEntry.minutes)
          : (todayEntry.grossMinutes !== undefined ? todayEntry.grossMinutes : todayEntry.minutes);
      }
    }

    // 5. Total Completed Minutes (Previous + Today)
    const completedMinutes = previousCompletedMinutes + todayWorkedMinutes;

    // 6. Remaining Minutes (Weekly Target - Completed So Far)
    let remainingMinutes = requiredMinutes - completedMinutes;
    if (remainingMinutes < 0) remainingMinutes = 0;

    // 7. Calculate Earliest Logout Time Today
    let dailyLeaveTimeFormatted = 'N/A';
    let dailyLeaveTimeDayjs = null;
    let weeklyLeaveTimeFormatted = 'N/A';
    let weeklyLeaveTimeDayjs = null;

    if (parsedLoginTime) {
      // A. Daily Logout Time Target (strictly 100% of daily hours)
      const dailyRequiredMinutes = (weeklyHours * 60 / 5);
      
      if (sessions.length > 0) {
        if (isEffective) {
          const remainingEffectiveNeeded = Math.max(0, dailyRequiredMinutes - completedSessionsSum);
          const baseTime = activeSessionCheckIn 
            ? now.hour(activeSessionCheckIn.hour()).minute(activeSessionCheckIn.minute()).second(activeSessionCheckIn.second())
            : now;
          const needsBreakOffset = sessions.length <= 1;
          if (needsBreakOffset) {
            dailyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, 'minute').add(lunchBreakMinutes, 'minute');
          } else {
            dailyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, 'minute');
          }
        } else {
          const firstCheckIn = parseTime(sessions[0].checkIn);
          if (firstCheckIn) {
            const firstCheckInToday = now.hour(firstCheckIn.hour()).minute(firstCheckIn.minute()).second(firstCheckIn.second());
            dailyLeaveTimeDayjs = firstCheckInToday.add(dailyRequiredMinutes, 'minute');
          }
        }
      } else {
        if (isEffective) {
          dailyLeaveTimeDayjs = parsedLoginTime.add(dailyRequiredMinutes, 'minute').add(lunchBreakMinutes, 'minute');
        } else {
          dailyLeaveTimeDayjs = parsedLoginTime.add(dailyRequiredMinutes, 'minute');
        }
      }

      if (dailyLeaveTimeDayjs) {
        dailyLeaveTimeDayjs = dailyLeaveTimeDayjs.add(2, 'minute');
        dailyLeaveTimeFormatted = dailyLeaveTimeDayjs.format('h:mm A');
      }

      // B. Weekly Logout Time Target
      const remainingWeeklyToday = requiredMinutes - previousCompletedMinutes;
      if (remainingWeeklyToday > 0) {
        if (sessions.length > 0) {
          if (isEffective) {
            const remainingEffectiveNeeded = Math.max(0, remainingWeeklyToday - completedSessionsSum);
            const baseTime = activeSessionCheckIn 
              ? now.hour(activeSessionCheckIn.hour()).minute(activeSessionCheckIn.minute()).second(activeSessionCheckIn.second())
              : now;
            const needsBreakOffset = sessions.length <= 1;
            if (needsBreakOffset) {
              weeklyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, 'minute').add(lunchBreakMinutes, 'minute');
            } else {
              weeklyLeaveTimeDayjs = baseTime.add(remainingEffectiveNeeded, 'minute');
            }
          } else {
            const firstCheckIn = parseTime(sessions[0].checkIn);
            if (firstCheckIn) {
              const firstCheckInToday = now.hour(firstCheckIn.hour()).minute(firstCheckIn.minute()).second(firstCheckIn.second());
              weeklyLeaveTimeDayjs = firstCheckInToday.add(remainingWeeklyToday, 'minute');
            }
          }
        } else {
          if (isEffective) {
            weeklyLeaveTimeDayjs = parsedLoginTime.add(remainingWeeklyToday, 'minute').add(lunchBreakMinutes, 'minute');
          } else {
            weeklyLeaveTimeDayjs = parsedLoginTime.add(remainingWeeklyToday, 'minute');
          }
        }

        if (weeklyLeaveTimeDayjs) {
          weeklyLeaveTimeDayjs = weeklyLeaveTimeDayjs.add(2, 'minute');
          weeklyLeaveTimeFormatted = weeklyLeaveTimeDayjs.format('h:mm A');
        }
      } else {
        weeklyLeaveTimeFormatted = 'Already Met';
      }
    }

    return {
      requiredMinutes: Math.round(requiredMinutes),
      completedMinutes: Math.round(completedMinutes),
      remainingMinutes: Math.round(remainingMinutes),
      previousCompletedMinutes: Math.round(previousCompletedMinutes),
      todayWorkedMinutes: Math.round(todayWorkedMinutes),
      loginTimeFormatted: parsedLoginTime ? parsedLoginTime.format('hh:mm A') : 'N/A',
      leaveTimeFormatted: dailyLeaveTimeFormatted,
      dailyLeaveTimeFormatted,
      weeklyLeaveTimeFormatted,
      isTargetMet: remainingMinutes <= 0,
      isWeeklyTargetMet: remainingMinutes <= 0,
      leaveTimeDayjs: dailyLeaveTimeDayjs,
      rawLoginTime: loginTime,
      weeklyHours
    };
  }
}
