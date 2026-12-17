// A hand-written mirror of the Go response structs. There is no shared type
// definition across the language boundary; the API is small enough that drift
// surfaces immediately in the UI.

export interface Instance {
  id: number;
  name: string;
  /** Empty when the instance was migrated from a gateway URL, which carries no recoverable site. */
  siteUrl: string;
  apiBaseUrl: string;
  email: string;
  createdAt: string;
  colourSlot: number;
  /** Present only when a hue was chosen. 0 is a hue, so test with `=== undefined`. */
  colourHue?: number;
}

export interface InstanceList {
  instances: Instance[];
  nextColourSlot: number;
}

export interface ConnectionTest {
  accountId: string;
  displayName: string;
}

/** The fields a create or update sends. An absent token means "keep the stored one". */
export interface InstanceDraft {
  name: string;
  siteUrl: string;
  email: string;
  token?: string;
  /** An absent hue means "no hue" on create and "keep the stored one" on update. */
  colourHue?: number;
}

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface Issue {
  key: string;
  summary: string;
  status: string;
  /** Empty when the instance has no site URL, which leaves nothing to link to. */
  url: string;
}

/** One instance's assigned issues, or the reason it has none. */
export interface InstanceIssues {
  id: number;
  name: string;
  /** Absent in a body the service worker cached before #28; no dot is drawn until the next read. */
  colourSlot?: number;
  /** The chosen hue (#33); absent when none was chosen. 0 is a hue. */
  colourHue?: number;
  issues: Issue[];
  error: ApiErrorBody | null;
}

export interface IssuesResponse {
  instances: InstanceIssues[];
}

export interface Pin {
  id: number;
  instanceId: number;
  instanceName: string;
  /** Absent in a pin the service worker cached before #28; no dot is drawn until the next read. */
  instanceColourSlot?: number;
  /** The chosen hue (#33); absent when none was chosen. 0 is a hue. */
  instanceColourHue?: number;
  key: string;
  summary: string;
  status: string;
  url: string;
  error: ApiErrorBody | null;
}

export interface IssueHit {
  instanceId: number;
  instanceName: string;
  instancePosition: number;
  instanceColourSlot: number;
  /** The chosen hue (#33); absent when none was chosen. 0 is a hue. */
  instanceColourHue?: number;
  key: string;
  summary: string;
  status: string;
  url: string;
}

export interface InstanceFailure {
  instanceId: number;
  instanceName: string;
  error: ApiErrorBody;
}

export interface IssueSearchResponse {
  results: IssueHit[];
  errors: InstanceFailure[];
}

/**
 * One logged entry, as the dialog and the rail read it. `day` and `startedAt`
 * are stamped by the server and never sent by the browser, which is what keeps
 * the day boundary answerable in THAT_TIMEZONE with no browser open.
 *
 * `startedAt` is RFC 3339 already converted to that zone — read the wall clock
 * out of the string rather than through Date, which would re-convert it to
 * whatever zone this browser happens to be in.
 */
export interface Entry {
  id: number;
  instanceId: number;
  instanceName: string;
  /** 0-based index into the instance list's display order. */
  instancePosition: number;
  /** The instance's stored colour slot (#28) — what instanceHue keys its dot off. */
  instanceColourSlot: number;
  /** The chosen hue (#33), which beats the slot; absent when none was chosen. 0 is a hue. */
  instanceColourHue?: number;
  issueKey: string;
  day: string;
  startedAt: string;
  seconds: number;
  comment: string;
  /** Derived server-side from worklog_id, deleted_at, pushed_at and updated_at — never stored.
   *  `deleted` is a delete waiting for the push (CB#280): shown, restorable, and counted in no total. */
  pushState: "unpushed" | "pushed" | "dirty" | "deleted";
}

/**
 * What GET /api/entries answers with. `today` is the date the server resolved
 * in THAT_TIMEZONE — the same value in a ranged read or a bare one, since a
 * dialog with no day of its own to name is why it is here at all.
 */
export interface EntriesResponse {
  today: string;
  entries: Entry[];
}

/**
 * The fields a create sends. The server stamps the rest — `startedAt` always,
 * from its own clock when `day` is absent. An absent `day` means today.
 */
export interface EntryDraft {
  instanceId: number;
  issueKey: string;
  day?: string;
  seconds: number;
  comment: string;
}

/**
 * The fields an edit sends. Both optional, because the API tells an absent
 * field from a cleared one: an omitted comment keeps what is stored, and an
 * empty string erases it. `startedAt` is not here and never will be.
 */
export interface EntryEdit {
  seconds?: number;
  comment?: string;
}

export interface PushResult {
  entryId: number;
  issueKey: string;
  instanceId: number;
  status: "pushed" | "skipped" | "failed" | "deleted";
  worklogId?: string;
  error?: { code: string; message: string };
}

export interface PushResponse {
  day: string;
  results: PushResult[];
}

/** One entry a fetch declined to overwrite, because it holds unpushed changes. */
export interface KeptLocal {
  day: string;
  issueKey: string;
  instanceId: number;
}

