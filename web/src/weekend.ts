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
    // Without storage the press has no effect: the view re-reads storage, so the weekend stays shown.
  }
}
