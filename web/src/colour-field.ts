/** The Settings instance form's Colour field (#33): a native hue slider, ticks for
    the other instances, and a note that turns into a warning near one of them. */

export interface HueNeighbour {
  name: string;
  hue: number;
}

export const CLOSE_DEGREES = 20;
export const HUE_NOTE =
  "Ticks mark the other instances. The app sets the lightness for each theme.";

const HUE_NAMES: ReadonlyArray<readonly [upTo: number, name: string]> = [
  [15, "pink"],
  [30, "red"],
  [60, "orange"],
  [90, "amber"],
  [110, "yellow"],
  [130, "lime"],
  [160, "green"],
  [190, "teal"],
  [220, "cyan"],
  [270, "blue"],
  [310, "violet"],
  [345, "magenta"],
  [355, "pink"],
];

export function hueName(hue: number): string {
  return HUE_NAMES.find(([upTo]) => hue <= upTo)?.[1] ?? "pink";
}

export function hueValueText(hue: number): string {
  return `${hueName(hue)}, ${hue} degrees`;
}

export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

/** The closest of `others` within CLOSE_DEGREES (inclusive); the first in order on a tie. */
export function closestInstance(
  hue: number,
  others: readonly HueNeighbour[],
): HueNeighbour | undefined {
  let best: HueNeighbour | undefined;
  for (const other of others) {
    const d = hueDistance(hue, other.hue);
    if (d <= CLOSE_DEGREES && (best === undefined || d < hueDistance(hue, best.hue))) best = other;
  }
  return best;
}

export interface ColourField {
  wrapper: HTMLElement;
  input: HTMLInputElement;
  /** The hue to send, or undefined while the slider has never been moved. */
  chosenHue(): number | undefined;
}

export function colourField(
  start: number,
  others: readonly HueNeighbour[],
  onHue: (hue: number) => void,
): ColourField {
  const id = "that-settings-colour";
  const noteId = `${id}-note`;

  const wrapper = document.createElement("div");
  wrapper.dataset.colourField = "";
  wrapper.className = "mt-3.5 flex min-w-0 flex-col gap-[5px]";

  const label = document.createElement("label");
  label.htmlFor = id;
  label.className = "text-ink-muted text-xs font-bold tracking-[0.06em] uppercase";
  label.textContent = "Colour";

  const track = document.createElement("div");
  track.className = "relative pt-px pb-[7px]";

  const input = document.createElement("input");
  input.type = "range";
  input.id = id;
  input.name = "colourHue";
  input.min = "0";
  input.max = "355";
  input.step = "5";
  input.value = String(start);
  input.className = "that-hue-slider block h-[22px] w-full";
  input.setAttribute("aria-describedby", noteId);
  track.append(input);

  for (const other of others) {
    const tick = document.createElement("span");
    tick.dataset.hueTick = "";
    tick.dataset.tickFor = other.name;
    tick.dataset.hue = String(other.hue);
    tick.setAttribute("aria-hidden", "true");
    tick.className =
      "bg-ink-muted pointer-events-none absolute top-[21px] h-[7px] w-[2px] -translate-x-1/2 rounded-full";
    // A native thumb's centre runs from 11px to width − 11px over 0..355.
    tick.style.left = `calc(11px + (100% - 22px) * ${other.hue} / 355)`;
    track.append(tick);
  }

  const note = document.createElement("p");
  note.id = noteId;
  note.setAttribute("aria-live", "polite");

  const show = (hue: number): void => {
    input.style.setProperty("--h", String(hue));
    input.setAttribute("aria-valuetext", hueValueText(hue));
    const close = closestInstance(hue, others);
    const text = close ? `Close to ${close.name} — hard to tell apart.` : HUE_NOTE;
    // The note is a polite live region: rewriting an unchanged text makes a
    // screen reader repeat it on every 5-degree step.
    if (note.textContent === text) return;
    note.className = `text-xs leading-[1.4] ${close ? "text-failed" : "text-ink-muted"}`;
    note.toggleAttribute("data-warning", close !== undefined);
    note.textContent = text;
  };
  show(start);

  let moved = false;
  input.addEventListener("input", () => {
    const hue = Number(input.value);
    moved = true;
    show(hue);
    onHue(hue);
  });

  wrapper.append(label, track, note);
  return { wrapper, input, chosenHue: () => (moved ? Number(input.value) : undefined) };
}
