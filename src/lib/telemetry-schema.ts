// WHY: Allowlist the public document’s fields so telemetry can expose aggregate data only.

export const SCHEMA_VERSION = 2;

const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;
export const STALE_AFTER_MS = 3 * HOUR;
export const HOST_STALE_AFTER_MS = 48 * HOUR;
export const UNAVAILABLE_AFTER_MS = 7 * 24 * HOUR;

export const STATUSES = ['ok', 'stale', 'unavailable'] as const;
export const PRODUCERS = ['snapshot', 'scheduled'] as const;
export const HOSTS = ['macbook', 'mac-mini'] as const;
export const HARNESSES = ['Codex', 'Claude Code', 'Antigravity', 'OpenCode', 'Pi', 'Cursor', 'Gemini CLI', 'Other'] as const;
// WHY: The weekly chart's series: weekly buckets only, so it can't be drawn at the
// wrong spacing (and nothing finer than a day can ever be published).
export const BUCKETS = ['week'] as const;

export type Status = (typeof STATUSES)[number];
export type Host = (typeof HOSTS)[number];
export type Harness = (typeof HARNESSES)[number];

export type WeeklySeries = { bucket: (typeof BUCKETS)[number]; start: string; counts: number[] };

export type GithubSource = {
  status: Status;
  read_at: string | null;
  year?: number;
  contributions_ytd?: number;
  contributions_by_year?: Array<{ year: number; total: number }>;
  pull_requests_30d?: number;
  weekly_contributions?: WeeklySeries;
  accepted_decrease?: { previous: number; at: string };
};

export const WINDOW_TIME_ZONES = ['UTC'] as const;
export const WINDOW_DAYS = 30;

export type AgentHost = {
  host: Host;
  status: Status;
  read_at: string;
  since: string;
  sessions_30d: number;
  tokens_30d: number;
  window_30d?: { from: string; to: string; time_zone: (typeof WINDOW_TIME_ZONES)[number] };
  harness: Array<{ name: Harness; sessions: number }>;
  harness_30d?: Array<{ name: Harness; sessions: number }>;
};

export type AgentsSource = { status: Status; read_at: string | null; hosts: AgentHost[] };

export type TelemetryDocument = {
  schema: typeof SCHEMA_VERSION;
  generated_at: string;
  producer: (typeof PRODUCERS)[number];
  sources: { github: GithubSource; agents: AgentsSource };
};

export type Check<T> = { ok: true; value: T } | { ok: false; errors: string[] };

