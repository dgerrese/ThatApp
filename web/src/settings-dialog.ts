import "./components/that-alert";
import "./components/that-button";
import "./components/that-confirm";

import { alertFor, messageOf } from "./alert";
import {
  ApiError,
  createInstance,
  deleteInstance,
  listInstances,
  setInstanceOrder,
  testInstance,
  updateInstance,
} from "./api";
import { confirmDestructive } from "./components/that-confirm";
import { cutTextTooltip } from "./cut-text-tooltip";
import { announceEntriesChanged } from "./entries-changed";
import { clockTime } from "./format";
import { iconMarkup } from "./icons";
import { colourField } from "./colour-field";
import type { ColourField } from "./colour-field";
import { instanceHue, paintInstanceDot } from "./instance-hue";
import { gripButton, mountInstanceReorder } from "./instance-reorder";
import { navigate } from "./router";
import { readTimer } from "./timer-state";
import { toast } from "./toast";
import { setThemePreference, themePreference } from "./theme";
import type { IconName } from "./icons";
import type { Reorder } from "./instance-reorder";
import type { Instance } from "./types";
import type { ThemePreference } from "./theme";

interface Regions {
  errorSlot: HTMLElement;
  listSlot: HTMLElement;
  reorderLive: HTMLElement;
  reorder: Reorder | null;
  formSection: HTMLElement;
  addButton: HTMLButtonElement;
  // Numbers every list read this dialog starts, so refresh() can tell the
  // answer it is holding from one a later read has already superseded (CB#56).
  latestListRead: number;
  // Set by a save or a removal: the view beneath was drawn from the instances
  // as they were, and a removal also deleted entries the rail is counting.
  changed: boolean;
  closed: boolean;
  // What pressed open the form showing now, so closing it can hand focus back.
  formOpener: HTMLElement;
  // The list as the last read saw it: the Colour field's start hue and ticks.
  instances: Instance[];
  // Undefined until a list read lands.
  nextColourSlot: number | undefined;
  // Set by an add form opened before then: restarts its slider if still untouched.
  restartAddColour: (() => void) | null;
  // The hue the open edit form's slider shows on its row's dot (#33).
  preview: { id: number; hue: number } | null;
}

const HEADING_ID = "that-settings-heading";

/**
 * The top-layer element fills the viewport and is the scroller; the panel is an
 * ordinary child centred by its own auto margins (prototype lines 245–247).
 * Never centre it with align-items or justify-content instead: content centred
 * in a scroll container overflows both edges, and nothing can scroll to what
 * lies above the start edge, so a tall panel silently loses its top. The margin
 * is stated because Preflight's `* { margin: 0 }` beats the UA's own.
 */
const DIALOG_CLASS =
  "text-ink fixed inset-0 m-0 size-full max-h-none max-w-none overflow-y-auto border-0 " +
  "bg-scrim p-7 backdrop:bg-transparent open:flex open:flex-col";
const PANEL_CLASS =
  "bg-raised border-edge shadow-dialog m-auto w-[620px] max-w-full shrink-0 rounded-md border";
const SECTION_CLASS = "border-edge border-b px-5 py-[15px] last:border-b-0";
const SECTION_HEADING_CLASS = "text-ink-muted mb-2.5 text-xs font-bold tracking-[0.16em] uppercase";

export function showSettings(): void {
  // A second press that arrived while the first one's chunk was loading.
  if (document.getElementById(HEADING_ID)) return;

  const addButton = addInstanceButton(() => {
    showForm(regions, undefined, addButton);
  });
  const regions: Regions = {
    errorSlot: document.createElement("div"),
    listSlot: document.createElement("div"),
    reorderLive: document.createElement("p"),
    reorder: null,
    formSection: document.createElement("section"),
    addButton,
    latestListRead: 0,
    changed: false,
    closed: false,
    formOpener: addButton,
    instances: [],
    nextColourSlot: undefined,
    restartAddColour: null,
    preview: null,
  };
  regions.formSection.className = SECTION_CLASS;
  regions.formSection.hidden = true;

  regions.errorSlot.dataset["errorSlot"] = "";
  regions.errorSlot.className = "mb-2.5 empty:mb-0";

  regions.reorderLive.setAttribute("role", "status");
  regions.reorderLive.dataset["reorderLive"] = "";
  regions.reorderLive.className = "text-ink-muted mx-0.5 mt-1.5 text-sm empty:mt-0";

  const instances = section("Jira instances");
  instances.append(regions.errorSlot, regions.listSlot, regions.reorderLive, addButton);

  const appearance = section("Appearance");
  appearance.append(themeControl());

  const dialog = document.createElement("dialog");
  dialog.className = DIALOG_CLASS;
  dialog.setAttribute("aria-labelledby", HEADING_ID);

  const panel = document.createElement("div");
  panel.dataset["settingsPanel"] = "";
  panel.className = PANEL_CLASS;
  panel.append(header(dialog), instances, regions.formSection, appearance);
  dialog.append(panel);

  dialog.addEventListener("close", () => {
    dialog.remove();
    regions.closed = true;
    if (regions.changed) void redrawBeneath();
  });

  // Chromium's close watcher: once a cancel is prevented, the next close request
  // with no user activation in between closes the dialog without a cancelable
  // cancel. By then the form is already closed, and reopening it takes a click
  // or a key that counts as activation, so a second Escape still means Settings.
  dialog.addEventListener("cancel", (event) => {
    if (regions.formSection.hidden) return;
    event.preventDefault();
    hideForm(regions);
  });

  document.body.append(dialog);
  dialog.showModal();

  void refresh(regions);
}

