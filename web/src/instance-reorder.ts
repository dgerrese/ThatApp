export const GRIP_TOOLTIP = "drag, or press Space to move";

export type ReorderNews =
  | { kind: "lift" | "move" | "drop" | "cancel"; position: number } // 1-based
  | { kind: "first" | "last" };

export function reorderMessage(name: string, news: ReorderNews, count: number): string {
  switch (news.kind) {
    case "lift":
      return `${name} lifted, position ${String(news.position)} of ${String(count)}. Arrow keys move it, Space or Enter drops it, Escape cancels.`;
    case "move":
      return `${name} moved to position ${String(news.position)} of ${String(count)}.`;
    case "drop":
      return `${name} dropped at position ${String(news.position)} of ${String(count)}.`;
    case "cancel":
      return `${name} back at position ${String(news.position)} of ${String(count)}. Nothing changed.`;
    case "first":
      return `${name} is already first.`;
    case "last":
      return `${name} is already last.`;
  }
}

// icons.ts draws stroked icons only; the grip is six filled circles (the drawing's .m-grip).
const GRIP_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<circle cx="9" cy="6.5" r="1.5"/><circle cx="15" cy="6.5" r="1.5"/>' +
  '<circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>' +
  '<circle cx="9" cy="17.5" r="1.5"/><circle cx="15" cy="17.5" r="1.5"/></svg>';

/** The handle and its tooltip. The button carries data-row-grip, id `that-instance-move-{id}`, aria-label "Move" until the row names it. */
export function gripButton(instanceId: number): [HTMLButtonElement, HTMLElement] {
  const button = document.createElement("button");
  button.type = "button";
  button.id = `that-instance-move-${String(instanceId)}`;
  button.dataset["rowGrip"] = "";
  // The row names the instance (patchRow), and renames it after an edit.
  button.setAttribute("aria-label", "Move");
  button.className =
    "text-ink-muted hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink -mr-1 -ml-1.5 inline-flex h-9 w-6 shrink-0 cursor-grab items-center justify-center rounded-sm";
  button.innerHTML = GRIP_SVG;

  const tooltip = document.createElement("that-tooltip");
  tooltip.setAttribute("for", button.id);
  tooltip.setAttribute("anchor", "right");
  tooltip.textContent = GRIP_TOOLTIP;

  return [button, tooltip];
}

export interface ReorderHooks {
  save(ids: number[]): Promise<void>;
  saved(): void;
  failed(error: unknown): void;
}

export interface Reorder {
  /** Runs `draw`, which lays the rows out in the server's order, with any lift ended first; then
   *  announces the lifted row where `draw` left it and refocuses its handle. */
  redraw(draw: () => void): void;
}

const LIFT_LOOK = ["z-10", "-translate-y-[3px]", "shadow-popover", "ring-1", "ring-primary"];
// Never `relative` on a pointer-lifted row: two position utilities resolve by stylesheet
// order, not class order, and `relative` would keep the row in flow.
const KEYBOARD_LOOK = ["relative"];
const POINTER_LOOK = ["absolute", "inset-x-0"];
const GAP_CLASS = "mb-[7px] rounded-sm outline-1 outline-dashed outline-edge -outline-offset-1";

interface Lift {
  row: HTMLElement;
  grip: HTMLElement;
  from: HTMLElement[];
  drag: { gap: HTMLElement; startY: number; startTop: number } | null;
}

