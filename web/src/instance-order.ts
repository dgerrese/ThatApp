import { parseKey } from "./table-sort.ts";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The twin of compareIssueKeys in internal/server/key_order.go: the project by
 * code unit, then the issue number by value. A key with no numeric tail sorts
 * after every key that has one; two such keys, or a numeric tie (ABC-01,
 * ABC-1), compare by code unit, which keeps the order transitive. Both tests
 * share one case table, and the Week merge depends on the two agreeing.
 */
// ponytail: numeric tails past 2^53 (TS) or the int range (Go) compare differently in the two twins; real Jira issue numbers never get near that. Parse as big integers if one ever does.
export function compareIssueKeys(a: string, b: string): number {
  const parsedA = parseKey(a);
  const parsedB = parseKey(b);
  if ((parsedA === null) !== (parsedB === null)) return parsedA === null ? 1 : -1;
  if (parsedA !== null && parsedB !== null) {
    const project = byCodeUnit(parsedA.project, parsedB.project);
    if (project !== 0) return project;
    const number = parsedA.number - parsedB.number;
    if (number !== 0) return number;
  }
  return byCodeUnit(a, b);
}

export interface InstanceKeyed {
  instancePosition: number;
  issueKey: string;
}

/** Orders by the instance's display position, then compareIssueKeys. */
export function compareByInstanceThenKey(a: InstanceKeyed, b: InstanceKeyed): number {
  return a.instancePosition - b.instancePosition || compareIssueKeys(a.issueKey, b.issueKey);
}