/** A change answered after the dialog closed missed the close's redraw, so it
 *  redraws on its own. */
function markChanged(regions: Regions): void {
  regions.changed = true;
  if (regions.closed) void redrawBeneath();
}

async function redrawBeneath(): Promise<void> {
  const redrawn = navigate(window.location.pathname + window.location.search);
  announceEntriesChanged();
  // The running timer carries its instance's position too, and the rail sorts by it. A failed
  // read leaves the old one; the rail's own retry and the next tick put it right.
  void readTimer().catch(() => undefined);
  await redrawn;
  // Today's "Open Settings" is the opener the dialog hands focus back to, and
  // the redraw just replaced it, which drops focus to <body>.
  if (document.activeElement === null || document.activeElement === document.body) {
    document.getElementById("settings-cog")?.focus();
  }
}

function header(dialog: HTMLDialogElement): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "border-edge flex items-center gap-3 border-b px-5 py-3.5";

  const heading = document.createElement("h2");
  heading.id = HEADING_ID;
  heading.className = "text-xl font-bold tracking-[-0.015em]";
  heading.textContent = "Settings";

  // Chrome, not an action on data: a glyph, per the language's decision 12.
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.className =
    "text-ink-muted hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink " +
    "ml-auto flex size-[34px] shrink-0 cursor-pointer items-center justify-center rounded-sm";
  close.innerHTML = iconMarkup("close");
  close.addEventListener("click", () => {
    dialog.close();
  });

  bar.append(heading, close);

  return bar;
}

function section(heading: string): HTMLElement {
  const element = document.createElement("section");
  element.className = SECTION_CLASS;

  const title = document.createElement("h3");
  title.className = SECTION_HEADING_CLASS;
  title.textContent = heading;
  element.append(title);

  return element;
}

// regions is captured by every closure this dialog creates (button handlers,
// save()), so a read that resolves after the dialog closed writes into its own
// detached elements, never into a later dialog.
async function refresh(regions: Regions): Promise<void> {
  const thisRead = ++regions.latestListRead;
  let instances: Instance[];
  let nextColourSlot: number;
  try {
    ({ instances, nextColourSlot } = await listInstances());
  } catch (error) {
    if (thisRead !== regions.latestListRead) return;
    regions.errorSlot.replaceChildren(alertFor("error", messageOf(error)));

    return;
  }

  if (thisRead !== regions.latestListRead) return;
  regions.errorSlot.replaceChildren();
  regions.instances = instances;
  regions.nextColourSlot = nextColourSlot;
  reconcileList(regions, instances);
  regions.restartAddColour?.();
  regions.restartAddColour = null;
}

function reconcileList(regions: Regions, instances: Instance[]): void {
  const draw = (): void => {
    drawList(regions, instances);
  };
  if (regions.reorder) regions.reorder.redraw(draw);
  else draw();
}

