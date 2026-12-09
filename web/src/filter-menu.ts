import { toolbarButton } from "./toolbar-button.ts";
import {
  NO_FILTER,
  toggleChoice,
  type ChoiceChange,
  type ChoiceCounts,
  type FilterChoice,
  type FilterOptions,
} from "./today-filter.ts";

export interface FilterMenuModel {
  options: FilterOptions;
  counts: ChoiceCounts;
  choice: FilterChoice;
  active: number;
  shown: number;
  total: number;
  /** False until the first entries read: the Today section is left out until then. */
  loggedKnown: boolean;
}
export interface FilterMenuParts {
  button: HTMLButtonElement;
  label: HTMLSpanElement;
  panel: HTMLElement;
  cue: HTMLElement;
  live: HTMLElement;
}

let built = 0;

/** The text button of the menu's foot, the cue and Today's empty line. */
export function clearButton(text: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cursor-pointer px-1 text-sm font-bold text-primary";
  button.textContent = text;
  return button;
}

export function buildFilterMenu(host: HTMLElement): FilterMenuParts {
  const id = `filter-panel-${String(++built)}`;

  const button = toolbarButton({ icon: "filter", label: "Filter", size: 16 });
  button.classList.add("flex-none", "whitespace-nowrap");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", id);
  const label = button.querySelector<HTMLSpanElement>("[data-label]");
  if (!label) throw new Error("toolbarButton drew no label");

  const panel = document.createElement("span");
  panel.id = id;
  panel.tabIndex = -1;
  panel.hidden = true;
  panel.className =
    "border-edge bg-raised shadow-popover absolute top-[calc(100%+6px)] left-0 z-30 " +
    "flex min-w-[220px] flex-col rounded-md border p-1.5";

  const anchor = document.createElement("span");
  anchor.className = "relative inline-block";
  anchor.append(button, panel);
  const wrapper = document.createElement("span");
  wrapper.className = "ml-1 inline-flex flex-none items-center gap-2 whitespace-nowrap";
  wrapper.append(anchor);

  const cue = document.createElement("span");
  cue.className = "flex-none text-sm whitespace-nowrap text-ink-muted";
  cue.hidden = true;

  const live = document.createElement("span");
  live.className = "sr-only";
  live.setAttribute("role", "status");

  // The wrapper and the cue are siblings in the drawing, both children of the header's flex row.
  host.classList.add("contents");
  host.append(wrapper, cue, live);

  return { button, label, panel, cue, live };
}

interface Choice {
  section: string;
  value: string;
  text: string;
  count: number;
  checked: boolean;
}

function choiceLabel(choice: Choice): HTMLLabelElement {
  const label = document.createElement("label");
  label.className =
    "hover:bg-hover flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-base" +
    (choice.count === 0 ? " text-ink-muted" : "");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = choice.checked;
  box.dataset["section"] = choice.section;
  box.dataset["value"] = choice.value;
  const count = document.createElement("span");
  count.className = "text-ink-muted ml-auto font-mono text-sm";
  count.textContent = String(choice.count);
  label.append(box, choice.text, count);
  return label;
}

function sectionOf(heading: string, id: string, choices: Choice[], first: boolean): HTMLElement {
  const group = document.createElement("div");
  group.setAttribute("role", "group");
  group.setAttribute("aria-labelledby", id);
  const title = document.createElement("div");
  title.id = id;
  title.className =
    "text-ink-muted px-2.5 pt-2 pb-1 text-[11.5px] font-bold tracking-[0.14em] uppercase" +
    (first ? "" : " border-edge mt-1 border-t pt-2.5");
  title.textContent = heading;
  group.append(title, ...choices.map(choiceLabel));
  return group;
}

interface Section {
  heading: string;
  key: string;
  choices: Choice[];
}

function sectionsOf({ options, counts, choice, loggedKnown }: FilterMenuModel): Section[] {
  const sections: Section[] = [
    {
      heading: "Status",
      key: "status",
      choices: options.statuses.map(({ key, label }) => ({
        section: "status",
        value: key,
        text: label,
        count: counts.statuses.get(key) ?? 0,
        checked: choice.statuses.includes(key),
      })),
    },
    {
      heading: "Instance",
      key: "instance",
      choices: options.instances.map(({ id, name }) => ({
        section: "instance",
        value: String(id),
        text: name,
        count: counts.instances.get(id) ?? 0,
        checked: choice.instances.includes(id),
      })),
    },
  ];
  if (loggedKnown) {
    sections.push({
      heading: "Today",
      key: "today",
      choices: [
        {
          section: "loggedToday",
          value: "logged",
          text: "Logged today",
          count: counts.loggedToday,
          checked: choice.loggedToday,
        },
      ],
    });
  }
  return sections.filter((section) => section.choices.length > 0);
}