/** One instance that could not be read. The others still applied their results. */
export interface FetchFailure {
  instanceId: number;
  instanceName: string;
  error: ApiErrorBody;
}

/**
 * What a finished fetch did. Counts for what it changed, names for what needs
 * the user: a count of entries left alone could not be turned back into a list,
 * and a clean run reports no list at all.
 */
export interface WeekFetchResponse {
  start: string;
  end: string;
  created: number;
  updated: number;
  keptLocal: KeptLocal[];
  failures: FetchFailure[];
}

/**
 * One ticket's time on one day. `pushState` is null exactly when the cell is
 * empty, which keeps "nothing logged" from becoming a fourth state. A cell holding
 * only pending deletes has `seconds: 0` and `pushState: "deleted"`.
 */
export interface WeekCell {
  seconds: number;
  pushState: "unpushed" | "pushed" | "dirty" | "deleted" | null;
}

export interface WeekDay {
  day: string;
  seconds: number;
  pushState: "unpushed" | "pushed" | "dirty" | "deleted" | null;
}

export interface WeekRow {
  instanceId: number;
  instanceName: string;
  /** 0-based index into the instance list's display order. */
  instancePosition: number;
  /** The instance's stored colour slot (#28) — what instanceHue keys its dot off. */
  instanceColourSlot: number;
  /** The chosen hue (#33), which beats the slot; absent when none was chosen. 0 is a hue. */
  instanceColourHue?: number;
  issueKey: string;
  /** Empty when the instance has no site URL, which leaves nothing to link to. */
  url: string;
  /** Empty when the server has none cached; Week looks it up when the grid draws. */
  summary: string;
  /** Exactly seven, index-aligned with the rollup's `days`. */
  cells: WeekCell[];
  seconds: number;
}

/** The one timer the server runs. The browser computes elapsed time from
 *  `startedAt` itself, so there is no server tick to render. */
export interface RunningTimer {
  instanceId: number;
  instanceName: string;
  /** 0-based index into the instance list's display order. */
  instancePosition: number;
  /** The instance's stored colour slot (#28) — what instanceHue keys its dot off. */
  instanceColourSlot: number;
  /** The chosen hue (#33), which beats the slot; absent when none was chosen. 0 is a hue. */
  instanceColourHue?: number;
  issueKey: string;
  startedAt: string;
}

/** What GET /api/timer and POST /api/timer/start answer with. `stopped` is
 *  the entry a midnight close or a switch just produced, if any. */
export interface TimerStateResponse {
  running: RunningTimer | null;
  stopped: Entry | null;
}

export type Rounding = "up" | "down";

/** What the stop dialog confirmed: which way to round, and the worklog comment. */
export interface StopChoice {
  round: Rounding;
  comment: string;
}

/** The run a stop or switch was confirmed for, so the server can refuse it
 *  once another tab has changed the timer (CB#226). */
export type ExpectedTimer = Pick<RunningTimer, "instanceId" | "issueKey" | "startedAt">;

/** What POST /api/timer/start answers with. `discarded` is true when a timer
 *  was running and the rounding confirmed for it came to zero. */
export interface StartTimerResponse {
  running: RunningTimer | null;
  stopped: Entry | null;
  discarded: boolean;
}

/** What POST /api/timer/stop answers with. `discarded` is true when a timer
 *  was running and the rounding confirmed for it came to zero. */
export interface StopTimerResponse {
  stopped: Entry | null;
  discarded: boolean;
}

export interface WeekRollup {
  start: string;
  end: string;
  /** The Mondays either side, resolved server-side so the browser derives no date. */
  prevStart: string;
  nextStart: string;
  /** ISO 8601 week number of `start`, from Go's time.ISOWeek() — the browser
   *  never computes one, because ISO week numbering goes wrong in hand-written
   *  TypeScript exactly at year boundaries. */
  weekNumber: number;
  days: WeekDay[];
  rows: WeekRow[];
  seconds: number;
}

/** GET /api/version: the running build and what the server's last check against GitHub found. */
export type VersionStatus = {
  version: string;
  latest: { version: string; url: string } | null;
  error: string;
};

/** One ticket's original estimate against the time logged on it. Null estimate: Jira holds none. */
export interface TicketEstimate {
  instanceId: number;
  issueKey: string;
  estimateSeconds: number | null;
  inJiraSeconds: number;
  notPushedSeconds: number;
}

export interface IssueDetails {
  instanceId: number;
  issueKey: string;
  summary: string;
  status: string;
  priority: string;
  reporter: { accountId: string; displayName: string } | null;
  descriptionHtml: string;
  siteUrl: string;
  url: string;
}

export interface IssueComment {
  id: string;
  author: { accountId: string; displayName: string } | null;
  created: string; // RFC 3339
  bodyHtml: string;
}

export interface CommentPage {
  startAt: number;
  total: number;
  comments: IssueComment[];
}

export interface DetailsTicket {
  instanceId: number;
  issueKey: string;
  instanceName: string;
  instanceColourSlot?: number;
  instanceColourHue?: number;
  summary?: string;
}
