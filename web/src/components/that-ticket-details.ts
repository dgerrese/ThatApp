import "./that-alert";
import "./that-button";
import "./that-tooltip";
import { messageOf } from "../alert";
import { getIssueDetails, listEstimates } from "../api";
import { detailsLayout, setDetailsLayout } from "../details-layout";
import { estimateFor } from "../estimate";
import { renderedDescription } from "../rendered-html";
import { paintBody, paintHeader, type DetailsState } from "../ticket-details";
import type { DetailsTicket, IssueDetails, TicketEstimate } from "../types";
import { ThatEstimate } from "./that-estimate";

/** The modal of #14. Light DOM: the host holds one native <dialog>, opened with showModal(). */
export class ThatTicketDetails extends HTMLElement {
  ticket: DetailsTicket | undefined;

  private dialog = document.createElement("dialog");
  private head = document.createElement("div");
  private controller: AbortController | undefined;
  private state: DetailsState = { kind: "loading" };
  private layout = detailsLayout();
  private toggleButton: HTMLElement | null = null;
  /** undefined until the estimates are read; null when Jira was never read for the ticket. */
  private figures: TicketEstimate | null | undefined;

  connectedCallback(): void {
    const ticket = this.ticket;
    if (ticket === undefined || this.dialog.isConnected) return;

    this.dialog.setAttribute("aria-label", `${ticket.issueKey} details`);
    this.dialog.append(this.head);
    this.append(this.dialog);
    this.paint(null);
    this.dialog.addEventListener("close", () => {
      this.controller?.abort();
      this.remove();
      // An opener that is gone (a search hit's key once the panel closed) leaves focus on the body; it must not be lost.
      if (document.activeElement === document.body) {
        document.querySelector<HTMLElement>("that-issue-search input")?.focus();
      }
    });
    this.dialog.showModal();
    void this.load();
  }

  private paint(details: IssueDetails | null): ThatEstimate | null {
    const ticket = this.ticket;
    if (ticket === undefined) return null;
    const hadFocus = this.dialog.contains(document.activeElement);
    paintHeader(this.head, ticket, details, () => {
      this.dialog.close();
    });
    const painted = paintBody(this.dialog, this.state, this.layout, {
      retry: () => void this.load(),
      toggle: () => {
        this.layout = this.layout === "above" ? "beside" : "above";
        setDetailsLayout(this.layout);
        this.paintLoaded();
        this.toggleButton?.focus();
      },
    });
    const { host } = painted;
    this.toggleButton = painted.toggle;
    // A repaint replaces the focused control; the close button is the stable place to land.
    if (hadFocus && !this.dialog.contains(document.activeElement)) {
      this.dialog.querySelector<HTMLElement>("button[autofocus]")?.focus();
    }

    if (host instanceof ThatEstimate && this.figures !== undefined) host.show(this.figures);

    return host instanceof ThatEstimate ? host : null;
  }

  private paintLoaded(): ThatEstimate | null {
    return this.paint(this.state.kind === "loaded" ? this.state.details : null);
  }

  private async load(): Promise<void> {
    const ticket = this.ticket;
    if (ticket === undefined) return;
    const { signal } = (this.controller = new AbortController());

    this.state = { kind: "loading" };
    this.figures = undefined;
    this.paint(null);
    try {
      const details = await getIssueDetails(ticket.instanceId, ticket.issueKey, signal);
      if (signal.aborted) return;
      this.state = {
        kind: "loaded",
        details,
        description: renderedDescription(
          details.descriptionHtml,
          ticket.instanceId,
          details.siteUrl,
        ),
      };
      this.paintLoaded();
      try {
        const list = await listEstimates();
        if (signal.aborted) return;
        this.figures = estimateFor(list, ticket.instanceId, ticket.issueKey);
        this.paintLoaded();
      } catch {
        // The bar stays undrawn, as in the entry dialog.
      }
    } catch (error) {
      if (signal.aborted) return;
      this.state = {
        kind: "failed",
        message: `Could not read ${ticket.issueKey}: ${messageOf(error)}`,
      };
      this.paint(null);
    }
  }
}

customElements.define("that-ticket-details", ThatTicketDetails);

export function openTicketDetails(t: DetailsTicket): void {
  if (document.querySelector("that-ticket-details") !== null) return;
  const host = new ThatTicketDetails();
  host.ticket = t;
  document.body.append(host);
}
