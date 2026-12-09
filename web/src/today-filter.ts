export interface FilterRow {
  key: string;
  status: string;
  loggedToday: boolean;
}
export interface FilterInstance {
  id: number;
  name: string;
  failed: boolean;
  rows: FilterRow[];
}
export interface FilterChoice {
  statuses: string[];
  instances: number[];
  loggedToday: boolean;
}
export interface StatusOption {
  key: string;
  label: string;
}
export interface FilterOptions {
  statuses: StatusOption[];
  instances: { id: number; name: string }[];
}
export interface CardFilter {
  visible: boolean;
  shownKeys: string[];
  total: number;
}
export interface FilterResult {
  active: number;
  shown: number;
  total: number;
  cards: Map<number, CardFilter>;
}

export const NO_FILTER: FilterChoice = { statuses: [], instances: [], loggedToday: false };

export function statusKey(status: string): string {
  return status.toLowerCase();
}

const KNOWN_STATUSES = ["To Do", "In Progress", "In Review", "Blocked"];

export function filterOptions(instances: readonly FilterInstance[]): FilterOptions {
  const seen = new Map<string, string>();
  for (const instance of instances) {
    for (const row of instance.rows) {
      const key = statusKey(row.status);
      if (!seen.has(key)) seen.set(key, row.status);
    }
  }

  const statuses: StatusOption[] = [];
  for (const label of KNOWN_STATUSES) {
    if (seen.delete(statusKey(label))) statuses.push({ key: statusKey(label), label });
  }
  for (const [key, label] of seen) statuses.push({ key, label });

  return {
    statuses,
    instances: instances
      .filter((instance) => instance.rows.length > 0)
      .map(({ id, name }) => ({ id, name })),
  };
}

/** The stored choice limited to what the list offers: a choice for something absent is stale and
 *  constrains nothing. */
function effectiveChoice(instances: readonly FilterInstance[], choice: FilterChoice): FilterChoice {
  const options = filterOptions(instances);
  const statuses = new Set(options.statuses.map((s) => s.key));
  const ids = new Set(options.instances.map((i) => i.id));
  return {
    statuses: choice.statuses.filter((key) => statuses.has(key)),
    instances: choice.instances.filter((id) => ids.has(id)),
    loggedToday: choice.loggedToday,
  };
}

type Section = "status" | "instance" | "loggedToday";

/** The one matching rule. `except` leaves a section's own choice out, for its counts. */
function rowPasses(
  effective: FilterChoice,
  instanceId: number,
  row: FilterRow,
  except?: Section,
): boolean {
  return (
    (except === "instance" ||
      effective.instances.length === 0 ||
      effective.instances.includes(instanceId)) &&
    (except === "status" ||
      effective.statuses.length === 0 ||
      effective.statuses.includes(statusKey(row.status))) &&
    (except === "loggedToday" || !effective.loggedToday || row.loggedToday)
  );
}

export function applyFilter(
  instances: readonly FilterInstance[],
  choice: FilterChoice,
): FilterResult {
  const effective = effectiveChoice(instances, choice);
  const active =
    effective.statuses.length + effective.instances.length + (effective.loggedToday ? 1 : 0);
  const cards = new Map<number, CardFilter>();
  let shown = 0;
  let total = 0;

  for (const instance of instances) {
    const shownKeys = instance.rows
      .filter((row) => rowPasses(effective, instance.id, row))
      .map((row) => row.key);
    shown += shownKeys.length;
    total += instance.rows.length;
    cards.set(instance.id, {
      visible: instance.failed || active === 0 || shownKeys.length > 0,
      shownKeys,
      total: instance.rows.length,
    });
  }

  return { active, shown, total, cards };
}

export interface ChoiceCounts {
  statuses: Map<string, number>;
  instances: Map<number, number>;
  loggedToday: number;
}
export type ChoiceChange =
  | { section: "status"; key: string }
  | { section: "instance"; id: number }
  | { section: "loggedToday" };
export type FilterRedraw = "cards" | "rows" | "counts";

export function countChoices(
  instances: readonly FilterInstance[],
  choice: FilterChoice,
): ChoiceCounts {
  const effective = effectiveChoice(instances, choice);
  const options = filterOptions(instances);
  const counts: ChoiceCounts = { statuses: new Map(), instances: new Map(), loggedToday: 0 };
  for (const { key } of options.statuses) counts.statuses.set(key, 0);
  for (const { id } of options.instances) counts.instances.set(id, 0);

  const bump = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const instance of instances) {
    for (const row of instance.rows) {
      if (rowPasses(effective, instance.id, row, "status"))
        bump(counts.statuses, statusKey(row.status));
      if (rowPasses(effective, instance.id, row, "instance")) bump(counts.instances, instance.id);
      if (rowPasses(effective, instance.id, row, "loggedToday") && row.loggedToday)
        counts.loggedToday++;
    }
  }
  return counts;
}

export function toggleChoice(
  choice: FilterChoice,
  change: ChoiceChange,
  on: boolean,
): FilterChoice {
  const set = <T>(list: readonly T[], item: T): T[] => {
    const rest = list.filter((x) => x !== item);
    return on ? [...rest, item] : rest;
  };
  switch (change.section) {
    case "status":
      return { ...choice, statuses: set(choice.statuses, statusKey(change.key)) };
    case "instance":
      return { ...choice, instances: set(choice.instances, change.id) };
    case "loggedToday":
      return { ...choice, loggedToday: on };
  }
}

export function parseFilterChoice(stored: string | null): FilterChoice {
  if (stored === null) return NO_FILTER;
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return NO_FILTER;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return NO_FILTER;
  const { statuses, instances, loggedToday } = value as Record<string, unknown>;
  return {
    statuses: Array.isArray(statuses)
      ? statuses.filter((s): s is string => typeof s === "string").map(statusKey)
      : [],
    instances: Array.isArray(instances)
      ? instances.filter((n): n is number => Number.isInteger(n))
      : [],
    loggedToday: loggedToday === true,
  };
}

export function serializeFilterChoice(choice: FilterChoice): string | null {
  const { statuses, instances, loggedToday } = choice;
  return statuses.length + instances.length === 0 && !loggedToday ? null : JSON.stringify(choice);
}

export function issueCountText(shown: number, total: number, filtered: boolean): string {
  const noun = total === 1 ? "issue" : "issues";
  return filtered ? `${shown} of ${total} ${noun}` : `${total} ${noun}`;
}

export function isLoggedToday(seconds: number | undefined, running: boolean): boolean {
  return (seconds ?? 0) > 0 || running;
}

export function diffFilter(prev: FilterResult | null, next: FilterResult): FilterRedraw {
  if (prev === null) return "cards";
  const visible = (r: FilterResult) =>
    [...r.cards]
      .filter(([, c]) => c.visible)
      .map(([id]) => id)
      .join(",");
  if (visible(prev) !== visible(next)) return "cards";
  for (const [id, card] of next.cards) {
    if (prev.cards.get(id)?.shownKeys.join("\n") !== card.shownKeys.join("\n")) return "rows";
  }
  return "counts";
}
