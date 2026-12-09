import { toolbarButton } from "./toolbar-button.ts";
import type { ChoiceCounts, FilterChoice, FilterOptions } from "./today-filter.ts";

export interface FilterMenuModel {
  options: FilterOptions;
  counts: ChoiceCounts;
  choice: FilterChoice;
  active: number;
  shown: number;
  total: number;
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
  const label = button.lastElementChild as HTMLSpanElement;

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
    (choice.count === 0 ? " opacity-50" : "");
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

export function paintFilterMenu(parts: FilterMenuParts, model: FilterMenuModel): void {
  const { options, counts, choice } = model;
  const prefix = parts.panel.id;

  parts.label.textContent = model.active > 0 ? `Filter · ${String(model.active)}` : "Filter";
  for (const name of ["bg-primary/16", "text-ink", "hover:bg-primary/16"]) {
    parts.button.classList.toggle(name, model.active > 0);
  }

  parts.cue.hidden = model.active === 0;
  parts.cue.replaceChildren();
  if (model.active > 0) {
    parts.cue.append(
      `Showing ${String(model.shown)} of ${String(model.total)} · `,
      clearButton("Clear"),
    );
  }

  const sections: HTMLElement[] = [];
  const add = (heading: string, key: string, choices: Choice[]) => {
    if (choices.length === 0) return;
    sections.push(sectionOf(heading, `${prefix}-${key}`, choices, sections.length === 0));
  };
  add(
    "Status",
    "status",
    options.statuses.map(({ key, label }) => ({
      section: "status",
      value: key,
      text: label,
      count: counts.statuses.get(key) ?? 0,
      checked: choice.statuses.includes(key),
    })),
  );
  add(
    "Instance",
    "instance",
    options.instances.map(({ id, name }) => ({
      section: "instance",
      value: String(id),
      text: name,
      count: counts.instances.get(id) ?? 0,
      checked: choice.instances.includes(id),
    })),
  );
  add("Today", "today", [
    {
      section: "loggedToday",
      value: "logged",
      text: "Logged today",
      count: counts.loggedToday,
      checked: choice.loggedToday,
    },
  ]);

  const foot = document.createElement("div");
  foot.className = "border-edge mt-1 flex justify-end border-t px-1 pt-1.5 pb-0.5";
  foot.append(clearButton("Clear all"));

  parts.panel.replaceChildren(...sections, foot);
}
