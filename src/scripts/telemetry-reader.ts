// WHY: Use text and DOM collection methods for telemetry. An unreadable source stays unavailable so it cannot look like a measured zero.
import { ageLabel, agentTotals, asOf, isStale, readDocument, type AgentsSource, type GithubSource, type Sources } from '../lib/telemetry-schema';
import { odometer } from './odometer';
import { weeklyChart } from './crosshair';
import { brandMark } from './brand-mark';
import { brandIconId } from '../lib/brand-icons';

const MIX_MARK = 9;

type Source = { status: GithubSource['status']; read_at: string | null };
type Render = (el: HTMLElement, sources: Sources, now: number) => void;

const fmt = (n: number) => n.toLocaleString('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const $ = <T extends Element = HTMLElement>(el: Element, sel: string) => el.querySelector<T>(sel);

function state(el: HTMLElement, source: Source | null, now: number): boolean {
  const usable = source !== null && source.status !== 'unavailable';
  const stale = usable && isStale(source, now);
  el.dataset.state = !usable ? 'unavailable' : stale ? 'stale' : 'ok';
  el.classList.toggle('is-stale', stale);
  const read = $(el, '[data-read]');
  if (read) {
    if (source?.read_at) read.dataset.readAt = source.read_at;
    else delete read.dataset.readAt;
    read.textContent = readText(el.dataset.state, source?.read_at ?? null, now, source === null);
  }
  if (!usable) {
    const v = $(el, '[data-value]');
    if (v) { v.textContent = 'unavailable'; v.classList.add('unavailable'); }
  }
  return usable;
}

function harnessLabel(name: string, fallback: string): HTMLElement {
  const mark = brandMark(name, false);
  if (mark) return mark;
  const label = document.createElement('span');
  label.textContent = fallback;
  return label;
}

function readText(state: string | undefined, readAt: string | null, now: number, invalid: boolean): string {
  if (!readAt) return invalid ? 'no valid reading' : 'no reading yet';
  const stamp = `${readAt.slice(0, 10)} · ${ageLabel(readAt, now)}`;
  return state === 'unavailable' ? `last read ${stamp}` : stamp;
}

function unbrokenDates(text: string): Node[] {
  return text.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const date = document.createElement('span');
    date.className = 'date';
    date.textContent = part;
    return date;
  });
}

let firstRender = true;

function value(el: HTMLElement, text: string, roll: boolean): void {
  const v = $(el, '[data-value]');
  if (!v) return;
  v.classList.remove('unavailable');
  if (roll && firstRender) odometer(v, text);
  else v.textContent = text;
}

