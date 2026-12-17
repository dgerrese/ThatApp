import type {
  ApiErrorBody,
  CommentPage,
  ConnectionTest,
  EntriesResponse,
  Entry,
  EntryDraft,
  EntryEdit,
  ExpectedTimer,
  Instance,
  InstanceList,
  InstanceDraft,
  IssueDetails,
  IssueHit,
  IssueSearchResponse,
  IssuesResponse,
  Pin,
  PushResponse,
  StartTimerResponse,
  StopChoice,
  StopTimerResponse,
  TicketEstimate,
  TimerStateResponse,
  VersionStatus,
  WeekFetchResponse,
  WeekRollup,
} from "./types";

/**
 * A failed API call. The code is what callers branch on: a rejected credential
 * and an unreachable host both fail a connection test and need different words,
 * and matching on message text would break the moment one is reworded.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/** A response body plus when it was cached: null for one that came off the wire. */
export type Cached<T> = { value: T; cachedAt: Date | null };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await requestWithMeta<T>(path, init)).value;
}

async function requestWithMeta<T>(path: string, init?: RequestInit): Promise<Cached<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch (error) {
    // A caller-initiated abort (type-ahead superseding its own previous
    // request) is not a reachability failure. Rethrow it as-is so the caller
    // can recognise its own AbortError instead of meeting a wrapped
    // ApiError that reads exactly like a real outage.
    if (init?.signal?.aborted) throw error;
    throw new ApiError(0, "network_error", "Could not reach the dashboard server.");
  }

  if (!response.ok) {
    throw new ApiError(response.status, ...(await errorFrom(response)));
  }

  const cachedAtHeader = response.headers.get("X-THAT-Cached-At");
  const parsedCachedAt = cachedAtHeader === null ? null : new Date(cachedAtHeader);
  // A present-but-unparseable header must not become a truthy Invalid Date:
  // unreachable while the worker is the only producer (it always writes
  // toISOString()), but the view trusts this value without re-checking it.
  const cachedAt = parsedCachedAt && Number.isNaN(parsedCachedAt.getTime()) ? null : parsedCachedAt;

  if (response.status === 204) {
    return { value: undefined as T, cachedAt };
  }

  return { value: (await response.json()) as T, cachedAt };
}

/** Reads the server's {code, message} envelope, falling back when a proxy or crash returns something else. */
async function errorFrom(response: Response): Promise<[string, string]> {
  try {
    const body = (await response.json()) as Partial<ApiErrorBody>;
    if (body.code && body.message) {
      return [body.code, body.message];
    }
  } catch {
    // Fall through to the generic message below.
  }

  return ["unexpected", `The server returned ${response.status}.`];
}

export function listInstances(): Promise<InstanceList> {
  return request<InstanceList>("/api/instances");
}

export function setInstanceOrder(ids: number[]): Promise<void> {
  return request<void>("/api/instances/order", { method: "PUT", body: JSON.stringify({ ids }) });
}

export function createInstance(draft: InstanceDraft): Promise<Instance> {
  return request<Instance>("/api/instances", {
    method: "POST",
    body: JSON.stringify(draft),
  });
}

export function updateInstance(id: number, draft: InstanceDraft): Promise<Instance> {
  return request<Instance>(`/api/instances/${id}`, {
    method: "PATCH",
    body: JSON.stringify(draft),
  });
}

export function deleteInstance(id: number): Promise<void> {
  return request<void>(`/api/instances/${id}`, { method: "DELETE" });
}

export function testInstance(id: number): Promise<ConnectionTest> {
  return request<ConnectionTest>(`/api/instances/${id}/test`, { method: "POST" });
}

export async function listEstimates(): Promise<TicketEstimate[]> {
  return (await request<{ estimates: TicketEstimate[] }>("/api/estimates")).estimates;
}

export function listIssues(): Promise<Cached<IssuesResponse>> {
  return requestWithMeta<IssuesResponse>("/api/issues");
}

export function listPins(options?: { refresh?: boolean }): Promise<Cached<Pin[]>> {
  return requestWithMeta<Pin[]>(options?.refresh === true ? "/api/pins?refresh=1" : "/api/pins");
}

export function createPin(instanceId: number, issueKey: string): Promise<Pin> {
  return request<Pin>("/api/pins", {
    method: "POST",
    body: JSON.stringify({ instanceId, issueKey }),
  });
}

export function deletePin(id: number): Promise<void> {
  return request<void>(`/api/pins/${id}`, { method: "DELETE" });
}

/**
 * The signal is required rather than optional: type-ahead is the first place in
 * this app where a second request can overtake the first, and the last response
 * to arrive is not reliably the last one asked for.
 */
export function searchIssues(query: string, signal: AbortSignal): Promise<IssueSearchResponse> {
  return request<IssueSearchResponse>(`/api/issues/search?q=${encodeURIComponent(query)}`, {
    signal,
  });
}