function drawList(regions: Regions, instances: Instance[]): void {
  const slot = regions.listSlot;
  const notice = slot.querySelector("[data-empty-notice]");
  let list = slot.querySelector("ul");

  if (instances.length === 0) {
    list?.remove();
    if (!notice) {
      slot.append(emptyNotice());
    }

    return;
  }

  notice?.remove();
  if (!list) {
    list = newList();
    slot.append(list);
    regions.reorder = mountInstanceReorder(list, regions.reorderLive, {
      save: setInstanceOrder,
      saved: () => {
        regions.errorSlot.replaceChildren();
        markChanged(regions);
      },
      failed: (error) => {
        if (error instanceof ApiError && error.code === "invalid_order") {
          // An instance came or went while the order saved: show the set as it now stands.
          void refresh(regions).then(() => {
            if (regions.errorSlot.childElementCount > 0) return;
            regions.errorSlot.replaceChildren(
              alertFor(
                "error",
                "Could not save the new order: the instances changed while it saved. The list now shows them as they are.",
              ),
            );
          });
          return;
        }
        regions.errorSlot.replaceChildren(
          alertFor("error", `Could not save the new order: ${messageOf(error)}`),
        );
      },
    });
  }

  const existing = new Map<string, HTMLElement>();
  for (const row of list.querySelectorAll<HTMLElement>("li[data-instance-id]")) {
    const key = row.dataset["instanceId"];
    if (key !== undefined) {
      existing.set(key, row);
    }
  }

  // Appending a node that is already a child moves it, so this also enforces
  // the server's ordering without a separate pass.
  for (const instance of instances) {
    const key = String(instance.id);
    const row = existing.get(key);
    if (row) {
      existing.delete(key);
      patchRow(row, instance);
      list.append(row);
    } else {
      list.append(instanceRow(regions, instance));
    }
  }

  for (const stale of existing.values()) {
    stale.remove();
  }

  // One instance has nothing to be ordered against.
  for (const part of list.querySelectorAll<HTMLElement>(
    "[data-row-grip], [data-row-grip] + that-tooltip",
  )) {
    part.hidden = instances.length === 1;
  }

  // patchRow just repainted every dot from its stored instance.
  if (regions.preview) previewDot(regions)?.style.setProperty("--h", String(regions.preview.hue));
}

function previewDot(regions: Regions): HTMLElement | null {
  if (!regions.preview) return null;

  return regions.listSlot.querySelector<HTMLElement>(
    `li[data-instance-id="${String(regions.preview.id)}"] [data-row-dot]`,
  );
}

function setPreview(regions: Regions, id: number, hue: number): void {
  regions.preview = { id, hue };
  previewDot(regions)?.style.setProperty("--h", String(hue));
}

/** Repaints the previewed dot from its stored instance. A removal of the instance
 *  being edited has already redrawn the list without its row. */
function clearPreview(regions: Regions): void {
  const dot = previewDot(regions);
  const row = dot?.closest("li");
  const instance = row ? rowState.get(row)?.instance : undefined;
  if (instance && dot)
    paintInstanceDot(dot, instance.colourSlot, instance.colourHue, instance.name);
  regions.preview = null;
}

function showForm(regions: Regions, editing: Instance | undefined, opener: HTMLElement): void {
  clearPreview(regions);
  regions.formOpener = opener;
  regions.formSection.replaceChildren(instanceForm(regions, editing));
  regions.formSection.hidden = false;
  // Focusing scrolls the dialog to it, which is what the drawing's script does.
  regions.formSection.querySelector("input")?.focus();
}

function hideForm(regions: Regions): void {
  clearPreview(regions);
  // Save disables its own focused button while in flight, which drops focus to
  // <body>: that focus was the form's too.
  const hadFocus =
    regions.formSection.contains(document.activeElement) ||
    document.activeElement === document.body;
  regions.formSection.replaceChildren();
  regions.formSection.hidden = true;
  if (hadFocus) {
    const opener = regions.formOpener;
    // A row's Edit is disabled while its save is in flight, and takes no focus.
    (opener.isConnected && !opener.matches(":disabled") ? opener : regions.addButton).focus();
  }
}

function addInstanceButton(onPress: () => void): HTMLButtonElement {
  const add = document.createElement("button");
  add.type = "button";
  // Its words are its name; the label repeats them, as toolbarButton's does.
  add.setAttribute("aria-label", "Add an instance");
  // 12px of padding matches the rows' own, so the two hover boxes share a left
  // edge inside the dialog's gutter (prototype lines 262–265).
  add.className =
    "text-primary hover:bg-hover mt-1.5 inline-flex cursor-pointer items-center gap-3 " +
    "rounded-sm px-3 py-2.5 text-base font-bold";
  add.innerHTML = iconMarkup("plus", 17);
  add.append("Add an instance");
  add.addEventListener("click", onPress);

  return add;
}

function newList(): HTMLUListElement {
  return document.createElement("ul");
}

function emptyNotice(): HTMLElement {
  const empty = document.createElement("p");
  empty.dataset["emptyNotice"] = "";
  empty.className = "text-sm text-ink-muted";
  empty.textContent = "No instances yet. Add one below.";

  return empty;
}

