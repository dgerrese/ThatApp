import { totalFigure } from "./format.ts";
import type { Entry, TicketEstimate } from "./types.ts";

export interface BarSegment {
  part: "jira" | "unpushed" | "this";
  from: number;
  to: number;
}

/** Null means Jira was never read for the ticket. */
export function estimateFor(
  list: readonly TicketEstimate[],
  instanceId: number,
  issueKey: string,
): TicketEstimate | null {
  return list.find((t) => t.instanceId === instanceId && t.issueKey === issueKey) ?? null;
}

/** The figures with one entry taken out, so a dialog can add that entry's new seconds back. */
export function withoutEntry(figures: TicketEstimate, entry: Entry): TicketEstimate {
  const out = { ...figures };
  if (entry.pushState === "pushed") {
    out.inJiraSeconds = Math.max(0, out.inJiraSeconds - entry.seconds);
  } else if (entry.pushState !== "deleted") {
    out.notPushedSeconds = Math.max(0, out.notPushedSeconds - entry.seconds);
  }

  return out;
}

export function dialogBarLayout(
  estimate: number,
  jira: number,
  unpushed: number,
  thisEntry: number,
): { segments: BarSegment[]; estimateAt: number; overSeconds: number; leftSeconds: number } {
  const total = jira + unpushed + thisEntry;
  const scale = Math.max(estimate, total);
  if (scale === 0) {
    return { segments: [], estimateAt: 1, overSeconds: 0, leftSeconds: 0 };
  }

  const segments: BarSegment[] = [];
  let start = 0;
  for (const [part, seconds] of [
    ["jira", jira],
    ["unpushed", unpushed],
    ["this", thisEntry],
  ] as const) {
    const end = start + seconds;
    if (seconds > 0) {
      const cuts = start < estimate && estimate < end ? [start, estimate, end] : [start, end];
      for (let i = 1; i < cuts.length; i++) {
        segments.push({ part, from: (cuts[i - 1] ?? 0) / scale, to: (cuts[i] ?? 0) / scale });
      }
    }
    start = end;
  }

  return {
    segments,
    estimateAt: estimate / scale,
    overSeconds: Math.max(0, total - estimate),
    leftSeconds: Math.max(0, estimate - total),
  };
}

export function rowBarLayout(
  estimate: number,
  logged: number,
): { loggedTo: number; overFrom: number; overTo: number } {
  const scale = Math.max(estimate, logged);
  if (scale === 0) {
    return { loggedTo: 0, overFrom: 0, overTo: 0 };
  }
  const within = Math.min(estimate, logged) / scale;

  return { loggedTo: within, overFrom: within, overTo: logged / scale };
}

export function estimateLine(
  estimate: number,
  total: number,
): { over: boolean; figure: string; estimate: string } {
  return {
    over: total > estimate,
    figure: totalFigure(Math.abs(estimate - total)),
    estimate: totalFigure(estimate),
  };
}

export function rowBarWords(estimate: number, logged: number): { tooltip: string; label: string } {
  const line = estimateLine(estimate, logged);
  const rest = `${line.figure} ${line.over ? "over" : "left of"} the ${line.estimate} estimate`;
  const head = `${totalFigure(logged)} logged`;

  return { tooltip: `${head} · ${rest}`, label: `${head}, ${rest}.` };
}

export function dialogBarLabel(
  jira: number,
  unpushed: number,
  third?: { seconds: number; word: string },
): string {
  const parts = [`${totalFigure(jira)} in Jira`, `${totalFigure(unpushed)} not pushed`];
  if (third !== undefined) {
    parts.push(`${totalFigure(third.seconds)} ${third.word}`);
  }

  return `Time logged: ${parts.join(", ")}.`;
}
