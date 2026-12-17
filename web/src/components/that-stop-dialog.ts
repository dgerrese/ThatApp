import "./that-button";
import "./that-dialog-blocks";
import "./that-estimate";

import { ApiError, listEstimates } from "../api";
import { fieldFigure, roundedSeconds } from "../duration";
import { estimateFor } from "../estimate";
import { markDetailsKey } from "../ticket-key";
import type { Rounding, StopChoice, TicketEstimate } from "../types";
import type { ThatDialogBlocks } from "./that-dialog-blocks";
import type { ThatEstimate } from "./that-estimate";
import {
  COMMENT_FIELD_CLASS,
  CONFIRM_BODY_CLASS,
  CONFIRM_DIALOG_CLASS,
  CONFIRM_HEADING_CLASS,
  dialogButton,
} from "./that-confirm";

/**
 * The stop dialog of CB#185: the rounding is the button. A native <dialog>
 * like that-confirm's, whose shell and buttons it borrows; wider than
 * that-confirm's max-w-sm so the button row holds on one line (Decision 13).
 *
 * The timer keeps running while this is open, so the run line and both
 * labels repaint every second — a button always names what the server,
 * reading its own clock at the click, will write.
 */
export class ThatStopDialog extends HTMLElement {
  instanceId = 0;
  issueKey = "";
  instanceName = "";
  instanceColourSlot = 0;
  instanceColourHue: number | undefined = undefined;
  nextIssueKey: string | undefined;
  elapsed: () => number = () => 0;
  commit: (choice: StopChoice) => Promise<void> = () => Promise.resolve();

  private readonly blocks = document.createElement("that-dialog-blocks") as ThatDialogBlocks;

  private readonly estimate = document.createElement("that-estimate") as ThatEstimate;
  /** Undefined until the figures first land; the bar draws nothing before then. */
  private estimates: TicketEstimate[] | undefined;
  /** The button whose rounding the bar shows: the primary until the other is hovered or focused. */
  private shown: Rounding = "up";

  private dialog: HTMLDialogElement | undefined;
  private ran: HTMLElement | undefined;
  private keep: HTMLElement | undefined;
  private down: HTMLElement | undefined;
  private up: HTMLElement | undefined;
  private field: HTMLInputElement | undefined;
  private tick: number | undefined;
  private busy = false;

  get comment(): string {
    return this.field?.value.trim() ?? "";
  }