// Handlers close over this per-row state rather than the instance parameter
// instanceRow was called with, so a row reused by reconcileList reads the
// current instance on click instead of the one it happened to be built from.
// Keyed by the row element (not module-level) so it is collected with the row.
const rowState = new WeakMap<HTMLElement, { instance: Instance }>();

// A second Edit on an instance whose save has not answered would open on
// pre-save values and overwrite that save (CB#200).
const savingIds = new Set<number>();

// Queries the live document: a save outlives the dialog that started it, and
// its finally must reach the row a reopened dialog shows, not its own detached one.
function setRowEditDisabled(instanceId: number, disabled: boolean): void {
  document
    .querySelector(`li[data-instance-id="${String(instanceId)}"] [data-row-action="edit"]`)
    ?.toggleAttribute("disabled", disabled);
}

/**
 * What the last connection test said, per instance id, for the life of the
 * page: closing Settings keeps it, a reload forgets it, and nothing stores it —
 * a stored verdict is a claim about credentials that can be revoked outside
 * this app (CB#89).
 */
type Verdict = { ok: boolean; at: Date };
const verdicts = new Map<number, Verdict>();
// The test each instance is waiting on, which is what paints Testing…. Forgetting
// a verdict drops its entry, so an answer arriving after a save or a removal is
// discarded rather than written back — onto a changed token, or onto whichever
// instance is given the freed id.
const pendingTests = new Map<number, symbol>();

const HEALTH_CLASS = "inline-flex shrink-0 items-center gap-1.5 text-sm";

/** The prototype's `.iconbtn` in `ul.inst` (lines 141–161): the wash on hover
 *  and focus, and the primary on hover — the failed tone, for remove. */
const ROW_BUTTON_CLASS =
  "text-ink-muted hover:bg-hover focus-visible:bg-hover focus-visible:text-ink -mr-2 flex " +
  "size-[34px] shrink-0 cursor-pointer items-center justify-center rounded-sm " +
  "disabled:cursor-default disabled:opacity-60";

const ROW_ACTIONS = {
  test: { icon: "plug", verb: "Test", words: "test connection", hover: "hover:text-primary" },
  edit: { icon: "edit", verb: "Edit", words: "edit instance", hover: "hover:text-primary" },
  remove: { icon: "trash", verb: "Remove", words: "remove instance", hover: "hover:text-failed" },
} as const satisfies Record<string, { icon: IconName; verb: string; words: string; hover: string }>;

type RowAction = keyof typeof ROW_ACTIONS;

function instanceRow(regions: Regions, instance: Instance): HTMLElement {
  const row = document.createElement("li");
  row.className = "bg-surface mb-[7px] rounded-sm px-3 py-2.5";
  row.dataset["instanceId"] = String(instance.id);

  const state = { instance };
  rowState.set(row, state);

  const line = document.createElement("div");
  line.className = "flex items-center gap-3";

  // 8px is this row's own drawn size (prototype line 464). .that-dot's 7px is
  // unlayered CSS, which no utility can override; an inline style can.
  const dot = document.createElement("span");
  dot.dataset["rowDot"] = "";
  dot.style.width = "8px";
  dot.style.height = "8px";

  const identity = document.createElement("div");
  identity.className = "flex min-w-0 flex-1 flex-col gap-0.5";
  const name = document.createElement("span");
  name.dataset["rowName"] = "";
  name.className = "text-ink text-lg font-medium";
  const host = document.createElement("span");
  host.dataset["rowHost"] = "";
  host.id = `that-instance-host-${String(instance.id)}`;
  // Its own Tab stop, cut or not (CB#236); `when-cut` keeps the tooltip shut otherwise.
  host.tabIndex = 0;
  host.className = "text-ink-muted truncate font-mono text-sm";
  identity.append(name, host, cutTextTooltip(host.id, hostLine(instance)));

  const health = document.createElement("span");
  health.dataset["rowHealth"] = "";
  health.setAttribute("aria-live", "polite");

  const actions = document.createElement("div");
  actions.className = "flex shrink-0 gap-1";
  const [test, testTip] = rowButton("test", instance.id);
  const [edit, editTip] = rowButton("edit", instance.id);
  const [remove, removeTip] = rowButton("remove", instance.id);
  actions.append(test, testTip, edit, editTip, remove, removeTip);

  const [grip, gripTip] = gripButton(instance.id);
  line.append(grip, gripTip, dot, identity, health, actions);
  row.append(line);

  test.addEventListener("click", () => {
    void runConnectionTest(state.instance);
  });
  edit.addEventListener("click", () => {
    showForm(regions, state.instance, edit);
  });
  remove.addEventListener("click", () => {
    void removeInstance(regions, state.instance, remove);
  });

  patchRow(row, instance);
  paintVerdict(row, instance.id);

  return row;
}

