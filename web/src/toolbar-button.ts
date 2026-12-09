import type { IconName } from "./icons.ts";
import { iconMarkup } from "./icons.ts";

/**
 * The shape a header control acts on the whole view with — Decision 12 of
 * the visual language: a toolbar button carries words, where an inline
 * control (a row, a cell, a field) carries a glyph alone. Both Today's
 * refresh and Week's fetch and refresh build on this; there is one shape
 * rather than each view drawing its own.
 *
 * The label is rendered as visible text, which is already the accessible
 * name — no `aria-label` is needed to repeat it. A labelled toolbar button
 * carries no tooltip: its words are the tooltip an icon-only control needed.
 *
 * A plain function and not a `that-*` component: it renders a bare button
 * with no state of its own, and CLAUDE.md reserves `that-*` for reusable UI
 * that carries some.
 */
export function toolbarButton(options: {
  icon: IconName;
  label: string;
  size?: number;
}): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-sm px-3 " +
    "text-base font-bold text-ink-muted hover:bg-hover hover:text-ink " +
    "disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent";

  const mark = document.createElement("span");
  mark.innerHTML = iconMarkup(options.icon, options.size ?? 17);
  const text = document.createElement("span");
  text.textContent = options.label;
  text.dataset["label"] = "";

  button.append(mark, text);

  return button;
}
