import "./that-tooltip";

import { paintEstimate } from "../estimate-bar";
import type { TicketEstimate } from "../types";

/** The dialog bar of #27. Renders nothing until show() is first called. */
export class ThatEstimate extends HTMLElement {
  show(figures: TicketEstimate | null, third?: { seconds: number; word: string }): void {
    paintEstimate(this, figures, third);
  }
}

customElements.define("that-estimate", ThatEstimate);