const RENDER: Record<string, Render> = {
  'contributions-ytd'(el, { github }, now) {
    if (!state(el, github, now)) return;
    value(el, fmt(github!.contributions_ytd!), true);
    const year = $(el, '[data-year]');
    if (year) year.textContent = ` · ${github!.year}`;
    const years = $(el, '[data-years]');
    if (!years) return;
    const rows = github!.contributions_by_year!;
    const top = Math.max(1, ...rows.map((r) => r.total));
    years.replaceChildren(...rows.map((r) => {
      const row = document.createElement('div');
      row.className = 'yr';
      const track = document.createElement('span');
      track.className = 'track';
      const fill = document.createElement('span');
      fill.className = 'fill';
      fill.style.width = `${((r.total / top) * 100).toFixed(2)}%`;
      track.append(fill);
      const y = document.createElement('span');
      y.textContent = String(r.year);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = fmt(r.total);
      row.append(y, track, n);
      return row;
    }));
    years.hidden = false;
  },
  'pull-requests-30d'(el, { github }, now) {
    if (state(el, github, now)) value(el, fmt(github!.pull_requests_30d!), true);
  },
  'weekly-contributions'(el, { github }, now) {
    if (!state(el, github, now)) return;
    const chart = $(el, '[data-chart]'), cross = $(el, '[data-cross]'), weeks = $(el, '[data-weeks]');
    const series = github!.weekly_contributions!;
    if (weeks) weeks.textContent = ` · ${series.counts.length} wks`;
    if (chart && cross) weeklyChart(chart, cross, series);
  },
  'agent-sessions-30d'(el, { agents }, now) {
    if (state(el, agents, now)) value(el, fmt(agentTotals(agents!).sessions_30d), true);
  },
  'tokens-30d'(el, { agents }, now) {
    if (state(el, agents, now)) value(el, compact.format(agentTotals(agents!).tokens_30d), true);
  },
  'harness-sessions'(el, { agents }, now) {
    if (!state(el, agents, now)) return;
    const list = $(el, '.harness');
    const t = agentTotals(agents!);
    list?.replaceChildren(...t.harness.map(({ name, sessions }) => {
      const row = document.createElement('div');
      const a = harnessLabel(name, name);
      const b = document.createElement('span');
      b.textContent = fmt(sessions);
      row.append(a, b);
      return row;
    }));
    const since = $(el, '[data-since]');
    if (since && t.since) since.textContent = `sessions since ${t.since}`;
  },
  'harness-bars'(el, { agents }, now) {
    if (!state(el, agents, now)) return;
    const list = $(el, '[data-bars]');
    if (!list) return;
    const t = agentTotals(agents!);
    const total = t.harness_30d.reduce((n, r) => n + r.sessions, 0);
    const period = $(el, '[data-period]');
    const share = `share of all ${fmt(total)} sessions, by harness`;
    if (period && t.window_30d) period.replaceChildren(...unbrokenDates(`${share} · ${t.window_30d.from} to ${t.window_30d.to} ${t.window_30d.time_zone}`));
    else if (period && t.window_ends.length) period.replaceChildren(...unbrokenDates(`${share} · 30 days per host, to ${t.window_ends.join(' and ')} UTC`));
    const rows = t.harness_30d.slice(0, 3);
    const sum = Math.max(1, total);
    list.replaceChildren(...rows.map(({ name, sessions }) => {
      const row = document.createElement('div');
      row.className = 'yr';
      const label = harnessLabel(name, name.split(' ')[0]);
      const track = document.createElement('span');
      track.className = 'track';
      const fill = document.createElement('span');
      fill.className = 'fill';
      fill.style.width = `${Math.max(4, Math.round((sessions / sum) * 100))}%`;
      track.append(fill);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = fmt(sessions);
      row.append(label, track, n);
      return row;
    }));
  },
  'harness-mix'(el, { agents }, now) {
    const empty = $(el, '[data-empty]'), total = $(el, '[data-total]');
    if (!state(el, agents, now)) return;
    if (empty) empty.textContent = '';
    const { harness } = agentTotals(agents!);
    const sum = harness.reduce((n, h) => n + h.sessions, 0);
    const NS = 'http://www.w3.org/2000/svg';
    const colors = ['var(--oled-signal)', 'var(--oled-ok)', 'var(--oled-blue)', 'var(--oled-muted)'];
    const track = $(el, '[data-track]');
    const at = (k: string) => Number(track?.getAttribute(k) ?? 0);
    const [x0, y0, width, height] = [at('x'), at('y'), at('width'), at('height')];
    const end = x0 + width;
    const bar = $(el, '[data-bar]');
    let x = x0;
    bar?.replaceChildren(...harness.flatMap(({ name, sessions }, i) => {
      const w = sum ? (sessions / sum) * width : 0;
      const rect = document.createElementNS(NS, 'rect');
      for (const [k, v] of Object.entries({ x: x.toFixed(1), y: y0, width: Math.max(1, w - 1).toFixed(1), height })) rect.setAttribute(k, String(v));
      rect.style.fill = colors[Math.min(i, colors.length - 1)];
      const title = document.createElementNS(NS, 'title');
      title.textContent = `${name}: ${fmt(sessions)}`;
      rect.append(title);
      const out: Element[] = [rect];
      if (w > 40) {
        const id = brandIconId(name);
        const mark = id && document.getElementById(id) ? id : null;
        const label = document.createElementNS(NS, 'text');
        const pct = `${Math.round((sessions / sum) * 100)}%`;
        label.textContent = mark ? pct : `${name} ${pct}`;
        // WHY: Mono at 9px is about 5.4 units a character: a label that would run
        // past the bar's end is right-aligned to it instead.
        const markWidth = mark ? MIX_MARK + 3 : 0;
        const span = markWidth + label.textContent.length * 5.4;
        const start = x + 4 + span <= end ? x + 4 : end - span;
        const baseline = y0 + height + 13;
        if (mark) {
          const use = document.createElementNS(NS, 'use');
          for (const [k, v] of Object.entries({ href: `#${mark}`, x: start.toFixed(1), y: (baseline - MIX_MARK + 1).toFixed(1), width: MIX_MARK, height: MIX_MARK })) use.setAttribute(k, String(v));
          out.push(use);
        }
        label.setAttribute('x', (start + markWidth).toFixed(1));
        label.setAttribute('y', String(baseline));
        out.push(label);
      }
      x += w;
      return out;
    }));
    if (total) total.textContent = `${fmt(sum)} all-time · `;
  },
};