type Errors = string[];
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function keys(x: Record<string, unknown>, path: string, required: string[], optional: string[], e: Errors): boolean {
  const before = e.length;
  for (const k of required) if (!(k in x)) e.push(`${path}.${k}: missing`);
  for (const k of Object.keys(x)) if (!required.includes(k) && !optional.includes(k)) e.push(`${path}.${k}: not an allowed field`);
  return e.length === before;
}
function count(x: unknown, path: string, e: Errors): void {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0) e.push(`${path}: not a non-negative whole number`);
}
function oneOf(x: unknown, allowed: readonly string[], path: string, e: Errors): void {
  if (typeof x !== 'string' || !allowed.includes(x)) e.push(`${path}: not one of ${allowed.join(', ')}`);
}
function calendarDate(x: unknown): boolean {
  if (typeof x !== 'string' || !DATE.test(x)) return false;
  const d = new Date(`${x}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}
function date(x: unknown, path: string, e: Errors): void {
  if (!calendarDate(x)) e.push(`${path}: not a calendar date (YYYY-MM-DD)`);
}
function timestamp(x: unknown, path: string, e: Errors): void {
  if (typeof x !== 'string' || !TIMESTAMP.test(x) || !calendarDate(x.slice(0, 10)) || Number.isNaN(Date.parse(x))) {
    e.push(`${path}: not a UTC timestamp`);
  }
}
function list(x: unknown, path: string, max: number, e: Errors, each: (item: unknown, path: string) => void, min = 0): void {
  if (!Array.isArray(x)) return void e.push(`${path}: not a list`);
  if (x.length < min) e.push(`${path}: fewer than ${min} entries`);
  if (x.length > max) e.push(`${path}: more than ${max} entries`);
  x.forEach((item, i) => each(item, `${path}[${i}]`));
}
function head(x: Record<string, unknown>, path: string, e: Errors): boolean {
  oneOf(x.status, STATUSES, `${path}.status`, e);
  if (x.read_at === null && x.status !== 'unavailable') e.push(`${path}.read_at: only an unavailable source may have no reading`);
  else if (x.read_at !== null) timestamp(x.read_at, `${path}.read_at`, e);
  return x.status === 'unavailable';
}

function github(x: unknown, path: string, e: Errors): void {
  if (!isObject(x)) return void e.push(`${path}: not an object`);
  const data = ['year', 'contributions_ytd', 'contributions_by_year', 'pull_requests_30d', 'weekly_contributions'];
  const bare = head(x, path, e) && data.every((k) => !(k in x));
  if (!keys(x, path, bare ? ['status', 'read_at'] : ['status', 'read_at', ...data], ['accepted_decrease'], e)) return;
  if ('accepted_decrease' in x) {
    const a = x.accepted_decrease, ap = `${path}.accepted_decrease`;
    if (!isObject(a)) e.push(`${ap}: not an object`);
    else if (keys(a, ap, ['previous', 'at'], [], e)) {
      count(a.previous, `${ap}.previous`, e);
      timestamp(a.at, `${ap}.at`, e);
    }
  }
  if (bare) return;
  count(x.year, `${path}.year`, e);
  count(x.contributions_ytd, `${path}.contributions_ytd`, e);
  count(x.pull_requests_30d, `${path}.pull_requests_30d`, e);
  list(x.contributions_by_year, `${path}.contributions_by_year`, 50, e, (y, p) => {
    if (!isObject(y)) return void e.push(`${p}: not an object`);
    if (!keys(y, p, ['year', 'total'], [], e)) return;
    count(y.year, `${p}.year`, e);
    count(y.total, `${p}.total`, e);
  });
  const w = x.weekly_contributions, wp = `${path}.weekly_contributions`;
  if (!isObject(w)) e.push(`${wp}: not an object`);
  else if (keys(w, wp, ['bucket', 'start', 'counts'], [], e)) {
    oneOf(w.bucket, BUCKETS, `${wp}.bucket`, e);
    date(w.start, `${wp}.start`, e);
    list(w.counts, `${wp}.counts`, 60, e, (n, p) => count(n, p, e), 1);
  }
}

function harnessList(x: unknown, path: string, e: Errors): void {
  list(x, path, HARNESSES.length, e, (h, p) => {
    if (!isObject(h)) return void e.push(`${p}: not an object`);
    if (!keys(h, p, ['name', 'sessions'], [], e)) return;
    oneOf(h.name, HARNESSES, `${p}.name`, e);
    count(h.sessions, `${p}.sessions`, e);
  });
}

// WHY: harness is all-time (the rules' proof that a host's store is intact);
// harness_30d splits sessions_30d over the same days, so it must add up to it.
// window_30d names those days, inclusive, in one stated zone. A host carried
// unavailable from schema 1 has neither.
const HOST_FIELDS = ['host', 'status', 'read_at', 'since', 'sessions_30d', 'tokens_30d', 'harness'];
const COUNTED_HOST_FIELDS = ['window_30d', 'harness_30d'];

function window30d(x: unknown, path: string, e: Errors): void {
  if (!isObject(x)) return void e.push(`${path}: not an object`);
  if (!keys(x, path, ['from', 'to', 'time_zone'], [], e)) return;
  date(x.from, `${path}.from`, e);
  date(x.to, `${path}.to`, e);
  oneOf(x.time_zone, WINDOW_TIME_ZONES, `${path}.time_zone`, e);
  if (!calendarDate(x.from) || !calendarDate(x.to)) return;
  const days = (Date.parse(x.to as string) - Date.parse(x.from as string)) / DAY_MS + 1;
  if (days !== WINDOW_DAYS) e.push(`${path}: covers ${days} days, not ${WINDOW_DAYS}`);
}

function agentHost(x: unknown, path: string, e: Errors): void {
  if (!isObject(x)) return void e.push(`${path}: not an object`);
  const counted = x.status !== 'unavailable';
  if (!keys(x, path, counted ? [...HOST_FIELDS, ...COUNTED_HOST_FIELDS] : HOST_FIELDS, COUNTED_HOST_FIELDS, e)) return;
  oneOf(x.host, HOSTS, `${path}.host`, e);
  oneOf(x.status, STATUSES, `${path}.status`, e);
  timestamp(x.read_at, `${path}.read_at`, e);
  date(x.since, `${path}.since`, e);
  count(x.sessions_30d, `${path}.sessions_30d`, e);
  count(x.tokens_30d, `${path}.tokens_30d`, e);
  harnessList(x.harness, `${path}.harness`, e);
  if ('window_30d' in x) window30d(x.window_30d, `${path}.window_30d`, e);
  if (!('harness_30d' in x)) return;
  const before = e.length;
  harnessList(x.harness_30d, `${path}.harness_30d`, e);
  if (e.length > before) return;
  const sum = (x.harness_30d as Array<{ sessions: number }>).reduce((n, h) => n + h.sessions, 0);
  if (sum !== x.sessions_30d) e.push(`${path}.harness_30d: adds up to ${sum}, not sessions_30d (${String(x.sessions_30d)})`);
}

function agents(x: unknown, path: string, e: Errors): void {
  if (!isObject(x)) return void e.push(`${path}: not an object`);
  if (!keys(x, path, ['status', 'read_at', 'hosts'], [], e)) return;
  const unavailable = head(x, path, e);
  const before = e.length;
  list(x.hosts, `${path}.hosts`, HOSTS.length, e, (h, p) => agentHost(h, p, e));
  if (e.length > before) return;
  const hosts = x.hosts as AgentHost[];
  hosts.forEach((h, i) => {
    if (hosts.findIndex((o) => o.host === h.host) < i) e.push(`${path}.hosts[${i}].host: ${h.host} is listed twice`);
  });
  if (!unavailable && !hosts.some((h) => h.status !== 'unavailable')) e.push(`${path}.status: ${String(x.status)} with no counted host (only an unavailable source may have none)`);
}

function envelope(x: unknown, e: Errors): x is Record<string, unknown> & { sources: Record<string, unknown> } {
  if (!isObject(x)) return void e.push('document: not an object'), false;
  if (x.schema !== SCHEMA_VERSION) return void e.push(`schema: expected ${SCHEMA_VERSION}, got ${JSON.stringify(x.schema)}`), false;
  if (!keys(x, 'document', ['schema', 'generated_at', 'producer', 'sources'], [], e)) return false;
  timestamp(x.generated_at, 'generated_at', e);
  oneOf(x.producer, PRODUCERS, 'producer', e);
  if (!isObject(x.sources)) return void e.push('sources: not an object'), false;
  return keys(x.sources, 'sources', ['github', 'agents'], [], e);
}

/** The whole document, strictly: any error rejects it (the validator's gate). */
export function checkDocument(x: unknown): Check<TelemetryDocument> {
  const e: Errors = [];
  if (envelope(x, e)) {
    github(x.sources.github, 'sources.github', e);
    agents(x.sources.agents, 'sources.agents', e);
  }
  return e.length ? { ok: false, errors: e } : { ok: true, value: x as TelemetryDocument };
}

/**
 * A schema 1 document in the schema 2 shape, so the page and the rules can
 * still read one published before it. An accepted decrease's free-text reason
 * is left out. Its agent hosts become unavailable, keeping their values as the
 * rules' baseline: they were counted over days in an unstated time zone and
 * have no 30-day split by harness. Any other input is returned as it is.
 */
export function upgradeDocument(x: unknown): unknown {
  if (!isObject(x) || x.schema !== 1 || !isObject(x.sources)) return x;
  const upgradeGithub = (g: unknown) => {
    if (!isObject(g) || !('accepted_decrease' in g)) return g;
    const { accepted_decrease: a, ...rest } = g;
    return { ...rest, accepted_decrease: isObject(a) ? { previous: a.previous, at: a.at } : a };
  };
  const upgradeAgents = (a: unknown) => {
    if (!isObject(a)) return a;
    const hosts = Array.isArray(a.hosts) ? a.hosts.map((h) => (isObject(h) ? { ...h, status: 'unavailable' } : h)) : a.hosts;
    return { ...a, status: 'unavailable', hosts };
  };
  return { ...x, schema: SCHEMA_VERSION, sources: { ...x.sources, github: upgradeGithub(x.sources.github), agents: upgradeAgents(x.sources.agents) } };
}

/**
 * The page's read: an unknown schema makes every source unavailable, and a
 * source that fails its own check is unavailable while the other still renders.
 */
export function readDocument(raw: unknown): Sources {
  const x = upgradeDocument(raw);
  if (!envelope(x, [])) return { github: null, agents: null };
  const valid = <T>(check: (v: unknown, p: string, e: Errors) => void, v: unknown): T | null => {
    const e: Errors = [];
    check(v, 'source', e);
    return e.length ? null : (v as T);
  };
  return { github: valid<GithubSource>(github, x.sources.github), agents: valid<AgentsSource>(agents, x.sources.agents) };
}

/**
 * The first day of each weekly bucket. Buckets are GitHub's calendar weeks,
 * Sunday to Saturday; the series' `start` is its first day, so a first
 * bucket that starts mid-week holds only the days left in that week.
 */
export function weekStarts(start: string, n: number): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  const sunday = first - new Date(first).getUTCDay() * DAY_MS;
  return Array.from({ length: n }, (_, i) => new Date(i === 0 ? first : sunday + i * 7 * DAY_MS).toISOString().slice(0, 10));
}

/** The days the first bucket covers: 7 when the series starts on a Sunday. */
export function firstWeekDays(start: string): number {
  return 7 - new Date(`${start}T00:00:00Z`).getUTCDay();
}

/** The less usable of two statuses: an unavailable reading is never revived by age alone. */
export const worse = (a: Status, b: Status): Status => (STATUSES.indexOf(a) >= STATUSES.indexOf(b) ? a : b);

/** Milliseconds since `readAt`; a reading from the future (a slow clock) is 0. */
export function ageMs(readAt: string, now: number): number {
  return Math.max(0, now - Date.parse(readAt));
}

/** Whole hours or days: a published reading is only known to the hour it fell in. */
export function ageLabel(readAt: string, now: number): string {
  const h = Math.floor(ageMs(readAt, now) / HOUR);
  if (h < 1) return '<1h ago';
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** A timestamp as published: rounded down to its hour. */
export function toHour(iso: string): string {
  return new Date(Math.floor(Date.parse(iso) / HOUR) * HOUR).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Stale when the producer said so or the reading is over 3 hours old. */
export function isStale(source: { status: Status; read_at: string | null }, now: number): boolean {
  return source.status === 'stale' || source.read_at === null || ageMs(source.read_at, now) > STALE_AFTER_MS;
}

/** The agent readouts: every host that isn't unavailable, summed. */
export function agentTotals(agents: AgentsSource): {
  sessions_30d: number;
  tokens_30d: number;
  since: string | null;
  window_30d: NonNullable<AgentHost['window_30d']> | null;
  window_ends: string[];
  harness: Array<{ name: Harness; sessions: number }>;
  harness_30d: Array<{ name: Harness; sessions: number }>;
  stale_hosts: Array<{ host: Host; read_at: string }>;
  unavailable_hosts: Array<{ host: Host; read_at: string | null }>;
} {
  const live = agents.hosts.filter((h) => h.status !== 'unavailable');
  const windows = live.flatMap((h) => (h.window_30d ? [h.window_30d] : []));
  const merge = (lists: Array<Array<{ name: Harness; sessions: number }>>) => {
    const by = new Map<Harness, number>();
    for (const l of lists) for (const { name, sessions } of l) by.set(name, (by.get(name) ?? 0) + sessions);
    return [...by].map(([name, sessions]) => ({ name, sessions })).sort((a, b) => b.sessions - a.sessions);
  };
  return {
    sessions_30d: live.reduce((n, h) => n + h.sessions_30d, 0),
    tokens_30d: live.reduce((n, h) => n + h.tokens_30d, 0),
    since: live.map((h) => h.since).sort()[0] ?? null,
    window_30d: windows.length && windows.every((w) => w.from === windows[0].from && w.to === windows[0].to) ? windows[0] : null,
    window_ends: [...new Set(windows.map((w) => w.to))].sort(),
    harness: merge(live.map((h) => h.harness)),
    harness_30d: merge(live.map((h) => h.harness_30d ?? [])),
    stale_hosts: live.filter((h) => h.status === 'stale').map(({ host, read_at }) => ({ host, read_at })),
    unavailable_hosts: agents.hosts.filter((h) => h.status === 'unavailable').map(({ host, read_at }) => ({ host, read_at })),
  };
}

/** A reading's status by age alone: stale after `staleAfter`, unavailable after 7 days. */
export function aged(readAt: string | null, now: number, staleAfter: number): Status {
  if (readAt === null || ageMs(readAt, now) > UNAVAILABLE_AFTER_MS) return 'unavailable';
  return ageMs(readAt, now) > staleAfter ? 'stale' : 'ok';
}

/** An agents source from its hosts: as usable as its counted hosts, and as old as the oldest. */
export function summarizeHosts(hosts: AgentHost[]): AgentsSource {
  const counted = hosts.filter((h) => h.status !== 'unavailable');
  const status: Status = counted.length === 0 ? 'unavailable' : counted.some((h) => h.status === 'stale') ? 'stale' : 'ok';
  const oldest = counted.map((h) => h.read_at).sort()[0] ?? hosts.map((h) => h.read_at).sort().at(-1) ?? null;
  return { status, read_at: oldest, hosts };
}

export type Sources = { github: GithubSource | null; agents: AgentsSource | null };

/**
 * The document as of `now`, under the producer's own age rules, so a document
 * nobody refreshed still goes stale and then unavailable on the page.
 */
export function asOf({ github, agents }: Sources, now: number): Sources {
  if (agents) {
    const view = summarizeHosts(agents.hosts.map((h) => ({ ...h, status: worse(h.status, aged(h.read_at, now, HOST_STALE_AFTER_MS)) })));
    agents = { ...view, status: worse(agents.status, view.status), read_at: view.read_at ?? agents.read_at };
  }
  return { github: github && { ...github, status: worse(github.status, aged(github.read_at, now, STALE_AFTER_MS)) }, agents };
}