function paintChrome(parts: FilterMenuParts, model: FilterMenuModel): void {
  const active = model.active > 0;
  parts.label.textContent = active ? `Filter · ${String(model.active)}` : "Filter";
  for (const name of ["bg-primary/16", "text-ink", "hover:bg-primary/16"]) {
    parts.button.classList.toggle(name, active);
  }
  parts.button.classList.toggle("text-ink-muted", !active);

  parts.cue.hidden = !active;
  if (!active) {
    parts.cue.replaceChildren();
    return;
  }
  const text = `Showing ${String(model.shown)} of ${String(model.total)} · `;
  const first = parts.cue.firstChild;
  if (first?.nodeType === Node.TEXT_NODE) {
    first.textContent = text;
    return;
  }
  const clear = clearButton("Clear");
  clear.dataset["clear"] = "cue";
  parts.cue.replaceChildren(text, clear);
}

/** Rebuilds the panel. Task 5's `patchFilterMenu` is the in-place update for an unchanged list. */
export function paintFilterMenu(parts: FilterMenuParts, model: FilterMenuModel): void {
  paintChrome(parts, model);

  const sections = sectionsOf(model).map((section, index) =>
    sectionOf(section.heading, `${parts.panel.id}-${section.key}`, section.choices, index === 0),
  );
  const foot = document.createElement("div");
  foot.className = "border-edge mt-1 flex justify-end border-t px-1 pt-1.5 pb-0.5";
  const clearAll = clearButton("Clear all");
  clearAll.dataset["clear"] = "all";
  foot.append(clearAll);
  parts.panel.replaceChildren(...sections, foot);
}

/** Matches on the data attributes rather than through a selector: a status can hold any text. */
function boxFor(panel: HTMLElement, section: string, value: string): HTMLInputElement | null {
  for (const box of panel.querySelectorAll<HTMLInputElement>("input[data-section]")) {
    if (box.dataset["section"] === section && box.dataset["value"] === value) return box;
  }
  return null;
}

/** The same options as last time, so update what changed and leave every element where it is. */
function patchFilterMenu(parts: FilterMenuParts, model: FilterMenuModel): void {
  paintChrome(parts, model);
  for (const { choices } of sectionsOf(model)) {
    for (const choice of choices) {
      const box = boxFor(parts.panel, choice.section, choice.value);
      if (!box) continue;
      box.checked = choice.checked;
      const label = box.closest("label");
      label?.classList.toggle("text-ink-muted", choice.count === 0);
      const count = label?.querySelector(".font-mono");
      if (count) count.textContent = String(choice.count);
    }
  }
}

function listOf(model: FilterMenuModel): string {
  return JSON.stringify(sectionsOf(model).map((s) => [s.key, s.choices.map((c) => c.value)]));
}

function changeOf(box: HTMLInputElement): ChoiceChange | null {
  const value = box.dataset["value"] ?? "";
  switch (box.dataset["section"]) {
    case "status":
      return { section: "status", key: value };
    case "instance":
      return { section: "instance", id: Number(value) };
    case "loggedToday":
      return { section: "loggedToday" };
    default:
      return null;
  }
}

export const FILTER_CHOICE = "that-filter-choice";

export function mountFilterMenu(host: HTMLElement): {
  paint(model: FilterMenuModel): void;
  focusButton(): void;
} {
  const parts = buildFilterMenu(host);
  const { button, panel, live } = parts;
  let model: FilterMenuModel | null = null;
  let list = "";
  let rebuilding = false;
  let lastShown = -1;
  let lastActive = 0;

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  const report = (choice: FilterChoice) =>
    host.dispatchEvent(new CustomEvent(FILTER_CHOICE, { detail: choice, bubbles: true }));

  button.addEventListener("click", () => setOpen(panel.hidden));

  host.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden) return;
    event.preventDefault();
    setOpen(false);
    button.focus();
  });

  host.addEventListener("focusout", (event) => {
    if (rebuilding) return;
    const next = event.relatedTarget;
    if (next instanceof Node && host.contains(next)) return;
    setOpen(false);
  });

  host.addEventListener("change", (event) => {
    const box = event.target;
    if (!(box instanceof HTMLInputElement) || !model) return;
    const change = changeOf(box);
    if (change) report(toggleChoice(model.choice, change, box.checked));
  });

  host.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-clear]") : null;
    if (!target) return;
    report(NO_FILTER);
    if (target instanceof HTMLElement && target.dataset["clear"] === "cue") button.focus();
  });

  return {
    paint(next) {
      const announce =
        lastShown >= 0 && next.shown !== lastShown && (next.active > 0 || lastActive > 0);
      model = next;
      const nextList = listOf(next);
      if (nextList === list) {
        patchFilterMenu(parts, next);
      } else {
        const focused = document.activeElement;
        const inside = focused instanceof HTMLElement && panel.contains(focused) ? focused : null;
        const section = inside?.dataset["section"];
        const value = inside?.dataset["value"];
        rebuilding = true;
        paintFilterMenu(parts, next);
        const same = section ? boxFor(panel, section, value ?? "") : null;
        if (inside) (same ?? button).focus();
        rebuilding = false;
        list = nextList;
      }
      if (announce)
        live.textContent = `Showing ${String(next.shown)} of ${String(next.total)} assigned issues`;
      lastShown = next.shown;
      lastActive = next.active;
    },
    focusButton: () => button.focus(),
  };
}