  connectedCallback(): void {
    if (this.dialog) return;

    const dialog = document.createElement("dialog");
    dialog.className = `${CONFIRM_DIALOG_CLASS} w-[440px] max-w-[calc(100vw-2rem)]`;

    const heading = document.createElement("h2");
    heading.id = "that-stop-dialog-heading";
    heading.className = CONFIRM_HEADING_CLASS;
    heading.textContent = this.nextIssueKey
      ? `Stop ${this.issueKey} and start ${this.nextIssueKey}?`
      : "Stop the timer?";

    const line = document.createElement("p");
    line.className = CONFIRM_BODY_CLASS;
    const key = document.createElement("span");
    key.className = "that-key that-tnum";
    key.textContent = this.issueKey;
    markDetailsKey(key, {
      instanceId: this.instanceId,
      issueKey: this.issueKey,
      instanceName: this.instanceName,
      instanceColourSlot: this.instanceColourSlot,
      instanceColourHue: this.instanceColourHue,
    });
    const ran = document.createElement("span");
    ran.className = "that-tnum font-mono";
    line.append(key, " ran ", ran);

    const label = document.createElement("label");
    label.className = "mb-4 grid gap-1.5";
    const eyebrow = document.createElement("span");
    eyebrow.className = "text-ink-muted text-xs font-bold tracking-[0.16em] uppercase";
    eyebrow.textContent = "Description";
    const field = document.createElement("input");
    field.type = "text";
    field.placeholder = "Optional — becomes the Jira worklog comment";
    field.className = COMMENT_FIELD_CLASS;
    field.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      void this.confirm("up");
    });
    label.append(eyebrow, field);

    const actions = document.createElement("div");
    actions.className = "flex flex-wrap justify-end gap-2";
    const keep = dialogButton("Keep running", "secondary");
    const down = dialogButton("", "secondary");
    const up = dialogButton("", "primary");
    keep.addEventListener("click", () => dialog.close());
    down.addEventListener("click", () => void this.confirm("down"));
    up.addEventListener("click", () => void this.confirm("up"));
    actions.append(keep, down, up);
    const show = (round: Rounding): void => {
      if (round === "down" && roundedSeconds(this.elapsed(), "down") === 0) return;
      this.shown = round;
      this.paint();
    };
    for (const type of ["pointerenter", "focusin"]) down.addEventListener(type, () => show("down"));
    for (const type of ["pointerleave", "focusout"]) down.addEventListener(type, () => show("up"));

    // Esc is a cancel; one arriving while a POST is out would close the dialog under it.
    dialog.addEventListener("cancel", (event) => {
      if (this.busy) event.preventDefault();
    });

    dialog.setAttribute("aria-labelledby", heading.id);
    dialog.append(heading, line, this.estimate, label, actions, this.blocks);
    this.append(dialog);
    this.dialog = dialog;
    this.ran = ran;
    this.keep = keep;
    this.down = down;
    this.up = up;
    this.field = field;

    this.paint();
    void this.readEstimates();
    this.tick = window.setInterval(() => this.paint(), 1000);
    document.addEventListener("keydown", this.holdEscapeWhileBusy);
    dialog.showModal();
    this.blocks.attach(dialog);
  }

  // Chromium makes a repeat Esc's cancel uncancelable; stopping the keydown is what holds.
  // On document because the pressed button, once disabled, leaves focus on <body>.
  private readonly holdEscapeWhileBusy = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && this.busy) event.preventDefault();
  };

  disconnectedCallback(): void {
    document.removeEventListener("keydown", this.holdEscapeWhileBusy);
    window.clearInterval(this.tick);
  }

  /** Commits the choice first and closes only once it landed; a failure stays
   *  in the dialog as a block, so the typed description survives a retry. */
  private async confirm(round: Rounding): Promise<void> {
    if (this.busy) return;
    this.blocks.clear();
    const focused = document.activeElement;
    this.setBusy(true);
    try {
      await this.commit({ round, comment: this.comment });
      this.dialog?.close();
    } catch (error) {
      this.blocks.add(
        "error",
        error instanceof ApiError ? error.message : "Could not stop the timer — try again.",
      );
      this.setBusy(false);
      // Disabling the pressed button dropped focus to <body>, inside an open modal.
      if (focused instanceof HTMLElement && this.dialog?.contains(focused)) focused.focus();
      return;
    }
    this.setBusy(false);
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    for (const button of [this.keep, this.down, this.up]) {
      if (busy) button?.setAttribute("disabled", "");
      else button?.removeAttribute("disabled");
    }
  }

  private async readEstimates(): Promise<void> {
    try {
      this.estimates = await listEstimates();
    } catch {
      return;
    }
    this.paint();
  }

  private paint(): void {
    const seconds = this.elapsed();
    if (this.ran) this.ran.textContent = fieldFigure(seconds);

    const floor = roundedSeconds(seconds, "down");
    setIfChanged(this.down, "label", floor === 0 ? "Discard run" : `Log ${fieldFigure(floor)}`);
    setIfChanged(this.down, "variant", floor === 0 ? "danger" : "secondary");
    setIfChanged(this.up, "label", `Log ${fieldFigure(roundedSeconds(seconds, "up"))}`);

    if (this.estimates) {
      this.estimate.show(estimateFor(this.estimates, this.instanceId, this.issueKey), {
        seconds: roundedSeconds(seconds, this.shown),
        word: "this run",
      });
    }
  }
}

function setIfChanged(element: HTMLElement | undefined, name: string, value: string): void {
  if (element && element.getAttribute(name) !== value) element.setAttribute(name, value);
}

customElements.define("that-stop-dialog", ThatStopDialog);

/** Opens the stop dialog; a confirmed rounding runs `commit` while the dialog
 *  stays open. Resolves once the dialog closes — committed, kept running, or Esc. */
export function confirmStop(
  instanceId: number,
  issueKey: string,
  instanceName: string,
  instanceColourSlot: number,
  instanceColourHue: number | undefined,
  nextIssueKey: string | undefined,
  elapsed: () => number,
  commit: (choice: StopChoice) => Promise<void>,
): Promise<void> {
  const element = document.createElement("that-stop-dialog") as ThatStopDialog;
  element.instanceId = instanceId;
  element.issueKey = issueKey;
  element.instanceName = instanceName;
  element.instanceColourSlot = instanceColourSlot;
  element.instanceColourHue = instanceColourHue;
  element.nextIssueKey = nextIssueKey;
  element.elapsed = elapsed;
  element.commit = commit;
  document.body.append(element);

  const dialog = element.querySelector("dialog");
  if (!dialog) {
    element.remove();

    return Promise.resolve();
  }

  // <dialog>'s close event does not bubble, so this listens on the dialog itself.
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        element.remove();
        resolve();
      },
      { once: true },
    );
  });
}