function rowButton(action: RowAction, instanceId: number): [HTMLButtonElement, HTMLElement] {
  const { icon, verb, words, hover } = ROW_ACTIONS[action];

  const button = document.createElement("button");
  button.type = "button";
  button.id = `that-instance-${action}-${String(instanceId)}`;
  button.dataset["rowAction"] = action;
  // patchRow names the instance, and renames it after an edit.
  button.setAttribute("aria-label", verb);
  button.className = `${ROW_BUTTON_CLASS} ${hover}`;
  button.innerHTML = iconMarkup(icon, 17);

  const tooltip = document.createElement("that-tooltip");
  tooltip.setAttribute("for", button.id);
  tooltip.setAttribute("anchor", "end");
  tooltip.textContent = words;

  return [button, tooltip];
}

function patchRow(row: HTMLElement, instance: Instance): void {
  const state = rowState.get(row);
  if (state) {
    state.instance = instance;
  }

  const dot = row.querySelector<HTMLElement>("[data-row-dot]");
  if (dot) {
    paintInstanceDot(dot, instance.colourSlot, instance.colourHue, instance.name);
  }
  const name = row.querySelector<HTMLElement>("[data-row-name]");
  if (name) {
    name.textContent = instance.name;
  }
  const host = row.querySelector<HTMLElement>("[data-row-host]");
  if (host) {
    host.textContent = hostLine(instance);
    const hostTip = host.nextElementSibling;
    if (hostTip) hostTip.textContent = hostLine(instance);
  }
  row.querySelector("[data-row-grip]")?.setAttribute("aria-label", `Move ${instance.name}`);
  for (const button of row.querySelectorAll<HTMLElement>("[data-row-action]")) {
    const action = button.dataset["rowAction"];
    if (action === "test" || action === "edit" || action === "remove") {
      button.setAttribute("aria-label", `${ROW_ACTIONS[action].verb} ${instance.name}`);
    }
    if (action === "edit") {
      button.toggleAttribute("disabled", savingIds.has(instance.id));
    }
  }

  // A migrated row that held a gateway URL: REST calls still work, but CB#5 has no
  // URL to link an issue to until the user supplies one. Re-evaluated on every
  // patch, since editing can add or remove the site URL without a page reload.
  const warning = row.querySelector<HTMLElement>("[data-site-url-warning]");
  if (instance.siteUrl === "") {
    if (!warning) {
      const alert = alertFor(
        "warning",
        "This instance has no site URL, so issue links are unavailable. Edit it to add one.",
      );
      alert.dataset["siteUrlWarning"] = "";
      row.append(alert);
    }
  } else {
    warning?.remove();
  }
}

/** The health slot's four states (CB#301). The test writes nothing else, so the
 *  row never changes height. */
function paintVerdict(row: HTMLElement, instanceId: number): void {
  const health = row.querySelector<HTMLElement>("[data-row-health]");
  const test = row.querySelector<HTMLButtonElement>('[data-row-action="test"]');
  if (!health || !test) return;

  const testing = pendingTests.has(instanceId);
  const verdict = verdicts.get(instanceId);
  test.disabled = testing;
  if (testing || !verdict) {
    health.className = `${HEALTH_CLASS} text-ink-muted`;
    health.textContent = testing ? "Testing…" : "Not tested";

    return;
  }

  health.className = `${HEALTH_CLASS} ${verdict.ok ? "text-running" : "text-failed"}`;
  // No aria-label: the mark is decoration beside the words that name the state.
  health.innerHTML = iconMarkup(verdict.ok ? "check" : "failed", 15);
  health.append(`${verdict.ok ? "Connected" : "Not connected"} · ${clockTime(verdict.at)}`);
}

// Settings may have been closed and reopened since the row was built, which
// built a new one; a closed dialog has none.
function paintLiveVerdict(instanceId: number): void {
  const live = document.querySelector<HTMLElement>(`li[data-instance-id="${instanceId}"]`);
  if (live) {
    paintVerdict(live, instanceId);
  }
}

/** The drawing's `.ihost`. A migrated instance has no site URL and so no host;
 *  the warning beneath its row says why. */
