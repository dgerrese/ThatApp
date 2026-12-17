import { alertFor } from "./alert.ts";
import { paintAvatar } from "./avatar.ts";
import type { DetailsLayout } from "./details-layout.ts";
import { iconMarkup } from "./icons.ts";
import { paintInstanceDot } from "./instance-hue.ts";
import type { DetailsTicket, IssueDetails } from "./types.ts";

export type DetailsState =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "loaded"; details: IssueDetails; description: DocumentFragment };

// open:flex, never a bare flex: a dialog given display:flex shows while closed.
const DIALOG =
  "bg-raised text-ink leading-normal shadow-dialog border-edge rounded-md border m-auto open:flex flex-col p-0 " +
  "max-h-[calc(100dvh-64px)] max-w-[calc(100vw-2rem)]";
const WIDTH: Record<DetailsLayout, string> = { above: "w-[680px]", beside: "w-[920px]" };
const ICON_BUTTON =
  "text-ink-muted hover:text-ink focus-visible:text-ink hover:bg-hover focus-visible:bg-hover " +
  "flex size-[34px] shrink-0 cursor-pointer items-center justify-center rounded-sm";
const LABEL = "text-[11.5px] font-bold tracking-[0.14em] uppercase text-ink-muted";
const SCROLL = "overflow-y-auto px-5 pt-1 pb-[18px]";

let nextId = 0;

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);

  return node;
}

function paintHeader(
  head: HTMLElement,
  t: DetailsTicket,
  details: IssueDetails | null,
  onClose: () => void,
): void {
  head.className = "px-5 pt-4 pb-[14px] border-b border-edge";

  const idRow = el(
    "div",
    "flex items-center gap-2 text-[12px] font-bold tracking-[0.16em] uppercase text-ink-muted",
  );
  if (t.instanceColourSlot !== undefined) {
    const dot = document.createElement("i");
    paintInstanceDot(dot, t.instanceColourSlot, t.instanceColourHue, t.instanceName);
    idRow.append(dot);
  }
  const separator = el("span", "shrink-0 text-[13px] leading-none", "·");
  separator.setAttribute("aria-hidden", "true");
  idRow.append(
    el("span", "", t.instanceName),
    separator,
    el("span", "font-mono text-[13px] tracking-normal normal-case text-ink", t.issueKey),
    el("span", "flex-1"),
  );

  if (details !== null && details.url !== "") {
    const link = el(
      "a",
      "inline-flex items-center gap-1.5 text-primary text-[13px] tracking-normal normal-case mr-1.5 hover:underline",
      "Open in Jira",
    );
    link.setAttribute("href", details.url);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener");
    link.insertAdjacentHTML("beforeend", iconMarkup("external", 14));
    idRow.append(link);
  }

  const close = el("button", ICON_BUTTON);
  close.setAttribute("type", "button");
  close.setAttribute("aria-label", "Close");
  close.setAttribute("autofocus", "");
  close.innerHTML = iconMarkup("close");
  close.addEventListener("click", onClose);
  idRow.append(close);

  head.replaceChildren(idRow);
  const summary = details?.summary || t.summary;
  if (summary) {
    head.append(el("h2", "mt-2 text-[18px] font-bold tracking-[-0.02em] text-ink", summary));
  }
}

function field(label: string, ...value: (Node | string)[]): HTMLElement {
  return el(
    "div",
    "",
    el("dt", `${LABEL} mb-1`, label),
    el("dd", "text-[14px] text-ink", ...value),
  );
}

function reporterOf(details: IssueDetails): Node | string {
  const reporter = details.reporter;
  if (reporter === null) return "—";
  const person = el("span", "inline-flex items-center gap-2 whitespace-nowrap");
  if (reporter.accountId !== "") {
    const avatar = document.createElement("span");
    paintAvatar(avatar, reporter.accountId, reporter.displayName);
    person.append(avatar);
  }
  person.append(reporter.displayName);

  return person;
}