/** The one issue `issueKey` names on `instanceId`: `q=<key>` takes the server's
 *  exact-key path, and the match is on instance AND key. Errors and aborts propagate. */
export async function lookUpIssue(
  instanceId: number,
  issueKey: string,
  signal: AbortSignal,
): Promise<IssueHit | undefined> {
  const { results } = await searchIssues(issueKey, signal);

  return results.find((hit) => hit.instanceId === instanceId && hit.key === issueKey);
}

export function getIssueDetails(
  instanceId: number,
  issueKey: string,
  signal: AbortSignal,
): Promise<IssueDetails> {
  return request<IssueDetails>(`/api/issues/${instanceId}/${encodeURIComponent(issueKey)}`, {
    signal,
  });
}

export function getIssueComments(
  instanceId: number,
  issueKey: string,
  startAt: number,
  signal: AbortSignal,
): Promise<CommentPage> {
  return request<CommentPage>(
    `/api/issues/${instanceId}/${encodeURIComponent(issueKey)}/comments?startAt=${startAt}`,
    { signal },
  );
}

/**
 * Every entry in an inclusive range of local days, oldest first. Both bounds
 * default to today resolved in THAT_TIMEZONE, so the ordinary call is bare and
 * the browser never computes a date — which is the whole reason the day
 * boundary is the server's to decide.
 */
export function listEntries(range?: { from: string; to: string }): Promise<EntriesResponse> {
  const query = range ? `?from=${range.from}&to=${range.to}` : "";

  return request<EntriesResponse>(`/api/entries${query}`);
}

/** An absent `day` on the draft is dropped by JSON.stringify rather than
 *  sent as null, which is what leaves the server's own "day absent means
 *  today" default in charge. */
export function createEntry(draft: EntryDraft): Promise<Entry> {
  return request<Entry>("/api/entries", {
    method: "POST",
    body: JSON.stringify(draft),
  });
}

export function updateEntry(id: number, edit: EntryEdit): Promise<Entry> {
  return request<Entry>(`/api/entries/${id}`, {
    method: "PATCH",
    body: JSON.stringify(edit),
  });
}

export function deleteEntry(id: number): Promise<void> {
  return request<void>(`/api/entries/${id}`, { method: "DELETE" });
}

/** Takes back a delete that is waiting for the push (CB#280), answering with the
 *  entry in the push state it had before. */
export function restoreEntry(id: number): Promise<Entry> {
  return request<Entry>(`/api/entries/${id}/restore`, { method: "POST" });
}

/**
 * A Monday-to-Sunday rollup, pre-aggregated. An absent `start` means the current
 * week's Monday resolved in THAT_TIMEZONE — the same reason listEntries' bounds
 * default server-side, so the browser never works out which week it is in.
 */
export function getWeek(start?: string): Promise<WeekRollup> {
  const query = start === undefined ? "" : `?start=${encodeURIComponent(start)}`;

  return request<WeekRollup>(`/api/week${query}`);
}

export function pushDay(day?: string): Promise<PushResponse> {
  const query = day === undefined ? "" : `?day=${encodeURIComponent(day)}`;

  return request<PushResponse>(`/api/push${query}`, { method: "POST" });
}

export function getVersion(): Promise<VersionStatus> {
  return request<VersionStatus>("/api/version");
}

export function getTimer(): Promise<TimerStateResponse> {
  return request<TimerStateResponse>("/api/timer");
}

/** The wire contract names exactly these three fields, not the tab's whole run (CB#226). */
function expectedBody(expected?: ExpectedTimer): ExpectedTimer | undefined {
  return (
    expected && {
      instanceId: expected.instanceId,
      issueKey: expected.issueKey,
      startedAt: expected.startedAt,
    }
  );
}

/** `choice` is how to close the timer already running, which the server
 *  requires when one runs on the same day; `expected` is the run that choice
 *  was confirmed for (CB#226). */
export function startTimer(
  instanceId: number,
  issueKey: string,
  choice?: StopChoice,
  expected?: ExpectedTimer,
): Promise<StartTimerResponse> {
  return request<StartTimerResponse>("/api/timer/start", {
    method: "POST",
    body: JSON.stringify({ instanceId, issueKey, ...choice, expected: expectedBody(expected) }),
  });
}

export function stopTimer(choice: StopChoice, expected: ExpectedTimer): Promise<StopTimerResponse> {
  return request<StopTimerResponse>("/api/timer/stop", {
    method: "POST",
    body: JSON.stringify({ ...choice, expected: expectedBody(expected) }),
  });
}

/** Pulls a week's worklogs in. `start` is the Monday the week begins on, and
 *  omitting it fetches the current week — the same default, resolved in the
 *  same place, that `getWeek` leaves to the server. */
export function fetchWeek(start?: string): Promise<WeekFetchResponse> {
  const query = start === undefined ? "" : `?start=${encodeURIComponent(start)}`;

  return request<WeekFetchResponse>(`/api/week/fetch${query}`, { method: "POST" });
}