function hostLine(instance: Instance): string {
  if (instance.siteUrl === "") return instance.email;

  let host: string;
  try {
    host = new URL(instance.siteUrl).host;
  } catch {
    host = instance.siteUrl;
  }

  return `${host} · ${instance.email}`;
}

// A saved token is never echoed back by the API, so a token-only edit is
// invisible to any comparison of the reconciled Instance — patchRow cannot see
// it. Forgetting here, scoped to the one instance just saved, reaches that case
// and never touches a sibling row's own test in flight.
function forgetVerdict(instanceId: number): void {
  verdicts.delete(instanceId);
  pendingTests.delete(instanceId);
  paintLiveVerdict(instanceId);
}

async function runConnectionTest(instance: Instance): Promise<void> {
  const pending = Symbol();
  pendingTests.set(instance.id, pending);
  paintLiveVerdict(instance.id);

  let failure: string | undefined;
  try {
    await testInstance(instance.id);
  } catch (error) {
    failure = messageOf(error);
  }

  if (pendingTests.get(instance.id) !== pending) return;
  pendingTests.delete(instance.id);
  verdicts.set(instance.id, { ok: failure === undefined, at: new Date() });
  paintLiveVerdict(instance.id);
  if (failure !== undefined) {
    toast("error", `Could not connect to ${instance.name}: ${failure}`);
  }
}

async function removeInstance(
  regions: Regions,
  instance: Instance,
  trigger: HTMLButtonElement,
): Promise<void> {
  const confirmed = await confirmDestructive({
    heading: `Remove ${instance.name}?`,
    body: "Its pinned issues and any time logged against it are deleted too. This cannot be undone.",
    confirmLabel: "Remove instance",
  });
  if (!confirmed) return;

  trigger.disabled = true;

  try {
    await deleteInstance(instance.id);
    markChanged(regions);
    // SQLite gives a freed id to the next instance created (no AUTOINCREMENT).
    forgetVerdict(instance.id);
    await refresh(regions);

    // The list persists beside the form now, so Remove is reachable while that
    // same instance is being edited. Left alone, the form would still read
    // "Edit <name>" and PATCH an id SQLite is free to hand to whatever
    // instance is created next (no AUTOINCREMENT on instances.id).
    if (regions.formSection.querySelector(`[data-editing-id="${instance.id}"]`)) {
      hideForm(regions);
    }
    refocusAfterRemoval(regions);
  } catch (error) {
    toast("error", messageOf(error));
    trigger.disabled = false;
  }
}

/**
 * `refresh()` above just rebuilt the list, which for a Remove press deletes
 * the very row — and its own Remove button — the keyboard is still on. The
 * browser resolves a focused element vanishing by dropping focus to <body>,
 * which is reachable but announces nothing; this sends it on to the next
 * thing worth pressing instead — another instance's own first control, or
 * Add an instance once none is left. A no-op whenever focus is
 * anywhere else, so it never steals it from something the confirm dialog's
 * own close (or a later click) already put it on.
 */
function refocusAfterRemoval(regions: Regions): void {
  if (document.activeElement !== document.body) return;

  (regions.listSlot.querySelector<HTMLElement>("[data-row-action]") ?? regions.addButton).focus();
}

