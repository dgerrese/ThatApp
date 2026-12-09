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
    const instanceOk =
      effective.instances.length === 0 || effective.instances.includes(instance.id);
    const shownKeys = instance.rows
      .filter(
        (row) =>
          instanceOk &&
          (effective.statuses.length === 0 || effective.statuses.includes(statusKey(row.status))) &&
          (!effective.loggedToday || row.loggedToday),
      )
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