// WHY: Show which hosts have gone quiet while their last readings still
// contribute to the total, and which no longer count, while another host does.
function hosts(agents: AgentsSource | null, now: number): void {
  const note = document.querySelector<HTMLElement>('[data-hosts]');
  if (!note) return;
  if (!agents) {
    note.hidden = true;
    return;
  }
  const t = agentTotals(agents);
  const gone = agents.status === 'unavailable' ? [] : t.unavailable_hosts;
  const lines = [
    ...t.stale_hosts.map((h) => `${h.host} last reported ${ageLabel(h.read_at, now)}`),
    ...gone.map((h) => (h.read_at ? `${h.host} unavailable, last reported ${ageLabel(h.read_at, now)}` : `${h.host} unavailable`)),
  ];
  note.textContent = lines.join(' · ');
  note.hidden = lines.length === 0;
}

const placeholders = new Map<HTMLElement, Node[]>();

function render(view: Sources, now: number): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-readout]')) {
    const original = placeholders.get(el);
    if (original) el.replaceChildren(...original.map((n) => n.cloneNode(true)));
    else placeholders.set(el, [...el.childNodes].map((n) => n.cloneNode(true)));
    RENDER[el.dataset.readout!]?.(el, view, now);
  }
  hosts(view.agents, now);
  firstRender = false;
}

const gone = (s: { status: string } | null | undefined) => s?.status === 'unavailable';
const shown = (view: Sources) => JSON.stringify([gone(view.github), gone(view.agents), view.agents?.hosts.map(gone)]);

// WHY: Refresh age labels without replacing the values or replaying their
// animations, unless a reading has aged out of being shown: then the page
// redraws from its unavailable placeholders.
const GITHUB_READOUTS = ['contributions-ytd', 'pull-requests-30d', 'weekly-contributions'];
function tick(sources: Sources, last: string): string {
  const now = Date.now();
  const view = asOf(sources, now);
  if (shown(view) !== last) {
    render(view, now);
    return shown(view);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-readout]')) {
    const github = GITHUB_READOUTS.includes(el.dataset.readout!);
    state(el, github ? view.github : view.agents, now);
  }
  hosts(view.agents, now);
  return last;
}

async function load(): Promise<void> {
  if (!document.querySelector('[data-readout]')) return;
  let res: Response;
  try {
    res = await fetch('/telemetry.json', { cache: 'no-cache' });
  } catch {
    return; // WHY: Offline: the page already says "unavailable".
  }
  if (!res.ok) return;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const sources = readDocument(body);
  const now = Date.now();
  const view = asOf(sources, now);
  render(view, now);
  let last = shown(view);
  setInterval(() => (last = tick(sources, last)), 60_000);
}

void load();
