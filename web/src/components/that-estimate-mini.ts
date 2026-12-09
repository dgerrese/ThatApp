import { paintEstimateMini } from "../estimate-bar";

/** The row bar of #27. Width comes from the host's class; renders nothing without `estimate`. */
export class ThatEstimateMini extends HTMLElement {
  static get observedAttributes(): string[] {
    return ["estimate", "logged", "anchor"];
  }

  connectedCallback(): void {
    this.paint();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) this.paint();
  }

  private paint(): void {
    const estimate = this.getAttribute("estimate");
    const logged = Number(this.getAttribute("logged") ?? "0");
    paintEstimateMini(
      this,
      estimate === null ? null : Number(estimate),
      Number.isFinite(logged) ? logged : 0,
      this.getAttribute("anchor") === "end" ? "end" : "start",
    );
  }
}

customElements.define("that-estimate-mini", ThatEstimateMini);
