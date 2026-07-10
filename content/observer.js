/**
 * Observes DOM mutations on Keka Attendance pages.
 * Handles SPA page transitions, reloads, and AJAX updates smoothly.
 */
export class KekaObserver {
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

      // Filter mutations to ignore changes inside our own widget root to prevent infinite loops!
      let meaningfulChange = false;
      for (const mutation of mutations) {
        // Skip changes inside the extension's root container
        const isFromWidget = mutation.target && (
          mutation.target.id === 'keka-leave-calculator-root' || 
          mutation.target.closest('#keka-leave-calculator-root')
        );
        
        if (!isFromWidget) {
          meaningfulChange = true;
          break;
        }
      }

      if (meaningfulChange) {
        this.triggerCallback();
      }
    });

    // Observe the entire document body for structure changes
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
    }, 500); // Debounce scans to save performance and CPU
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
}
