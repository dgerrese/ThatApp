import { alertFor } from "./alert.ts";
import { paintAvatar } from "./avatar.ts";
import { clockTime, MONTHS } from "./format.ts";
import { renderedDescription } from "./rendered-html.ts";
import type { CommentPage, IssueComment } from "./types.ts";

export type CommentsState =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | {
      kind: "loaded";
      comments: IssueComment[];
      total: number;
      more: "idle" | "loading" | { failed: string };
    };

const PAGE_SIZE = 10;
const LABEL = "text-[11.5px] font-bold tracking-[0.14em] uppercase text-ink-muted";
const MUTED = "text-sm text-ink-muted";

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "always" });
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/**
 * A comment's moment, browser-local like `clockTime`: "just now", "2 hours ago",
 * "today, 09:05", "yesterday, 16:40", "4 Nov, 17:15", "31 Dec 2025, 09:00".
 * Yesterday is the previous calendar date, never `now - 24h`: a DST night is
 * 23 or 25 hours long. The month is sliced from `MONTHS` because
 * `Intl.DateTimeFormat("en-GB")` spells September "Sept".
 */
export function commentTime(created: Date, now: Date): string {
  const age = now.getTime() - created.getTime();
  if (age < MINUTE_MS) return "just now";
  // 4 hours is the largest limit that keeps the drawing's "3 hours ago" beside "today, 09:05".
  if (age < 4 * HOUR_MS) {
    return age < HOUR_MS
      ? RELATIVE.format(-Math.floor(age / MINUTE_MS), "minute")
      : RELATIVE.format(-Math.floor(age / HOUR_MS), "hour");
  }

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const clock = clockTime(created);
  if (sameDay(created, now)) return `today, ${clock}`;
  if (sameDay(created, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) {
    return `yesterday, ${clock}`;
  }
  const date = `${String(created.getDate())} ${MONTHS[created.getMonth()]?.slice(0, 3) ?? ""}`;

  return created.getFullYear() === now.getFullYear()
    ? `${date}, ${clock}`
    : `${date} ${String(created.getFullYear())}, ${clock}`;
}

export function countLabel(shown: number, total: number): string {
  if (total === 0) return "";

  return shown < total ? `${shown} of ${total}` : String(total);
}

export function olderLabel(shown: number, total: number): string | null {
  const n = Math.min(PAGE_SIZE, total - shown);
  if (n <= 0) return null;

  return `Show ${n} older comment${n === 1 ? "" : "s"}`;
}

/**
 * Skips ids already shown. A page that adds nothing ends the paging by making
 * `total` the number shown, so "Show older" does not ask for the same offset forever.
 */
export function appendPage(
  shown: IssueComment[],
  page: CommentPage,
): { comments: IssueComment[]; total: number } {
  const have = new Set(shown.map((x) => x.id));
  // ponytail: offset paging, so a comment deleted between pages can skip one older comment;
  // a cursor would need Jira's POST /rest/api/3/comment/list.
  const fresh = page.comments.filter((x) => !have.has(x.id));

  return {
    comments: [...shown, ...fresh],
    total: fresh.length === 0 ? shown.length : page.total,
  };
}

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);

  return node;
}

/** One built item per comment: a repaint moves it, so earlier comments' images are not loaded again. */
const built = new WeakMap<IssueComment, HTMLElement>();

function commentItem(
  comment: IssueComment,
  ctx: { instanceId: number; siteUrl: string; now: Date },
): HTMLElement {
  const item = el("li", "flex gap-3");
  item.dataset["commentId"] = comment.id;
  item.tabIndex = -1;

  const author = comment.author;
  if (author !== null && author.accountId !== "") {
    const avatar = document.createElement("span");
    paintAvatar(avatar, author.accountId, author.displayName);
    avatar.classList.add("that-avatar-lg");
    item.append(avatar);
  }

  const time = el(
    "time",
    "text-ink-muted text-[12.5px]",
    commentTime(new Date(comment.created), ctx.now),
  );
  time.setAttribute("datetime", comment.created);
  const head = el(
    "div",
    "flex items-baseline gap-2.5 text-[13px]",
    el("b", "font-bold text-ink", author?.displayName ?? "Anonymous"),
    time,
  );
  const body = el("div", "that-rich that-comment");
  body.append(renderedDescription(comment.bodyHtml, ctx.instanceId, ctx.siteUrl));
  item.append(el("div", "min-w-0", head, body));
  built.set(comment, item);

  return item;
}

function retryPair(message: string, retry: () => void): HTMLElement[] {
  const button = document.createElement("that-button");
  button.setAttribute("label", "Retry");
  button.setAttribute("variant", "secondary");
  button.classList.add("mt-3", "block");
  button.addEventListener("click", retry);

  return [alertFor("error", `Could not read the comments: ${message}`), button];
}

export function paintComments(
  section: HTMLElement,
  state: CommentsState,
  ctx: { instanceId: number; siteUrl: string; now: Date },
  on: { retry(): void; more(): void },
): void {
  const hadFocus = section.contains(document.activeElement);
  const onHeading = hadFocus && document.activeElement?.tagName === "H3";
  const height = section.offsetHeight;
  section.className = "pt-4";
  const heading = el("h3", `${LABEL} mb-2`, "Comments");
  heading.tabIndex = -1;
  const parts: HTMLElement[] = [heading];
  const fresh: HTMLElement[] = [];

  if (state.kind === "loading") {
    parts.push(el("p", MUTED, "Loading comments…"));
  } else if (state.kind === "failed") {
    parts.push(...retryPair(state.message, on.retry));
  } else {
    const count = countLabel(state.comments.length, state.total);
    if (count !== "") {
      // The space text node gives the heading its accessible name "Comments 10 of 14"; ml-1.5 (6px) after that space makes the 10px gap the drawing has.
      heading.append(" ", el("span", "ml-1.5 tracking-normal normal-case font-normal", count));
    }
    if (state.comments.length === 0) {
      parts.push(el("p", MUTED, "No comments."));
    } else {
      const items = state.comments.map((comment) => {
        let item = built.get(comment);
        if (item === undefined) {
          item = commentItem(comment, ctx);
          fresh.push(item);
        }

        return item;
      });
      parts.push(el("ul", "flex flex-col gap-3.5", ...items));
    }
    const label = olderLabel(state.comments.length, state.total);
    if (typeof state.more === "object") {
      parts.push(...retryPair(state.more.failed, on.more));
    } else if (label !== null) {
      const button = el(
        "button",
        "mt-3 py-1.5 text-primary text-[13px] font-bold cursor-pointer hover:underline",
        label,
      );
      button.setAttribute("type", "button");
      button.dataset["older"] = "";
      if (state.more === "loading") button.setAttribute("aria-disabled", "true");
      button.addEventListener("click", on.more);
      parts.push(button);
    }
  }

  section.replaceChildren(...parts);
  // A shorter section would clamp the scroll area's scrollTop and it never comes back.
  const reloading =
    state.kind === "loading" || (state.kind === "loaded" && state.more === "loading");
  section.style.minHeight = reloading ? `${height}px` : "";
  if (hadFocus && !section.contains(document.activeElement)) {
    // Focus the heading was holding (a Retry just pressed) goes to the first comment once there is one.
    const target = onHeading
      ? (fresh[0] ?? heading)
      : (section.querySelector<HTMLElement>("[data-older]") ??
        section.querySelector<HTMLElement>("that-button button") ??
        fresh[0] ??
        heading);
    target.focus();
  }
}