function instanceForm(regions: Regions, editing: Instance | undefined): HTMLElement {
  const holder = document.createElement("div");
  holder.dataset["instanceForm"] = "";
  if (editing) {
    holder.dataset["editingId"] = String(editing.id);
  }

  const heading = document.createElement("h3");
  heading.className = SECTION_HEADING_CLASS;
  heading.textContent = editing ? `Edit ${editing.name}` : "Add an instance";

  const form = document.createElement("form");
  form.noValidate = true;

  // align-items: end — every input sits at the bottom of its row, so a longer
  // helper lifts its own label rather than pushing its input out of line.
  const fields = document.createElement("div");
  fields.className = "grid grid-cols-2 items-end gap-3.5";

  const name = field({
    name: "name",
    label: "Name",
    type: "text",
    mono: false,
    value: editing?.name ?? "",
    placeholder: "Ridgeline",
  });
  const siteUrl = field({
    name: "siteUrl",
    label: "Site URL",
    type: "url",
    mono: true,
    value: editing?.siteUrl ?? "",
    placeholder: "https://…atlassian.net",
  });
  const email = field({
    name: "email",
    label: "Account email",
    type: "email",
    mono: false,
    value: editing?.email ?? "",
    placeholder: "you@example.com",
  });
  const token = field({
    name: "token",
    label: "API token",
    type: "password",
    mono: true,
    value: "",
    placeholder: "••••••••••••",
    help: editing
      ? "Leave blank to keep the stored one"
      : "Stored encrypted. It is never shown again.",
  });
  fields.append(name.wrapper, siteUrl.wrapper, email.wrapper, token.wrapper);

  const note = tokenNote();
  note.classList.add("mt-3");

  const newColour = (): ColourField =>
    colourField(
      editing
        ? instanceHue(editing.colourSlot, editing.colourHue)
        : instanceHue(regions.nextColourSlot ?? 0, undefined),
      regions.instances
        .filter((other) => other.id !== editing?.id)
        .map((other) => ({
          name: other.name,
          hue: instanceHue(other.colourSlot, other.colourHue),
        })),
      (hue) => {
        if (editing) setPreview(regions, editing.id, hue);
      },
    );
  let colour = newColour();
  // Opened before the first list read: slot 0 and no ticks, a colour the server
  // need not save. The read restarts the slider unless the owner already moved it.
  if (!editing && regions.nextColourSlot === undefined) {
    regions.restartAddColour = () => {
      if (colour.chosenHue() !== undefined) return;
      const next = newColour();
      const focused = document.activeElement === colour.input;
      colour.wrapper.replaceWith(next.wrapper);
      colour = next;
      if (focused) next.input.focus();
    };
  }

  const status = document.createElement("div");
  status.className = "mt-3 empty:hidden";

  const submit = button(editing ? "Save changes" : "Add instance", "primary");
  const cancel = button("Cancel", "secondary");
  cancel.addEventListener("click", () => {
    hideForm(regions);
  });

  const actions = document.createElement("div");
  actions.className = "mt-4 flex gap-2";
  actions.append(submit, cancel);

  form.append(fields, note, colour.wrapper, status, actions);
  holder.append(heading, form);

  // that-button renders a real <button type="button">, so it does not submit the
  // form on its own; this click handler is the only path into save().
  submit.addEventListener("click", () => {
    void save();
  });

  async function save(): Promise<void> {
    submit.setAttribute("disabled", "");
    status.replaceChildren();

    const colourHue = colour.chosenHue();
    const draft = {
      name: name.input.value,
      siteUrl: siteUrl.input.value,
      email: email.input.value,
      ...(token.input.value === "" ? {} : { token: token.input.value }),
      ...(colourHue === undefined ? {} : { colourHue }),
    };

    if (editing) {
      savingIds.add(editing.id);
      setRowEditDisabled(editing.id, true);
    }

    try {
      await (editing ? updateInstance(editing.id, draft) : createInstance(draft));
      markChanged(regions);
      await refresh(regions);
    } catch (error) {
      if (regions.formSection.contains(holder)) {
        status.replaceChildren(alertFor("error", messageOf(error)));
        submit.removeAttribute("disabled");
      } else {
        const label = editing?.name ?? (draft.name || "the new instance");
        toast("error", `Could not save ${label}: ${messageOf(error)}`);
      }

      return;
    } finally {
      if (editing) {
        savingIds.delete(editing.id);
        setRowEditDisabled(editing.id, false);
      }
    }

    if (editing) {
      forgetVerdict(editing.id);
    }
    // After the finally: hideForm hands focus to the Edit that opened this form,
    // and a disabled button cannot take it. Reset only the form this save came
    // from; the user may have moved on while it was in flight (CB#161).
    if (regions.formSection.contains(holder)) {
      hideForm(regions);
    }
  }

  return holder;
}

const TOKEN_PAGE = "https://id.atlassian.com/manage-profile/security/api-tokens";

/**
 * The prototype's `.tnote`. Guidance rather than a check: the connection test
 * only reads, and Jira has no side-effect-free write to probe a token's write
 * scope with, so a token missing write:jira-work passes it and fails every
 * push (CB#80). The link carries the current truth if Atlassian renames things.
 */
