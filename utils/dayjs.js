// Day.js ES Module Bridge
// Since Chrome extensions load libraries globally in content scripts,
// this module provides a clean ES Module interface to the global dayjs instance.

const dayjs = window.dayjs;

if (dayjs) {
  if (window.dayjs_plugin_customParseFormat) {
    dayjs.extend(window.dayjs_plugin_customParseFormat);
  }
  if (window.dayjs_plugin_duration) {
    dayjs.extend(window.dayjs_plugin_duration);
  }
}

export default dayjs;
