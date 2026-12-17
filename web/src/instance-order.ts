import { parseKey } from "./table-sort.ts";
import type { Entry, WeekRow } from "./types.ts";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The twin of compareIssueKeys in internal/server/key_order.go: the project by
 * code unit, then the issue number by value. A key with no numeric tail sorts
 * after every key that has one; two such keys, or a numeric tie (ABC-01,
 * ABC-1), compare by code unit, which keeps the order transitive. Both tests
 * read one case file, issue-key-order-cases.json, and the Week merge depends on
 * the two agreeing.
 */
// ponytail: assumes ASCII keys (issueKeyPattern, internal/server/issue_search.go:28), where Go's UTF-8 byte order and JS's UTF-16 code-unit order agree. A digits-only tail past Go's int range fails Atoi, so Go treats the key as having no number while TS keeps an imprecise one (exact only to 2^53); from about 309 digits TS gets Infinity - Infinity = NaN. Real Jira keys reach neither limit. Compare by rune and parse as big integers if one ever does.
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

const issueId = (instanceId: number, issueKey: string): string =>
  `${String(instanceId)}:${issueKey}`;

/** What a search result needs to draw an empty Week row. */
export interface AddedRow {
  instanceId: number;
  instanceName: string;
  instancePosition: number;
  instanceColourSlot: number;
  issueKey: string;
  summary: string;
  url: string;
}

/** A row with nothing logged: seven empty cells, which the grid draws as an
 *  ordinary row with an empty day, and no pushState to mark. */
function syntheticRow(added: AddedRow): WeekRow {
  return {
    instanceId: added.instanceId,
    instanceName: added.instanceName,
    instancePosition: added.instancePosition,
    instanceColourSlot: added.instanceColourSlot,
    issueKey: added.issueKey,
    summary: added.summary,
    url: added.url,
    cells: Array.from({ length: 7 }, () => ({ seconds: 0, pushState: null })),
    seconds: 0,
  };
}

/**
 * The rollup's own rows, plus a synthetic one for every ticket added by
 * search that the rollup does not already carry for real. Pure — `added` is
 * only read. An add lasts until the view is left, so nothing here ever drops a
 * key: once a ticket's last entry is deleted, the next read finds it missing
 * from `rows` and this puts the empty row straight back. A synthetic row takes
 * the place the server's rollup would give a real one.
 */
export function mergeWeekRows(rows: WeekRow[], added: Map<string, AddedRow>): WeekRow[] {
  const known = new Set(rows.map((row) => issueId(row.instanceId, row.issueKey)));
  const extra = [...added.values()].filter(
    (ticket) => !known.has(issueId(ticket.instanceId, ticket.issueKey)),
  );
  if (extra.length === 0) return rows;

  return [...rows, ...extra.map(syntheticRow)].sort(compareByInstanceThenKey);
}

/** One issue an entry names that has no row anywhere else on Today. */
export interface OffListIssue {
  instanceId: number;
  instanceName: string;
  instancePosition: number;
  instanceColourSlot: number;
  issueKey: string;
}

/** The entries whose ticket `isListed` rejects, one per instance and key, in manual instance order, then natural key order. */
export function offListIssuesFrom(
  entries: Entry[],
  isListed: (entry: Entry) => boolean,
): OffListIssue[] {
  const seen = new Map<string, OffListIssue>();
  for (const entry of entries) {
    const id = issueId(entry.instanceId, entry.issueKey);
    if (seen.has(id) || isListed(entry)) continue;

    seen.set(id, {
      instanceId: entry.instanceId,
      instanceName: entry.instanceName,
      instancePosition: entry.instancePosition,
      instanceColourSlot: entry.instanceColourSlot,
      issueKey: entry.issueKey,
    });
  }

  return [...seen.values()].sort(compareByInstanceThenKey);
}
