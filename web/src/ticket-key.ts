import type { DetailsTicket } from "./types.ts";

export function markDetailsKey(el: HTMLElement, t: DetailsTicket): void {
  el.dataset["detailsInstance"] = String(t.instanceId);
  el.dataset["detailsKey"] = t.issueKey;
  el.dataset["detailsInstanceName"] = t.instanceName;
  if (t.instanceColourSlot !== undefined)
    el.dataset["detailsColourSlot"] = String(t.instanceColourSlot);
  if (t.instanceColourHue !== undefined)
    el.dataset["detailsColourHue"] = String(t.instanceColourHue);
  if (t.summary !== undefined) el.dataset["detailsSummary"] = t.summary;
  if (el.tagName !== "A") {
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
  }
}

export function detailsTicketOf(el: Element): DetailsTicket | null {
  if (!(el instanceof HTMLElement)) return null;
  const d = el.dataset;
  const instanceId = Number(d["detailsInstance"]);
  const issueKey = d["detailsKey"];
  if (!Number.isInteger(instanceId) || issueKey === undefined || issueKey === "") return null;
  const t: DetailsTicket = {
    instanceId,
    issueKey,
    instanceName: d["detailsInstanceName"] ?? "",
  };
  if (d["detailsColourSlot"] !== undefined) t.instanceColourSlot = Number(d["detailsColourSlot"]);
  if (d["detailsColourHue"] !== undefined) t.instanceColourHue = Number(d["detailsColourHue"]);
  if (d["detailsSummary"] !== undefined) t.summary = d["detailsSummary"];

  return t;
}

export function isPlainClick(e: MouseEvent): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
}

const listening = new WeakSet<Document>();

/** The listeners cannot be removed, so a second call for the same document is ignored. */
export function listenForDetailsKeys(
  root: Document,
  open: (t: DetailsTicket, opener: HTMLElement) => void,
): void {
  if (listening.has(root)) return;
  listening.add(root);
  const markedBy = (e: Event): { el: HTMLElement; t: DetailsTicket } | null => {
    const el = e.target instanceof Element ? e.target.closest("[data-details-key]") : null;
    const t = el === null ? null : detailsTicketOf(el);

    return el instanceof HTMLElement && t !== null ? { el, t } : null;
  };

  root.addEventListener("click", (e) => {
    const hit = markedBy(e);
    if (hit === null || !isPlainClick(e)) return;
    e.preventDefault();
    open(hit.t, hit.el);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const hit = markedBy(e);
    // An anchor already turns Enter into a click.
    if (hit === null || hit.el.tagName === "A") return;
    e.preventDefault();
    open(hit.t, hit.el);
  });
}
