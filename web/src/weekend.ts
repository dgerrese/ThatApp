const STORAGE_KEY = "weekend";

/** True only for a stored "hidden"; absent, unrecognised or unreadable storage shows the weekend. */
export function weekendHidden(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "hidden";
  } catch {
    return false;
  }
}

export function setWeekendHidden(hidden: boolean): void {
  try {
    if (hidden) {
      localStorage.setItem(STORAGE_KEY, "hidden");
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // The choice still applies for this page; all that is lost is persistence.
  }
}