function tokenNote(): HTMLElement {
  const note = document.createElement("div");
  note.dataset["tokenNote"] = "";
  note.className =
    "flex items-start gap-2.5 rounded-sm border border-edge px-3 py-2.5 " +
    "text-sm leading-[1.55] text-ink-muted";

  const mark = document.createElement("span");
  mark.className = "mt-px shrink-0";
  mark.innerHTML = iconMarkup("info", 18);

  // Neither mark takes an aria-label: both are decorative, the note's text
  // says everything, and the link's accessible name stays "Create a token".
  const link = document.createElement("a");
  link.href = TOKEN_PAGE;
  link.target = "_blank";
  // Without noopener the opened page gets a window.opener handle back here.
  link.rel = "noopener";
  link.className = "inline-flex items-center gap-[3px] font-bold text-primary";
  link.textContent = "Create a token";
  link.insertAdjacentHTML("beforeend", iconMarkup("external", 14));

  const text = document.createElement("span");
  text.append(
    "Use an unscoped API token, or a scoped one with ",
    scope("read:jira-user"),
    " ",
    scope("read:jira-work"),
    " ",
    scope("write:jira-work"),
    ". Without ",
    scope("write:jira-work"),
    " your issues still list, but pushes fail. ",
    link,
  );

  note.append(mark, text);

  return note;
}

function scope(name: string): HTMLElement {
  const chip = document.createElement("span");
  chip.className =
    "whitespace-nowrap rounded-sm bg-hover px-[5px] py-px font-mono text-xs text-ink";
  chip.textContent = name;

  return chip;
}

interface Field {
  wrapper: HTMLElement;
  input: HTMLInputElement;
}

interface FieldSpec {
  name: string;
  label: string;
  type: string;
  value: string;
  placeholder: string;
  /** The drawing sets URLs and secrets in mono, words in the sans (`.plain`). */
  mono: boolean;
  help?: string;
}

/** The prototype's `.fld` (lines 336–343): label, an optional muted helper, input. */
function field(spec: FieldSpec): Field {
  const id = `that-settings-${spec.name}`;

  const wrapper = document.createElement("div");
  wrapper.className = "flex min-w-0 flex-col gap-[5px]";

  const label = document.createElement("label");
  label.htmlFor = id;
  label.className = "text-ink-muted text-xs font-bold tracking-[0.06em] uppercase";
  label.textContent = spec.label;
  wrapper.append(label);

  const input = document.createElement("input");
  input.id = id;
  input.name = spec.name;
  input.type = spec.type;
  input.value = spec.value;
  input.placeholder = spec.placeholder;
  input.className =
    "bg-surface border-edge text-ink placeholder:text-ink-muted w-full rounded-sm border " +
    "px-3 py-[9px] text-lg placeholder:opacity-80 focus:border-primary focus:outline-none " +
    (spec.mono ? "font-mono" : "font-sans");

  if (spec.help) {
    const help = document.createElement("span");
    help.id = `${id}-help`;
    help.className = "text-ink-muted mb-px text-xs leading-[1.4] opacity-80";
    help.textContent = spec.help;
    input.setAttribute("aria-describedby", help.id);
    wrapper.append(help);
  }

  wrapper.append(input);

  return { wrapper, input };
}

function button(label: string, variant: string): HTMLElement {
  const element = document.createElement("that-button");
  element.setAttribute("label", label);
  element.setAttribute("variant", variant);

  return element;
}

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  // "auto" is the System state: an absent data-theme follows prefers-color-scheme.
  { value: "auto", label: "System" },
];

/** The prototype's `.seg`, lit by aria-pressed (lines 267–270, and 50 for light). */
const SEGMENT_CLASS =
  "text-ink-muted hover:text-ink cursor-pointer rounded-xs px-[15px] py-[7px] text-base " +
  "aria-pressed:bg-raised aria-pressed:text-ink aria-pressed:font-bold " +
  "aria-pressed:shadow-[inset_0_0_0_1px_var(--color-edge-ring),0_1px_2px_light-dark(oklch(0_0_0/0.05),oklch(0_0_0/0.35))]";

function themeControl(): HTMLElement {
  const row = document.createElement("div");
  row.className = "flex items-center gap-3.5";

  const label = document.createElement("span");
  label.id = "that-settings-theme";
  label.className = "text-ink text-base";
  label.textContent = "Theme";

  const segment = document.createElement("div");
  segment.setAttribute("role", "group");
  segment.setAttribute("aria-labelledby", label.id);
  segment.className = "bg-surface ml-auto inline-flex gap-[3px] rounded-sm p-[3px]";

  const current = themePreference();
  for (const option of THEME_OPTIONS) {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = SEGMENT_CLASS;
    choice.textContent = option.label;
    choice.setAttribute("aria-pressed", String(option.value === current));
    choice.addEventListener("click", () => {
      setThemePreference(option.value);
      for (const other of segment.querySelectorAll("button")) {
        other.setAttribute("aria-pressed", String(other === choice));
      }
    });
    segment.append(choice);
  }

  row.append(label, segment);

  return row;
}
