import {
  dialogBarLabel,
  dialogBarLayout,
  estimateLine,
  rowBarLayout,
  rowBarWords,
} from "./estimate.ts";
import { totalFigure } from "./format.ts";
import type { TicketEstimate } from "./types.ts";

const HOST_CLASSES = ["est-host", "flex", "flex-col", "gap-1.5", "mt-2.5"];
let nextId = 0;

function el(
  tag: string,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElement {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);

  return node;
}

const pct = (share: number): string => `${share * 100}%`;

/** Paints the dialog bar into `host`. A repeat call updates the wrapper in place, so focus and an open legend survive. */
export function paintEstimate(
  host: HTMLElement,
  figures: TicketEstimate | null,
  third?: { seconds: number; word: string },
): void {
  host.classList.add(...HOST_CLASSES);
  if (figures === null || figures.estimateSeconds === null) {
    delete host.dataset["bar"];
    host.replaceChildren(
      el(
        "span",
        { class: "est-line" },
        figures === null ? "No estimate read from Jira yet." : "No original estimate in Jira.",
      ),
    );

    return;
  }

  const estimate = figures.estimateSeconds;
  const jira = figures.inJiraSeconds;
  const unpushed = figures.notPushedSeconds;
  const thisSeconds = third?.seconds ?? 0;
  const layout = dialogBarLayout(estimate, jira, unpushed, thisSeconds);
  const line = estimateLine(estimate, jira + unpushed + thisSeconds);

  if (host.dataset["bar"] === undefined) {
    const id = `estimate-bar-${nextId++}`;
    host.dataset["bar"] = "";
    host.replaceChildren(
      el(
        "span",
        { id, class: "est-wrap", tabindex: "0" },
        el("span", { class: "est-bar", "aria-hidden": "true" }),
        el("span", { "data-overlay": "" }),
        el("that-tooltip", { for: id, below: "", anchor: "start" }),
      ),
      el("span", { class: "est-line", "data-line": "" }),
    );
  }
  const wrap = host.firstElementChild;
  const lineEl = host.lastElementChild;
  const bar = wrap?.children[0];
  const overlay = wrap?.children[1];
  const tip = wrap?.children[2];
  if (!wrap || !lineEl || !bar || !overlay || !tip) return;

  wrap.setAttribute("aria-label", dialogBarLabel(jira, unpushed, third));
  bar.replaceChildren(
    ...layout.segments.map((s) =>
      el("i", {
        class: "est-seg",
        "data-part": s.part,
        style: `left:${pct(s.from)};width:${pct(s.to - s.from)}`,
      }),
    ),
  );

  const over = layout.overSeconds > 0;
  const at = pct(layout.estimateAt);
  const overShare = layout.overSeconds / (estimate + layout.overSeconds);
  overlay.replaceChildren(
    ...(over
      ? [
          el("i", {
            class: "est-outline",
            "data-outline": "",
            style: `left:${at};width:calc(${pct(overShare)} + 2px)`,
          }),
          el("i", { class: "est-mark", "data-mark": "", style: `left:${at}` }),
        ]
      : []),
  );

  const key = (part: string, seconds: number, word: string): HTMLElement =>
    el(
      "span",
      { class: "est-key", "data-key": "" },
      el("i", { class: "est-swatch", "data-part": part }),
      el("b", {}, totalFigure(seconds)),
      ` ${word}`,
    );
  tip.replaceChildren(
    el(
      "span",
      { class: "est-legend" },
      key("jira", jira, "in Jira"),
      key("unpushed", unpushed, "not pushed"),
      ...(third ? [key("this", third.seconds, third.word)] : []),
    ),
  );

  lineEl.replaceChildren(
    ...(line.over
      ? [
          el("span", { class: "est-over" }, `${line.figure} over`),
          " ",
          el("span", {}, `the ${line.estimate} estimate`),
        ]
      : [
          el(
            "span",
            {},
            el("b", {}, line.figure),
            " left of the ",
            el("b", {}, line.estimate),
            " estimate",
          ),
        ]),
  );
}

/** Paints the row's small bar into `host`; a repeat call updates the span in place, so focus survives. */
export function paintEstimateMini(
  host: HTMLElement,
  estimate: number | null,
  logged: number,
  anchor: "start" | "end",
): void {
  if (estimate === null) {
    host.replaceChildren();

    return;
  }

  if (host.firstElementChild === null) {
    const id = `estimate-mini-${nextId++}`;
    host.replaceChildren(
      el(
        "span",
        { id, class: "est-mini", tabindex: "0" },
        el("span", { class: "est-track", "aria-hidden": "true" }),
        el("that-tooltip", { for: id, below: "" }),
      ),
    );
  }
  const wrap = host.firstElementChild;
  const track = wrap?.children[0];
  const tip = wrap?.children[1];
  if (!wrap || !track || !tip) return;

  const layout = rowBarLayout(estimate, logged);
  const words = rowBarWords(estimate, logged);
  wrap.setAttribute("aria-label", words.label);
  tip.setAttribute("anchor", anchor);
  tip.textContent = words.tooltip;
  track.replaceChildren(
    ...(layout.loggedTo > 0
      ? [el("i", { class: "est-logged", style: `width:${pct(layout.loggedTo)}` })]
      : []),
    ...(layout.overTo > layout.overFrom
      ? [
          el("i", {
            class: "est-fill",
            "data-over": "",
            style: `left:${pct(layout.overFrom)};width:${pct(layout.overTo - layout.overFrom)}`,
          }),
        ]
      : []),
  );
}
