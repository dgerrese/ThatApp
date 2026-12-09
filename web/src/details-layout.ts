export type DetailsLayout = "above" | "beside";

const STORAGE_KEY = "ticket-details-layout";

/** "above" for a value that is absent, unrecognised or unreadable. */
export function detailsLayout(): DetailsLayout {
  try {
    return localStorage.getItem(STORAGE_KEY) === "beside" ? "beside" : "above";
  } catch {
    return "above";
  }
}

export function setDetailsLayout(layout: DetailsLayout): void {
  try {
    localStorage.setItem(STORAGE_KEY, layout);
  } catch {
    // The modal already shows the choice; all that is lost is persistence.
  }
}