/** Listens on `list` (rows are li[data-instance-id], each with [data-row-grip] and [data-row-name]) and writes to `live`. */
export function mountInstanceReorder(
  list: HTMLUListElement,
  live: HTMLElement,
  hooks: ReorderHooks,
): Reorder {
  list.classList.add("relative");
  let lifted: Lift | null = null;
  let busy = false;

  const rows = (): HTMLElement[] => [
    ...list.querySelectorAll<HTMLElement>(":scope > li[data-instance-id]"),
  ];
  const say = (row: HTMLElement, news: ReorderNews): void => {
    live.textContent = reorderMessage(
      row.querySelector("[data-row-name]")?.textContent ?? "",
      news,
      rows().length,
    );
  };
  const positionOf = (row: HTMLElement): number => rows().indexOf(row) + 1;
  const gripOf = (target: EventTarget | null): HTMLElement | null => {
    const grip = target instanceof Element ? target.closest<HTMLElement>("[data-row-grip]") : null;
    return grip && list.contains(grip) ? grip : null;
  };

  // Tab, or a click elsewhere, ends a keyboard lift; left lifted, it would block every other
  // handle. Focus stays where it went. A press in the list waits for its release: rows moved
  // under the pointer would send the release to another control, and the click would be lost.
  let pressing = false;
  list.addEventListener(
    "pointerdown",
    () => {
      pressing = true;
      // A cancelled press never releases; left set, it would defer a later lift's cancel.
      const released = (): void => {
        pressing = false;
      };
      window.addEventListener("pointerup", released, { once: true });
      window.addEventListener("pointercancel", released, { once: true });
    },
    true,
  );
  const onFocusOut = (event: FocusEvent): void => {
    const keep = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (!pressing) {
      cancel(keep);
      return;
    }
    // The click is dispatched in the same task as pointerup, so this runs after it.
    window.addEventListener("pointerup", () => setTimeout(() => cancel(keep)), { once: true });
  };

  function lift(grip: HTMLElement, drag: Lift["drag"]): Lift | null {
    const row = grip.closest<HTMLElement>("li[data-instance-id]");
    if (!row || busy || lifted) return null;
    lifted = { row, grip, from: rows(), drag };
    row.dataset["lifted"] = "";
    row.classList.add(...LIFT_LOOK, ...(drag ? POINTER_LOOK : KEYBOARD_LOOK));
    // Left open, the handle's tooltip would take the first Escape (CB#267) and stay behind as
    // the row moves.
    const tip = grip.nextElementSibling;
    if (tip instanceof HTMLElement && tip.matches(":popover-open")) tip.hidePopover();
    if (!drag) grip.addEventListener("focusout", onFocusOut);
    return lifted;
  }

  function release(): Lift | null {
    const was = lifted;
    if (!was) return null;
    lifted = null;
    delete was.row.dataset["lifted"];
    was.grip.removeEventListener("focusout", onFocusOut);
    was.row.classList.remove(...LIFT_LOOK, ...KEYBOARD_LOOK, ...POINTER_LOOK);
    was.row.style.top = "";
    was.drag?.gap.remove();
    return was;
  }

  // Never detaches the row holding `keep`, where focus is or is going: a detached focused handle
  // blurs, and its refocus would reopen its tooltip, which takes the next Escape (CB#267); a
  // control detached between mousedown and mouseup loses its click. A row a redraw removed in
  // the meantime stays removed.
  function putBack({ row, from }: Lift, keep: Element | null): void {
    const at = from.indexOf(row);
    if (keep && row.contains(keep)) {
      for (const other of from.slice(0, at)) if (other.isConnected) row.before(other);
      for (const other of from.slice(at + 1)) if (other.isConnected) list.append(other);
      return;
    }
    const next = from.slice(at + 1).find((other) => other.isConnected);
    if (next) next.before(row);
    else list.append(row);
  }

  function drop(): void {
    const was = release();
    if (!was) return;
    const ids = rows().map((row) => Number(row.dataset["instanceId"]));
    if (rows().every((row, index) => row === was.from[index])) {
      say(was.row, { kind: "drop", position: positionOf(was.row) });
      return;
    }
    busy = true;
    hooks.save(ids).then(
      () => {
        busy = false;
        hooks.saved();
        // A redraw during the save replaced the row; there is nothing left to announce.
        if (was.row.isConnected) say(was.row, { kind: "drop", position: positionOf(was.row) });
      },
      (error: unknown) => {
        busy = false;
        live.textContent = "";
        if (was.row.isConnected) {
          putBack(was, was.grip);
          was.grip.focus();
        }
        hooks.failed(error);
      },
    );
  }

  // `leftFor` is set when focus left the handle: what it went to keeps it.
  function cancel(leftFor?: Element | null): void {
    const was = release();
    if (!was) return;
    if (leftFor === undefined) {
      putBack(was, was.grip);
      was.grip.focus();
    } else {
      putBack(was, leftFor);
    }
    say(was.row, { kind: "cancel", position: positionOf(was.row) });
  }

  // A native button turns Space and Enter into one click with detail 0. A mouse click
  // (detail > 0) is the pointer handlers' business.
  list.addEventListener("click", (event) => {
    const grip = gripOf(event.target);
    if (!grip || event.detail !== 0) return;
    if (lifted?.grip === grip) {
      drop();
      return;
    }
    const now = lift(grip, null);
    if (now) say(now.row, { kind: "lift", position: positionOf(now.row) });
  });

  list.addEventListener("keydown", (event) => {
    if (!lifted || lifted.drag || gripOf(event.target) !== lifted.grip) return;
    const { row } = lifted;
    if (event.key === "Escape") {
      // Without this the dialog's cancel closes Settings.
      event.preventDefault();
      cancel();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const up = event.key === "ArrowUp";
    const neighbour = up ? row.previousElementSibling : row.nextElementSibling;
    if (!(neighbour instanceof HTMLElement) || !neighbour.matches("li[data-instance-id]")) {
      say(row, { kind: up ? "first" : "last" });
      return;
    }
    // Move the neighbour, never the row: the row's focused handle must stay in the document.
    if (up) row.after(neighbour);
    else row.before(neighbour);
    say(row, { kind: "move", position: positionOf(row) });
  });

  list.addEventListener("pointerdown", (event) => {
    const grip = gripOf(event.target);
    const row = grip?.closest<HTMLElement>("li[data-instance-id]");
    if (!grip || !row || event.button !== 0 || busy || lifted) return;
    // Without this a drag selects text.
    event.preventDefault();
    const gap = document.createElement("li");
    gap.dataset["reorderGap"] = "";
    gap.className = GAP_CLASS;
    gap.style.height = `${String(row.offsetHeight)}px`;
    const startTop = row.offsetTop;
    if (!lift(grip, { gap, startY: event.clientY, startTop })) return;
    row.before(gap);
    row.style.top = `${String(startTop)}px`;
    grip.setPointerCapture(event.pointerId);
  });

  list.addEventListener("pointermove", (event) => {
    const drag = lifted?.drag;
    if (!lifted || !drag) return;
    lifted.row.style.top = `${String(drag.startTop + event.clientY - drag.startY)}px`;
    const below = rows().find((row) => {
      if (row === lifted?.row) return false;
      const box = row.getBoundingClientRect();
      return box.top + box.height / 2 > event.clientY;
    });
    if (below) below.before(drag.gap);
    else list.append(drag.gap);
  });

  list.addEventListener("pointerup", () => {
    const drag = lifted?.drag;
    if (!lifted || !drag) return;
    drag.gap.replaceWith(lifted.row);
    drop();
  });

  list.addEventListener("pointercancel", () => {
    if (lifted?.drag) cancel();
  });

  // pointerup has already dropped by the time this fires; anything still lifted lost its drag.
  list.addEventListener("lostpointercapture", () => {
    if (lifted?.drag) cancel();
  });

  return {
    redraw(draw) {
      // Released before any row moves: a redraw detaches the lifted row, and Chromium answers with
      // a focusout that would otherwise cancel the lift halfway through the redraw.
      const was = release();
      draw();
      // The draw laid the rows out in the server's order, the lifted one included, so nothing is
      // put back. A row the draw removed has nothing to announce.
      if (!was?.row.isConnected) return;
      was.grip.focus();
      say(was.row, { kind: "cancel", position: positionOf(was.row) });
    },
  };
}