function toggleFor(layout: DetailsLayout, toggle: () => void): [HTMLElement, HTMLElement] {
  const words = layout === "above" ? "show details beside" : "show details above";
  const id = `details-layout-${nextId++}`;
  const button = el("button", `${ICON_BUTTON} -mr-2`);
  button.id = id;
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", words);
  button.innerHTML = iconMarkup(layout === "above" ? "layout-beside" : "layout-above");
  button.addEventListener("click", toggle);
  const tooltip = el("that-tooltip", "", words);
  tooltip.setAttribute("for", id);
  tooltip.setAttribute("anchor", "end");
  tooltip.setAttribute("below", "");

  return [button, tooltip];
}

/** One built description per fragment: a repaint moves it, so its images are not loaded again. */
const built = new WeakMap<DocumentFragment, HTMLElement>();

function descriptionSection(description: DocumentFragment): HTMLElement {
  let rich = built.get(description);
  if (rich === undefined) {
    const empty = !description.textContent?.trim() && description.querySelector("img") === null;
    rich = empty
      ? el("div", "text-sm text-ink-muted", "No description.")
      : el("div", "that-rich", description);
    built.set(description, rich);
  }

  return el("section", "pt-4", el("h3", `${LABEL} mb-2`, "Description"), rich);
}

/** Returns the that-estimate host and the layout toggle once the details have landed. */
function paintBody(
  dialog: HTMLDialogElement,
  state: DetailsState,
  layout: DetailsLayout,
  on: { retry(): void; toggle(): void },
  comments: HTMLElement | null = null,
): { host: HTMLElement | null; toggle: HTMLElement | null } {
  dialog.className = `${DIALOG} ${WIDTH[layout]}`;
  dialog.dataset["layout"] = layout;
  const old = dialog.querySelector(":scope > [data-details-body]");

  let body: HTMLElement;
  let host: HTMLElement | null = null;
  let toggleButton: HTMLElement | null = null;
  if (state.kind === "loading") {
    body = el("div", SCROLL, el("p", "text-sm text-ink-muted pt-4", "Loading…"));
  } else if (state.kind === "failed") {
    const retry = document.createElement("that-button");
    retry.setAttribute("label", "Retry");
    retry.setAttribute("variant", "secondary");
    retry.classList.add("mt-3", "block");
    retry.addEventListener("click", on.retry);
    body = el("div", `${SCROLL} pt-4`, alertFor("error", state.message), retry);
  } else {
    host = document.createElement("that-estimate");
    host.classList.add("min-w-[200px]");
    const fields = [
      field("Status", el("span", "that-status-chip", state.details.status)),
      field("Reporter", reporterOf(state.details)),
      field("Priority", state.details.priority || "—"),
      field("Estimate", host),
    ];
    const toggle = toggleFor(layout, on.toggle);
    toggleButton = toggle[0];
    const description = descriptionSection(state.description);
    const extra = comments === null ? [] : [comments];
    if (layout === "above") {
      const list = el("dl", "contents", ...fields);
      const row = el(
        "div",
        "grid grid-cols-[auto_auto_auto_1fr_auto] gap-[18px] py-[14px] border-b border-edge items-start",
        list,
        el("div", "flex justify-end items-start", ...toggle),
      );
      body = el("div", SCROLL, row, description, ...extra);
    } else {
      const stack = el(
        "div",
        "relative",
        el("dl", "flex flex-col gap-4", ...fields),
        el("div", "absolute -top-1.5 -right-2", ...toggle),
      );
      body = el(
        "div",
        "grid grid-cols-[1fr_260px] min-h-0 overflow-hidden",
        el("div", SCROLL, description, ...extra),
        el("aside", "border-l border-edge px-[18px] py-4 overflow-y-auto", stack),
      );
    }
  }

  body.dataset["detailsBody"] = "";
  if (old === null) dialog.append(body);
  else old.replaceWith(body);

  return { host, toggle: toggleButton };
}

export { paintBody, paintHeader };
