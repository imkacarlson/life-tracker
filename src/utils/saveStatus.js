// The words next to the page title that say whether your work is saved.
export const SAVE_STATUS = {
  SAVED: 'Saved',
  SAVING: 'Saving\u2026',
  SYNCING: 'Checking for changes\u2026',
  // Recovered from last time, but not saved to the server.
  LOCAL: 'Only saved on this device',
  // A save failed. It is kept on this device and tried again every few seconds.
  RETRYING: 'Not saved yet, still trying',
  CONFLICT: 'Changed on another device',
}

const ATTENTION = new Set([SAVE_STATUS.LOCAL, SAVE_STATUS.RETRYING, SAVE_STATUS.CONFLICT])

/** True when the status should stand out instead of sitting quietly in grey. */
export const needsAttention = (status) => ATTENTION.has(status)
