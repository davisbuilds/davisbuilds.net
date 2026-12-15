import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ageLabel,
  agentTotals,
  asOf,
  checkDocument,
  isStale,
  readDocument,
  type AgentHost,
  type TelemetryDocument,
} from '../../src/lib/telemetry-schema';
import { applyRules, carryForward, checkAgainstPrevious, mergeHosts } from '../../src/lib/telemetry-rules';

const fixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/telemetry/${name}.json`, 'utf8'));
const ok = (): TelemetryDocument => fixture('ok');
const at = (iso: string) => Date.parse(iso);
const errorsOf = (x: unknown) => {
  const r = checkDocument(x);
  return r.ok ? [] : r.errors;
};

describe('checkDocument (the validator gate)', () => {
  it('accepts the ok, stale and unavailable fixtures', () => {
    for (const name of ['ok', 'stale', 'unavailable']) expect(errorsOf(fixture(name)), name).toEqual([]);
  });

  it('rejects a field outside the allowlist, naming it', () => {
    expect(errorsOf(fixture('extra-field')).join('\n')).toMatch(/top_project/);
  });

  it('rejects markup in a label', () => {
    expect(errorsOf(fixture('markup')).join('\n')).toMatch(/harness\[0\]\.name/);
  });

  it('rejects an older schema version', () => {
    expect(errorsOf(fixture('old-schema')).join('\n')).toMatch(/schema/);
  });

  it.each([
    ['a negative count', (d: any) => (d.sources.github.pull_requests_30d = -1)],
    ['a fractional count', (d: any) => (d.sources.github.pull_requests_30d = 1.5)],
    ['a numeric string', (d: any) => (d.sources.agents.hosts[0].sessions_30d = '287')],
    ['a series finer than a day', (d: any) => (d.sources.github.weekly_contributions.bucket = 'hour')],
    ['a daily series where the weekly one belongs', (d: any) => (d.sources.github.weekly_contributions.bucket = 'day')],
    ['an empty weekly series', (d: any) => (d.sources.github.weekly_contributions.counts = [])],
    ['a series start with a time', (d: any) => (d.sources.github.weekly_contributions.start = '2025-10-05T00:00:00Z')],
    ['an impossible date', (d: any) => (d.sources.agents.hosts[0].since = '2026-02-30')],
    ['a timestamp with an offset', (d: any) => (d.sources.github.read_at = '2026-10-07T20:55:00+02:00')],
    ['an unknown status', (d: any) => (d.sources.github.status = 'live')],
    ['an unknown host', (d: any) => (d.sources.agents.hosts[0].host = 'laptop')],
    ['a missing count on an ok source', (d: any) => delete d.sources.github.contributions_ytd],
    ['a null read_at on an ok source', (d: any) => (d.sources.github.read_at = null)],
    ['a top-level extra', (d: any) => (d.note = 'hi')],
    ['30-day harness counts that do not add up to the 30-day sessions', (d: any) => (d.sources.agents.hosts[0].harness_30d[0].sessions = 200)],
    ['a counted host without its 30-day harness counts', (d: any) => delete d.sources.agents.hosts[0].harness_30d],
    ['a counted host without its 30-day window', (d: any) => delete d.sources.agents.hosts[0].window_30d],
    ['a 30-day window of 31 days', (d: any) => (d.sources.agents.hosts[0].window_30d.from = '2026-09-07')],
    ['a 30-day window that ends before it starts', (d: any) => Object.assign(d.sources.agents.hosts[0].window_30d, { from: '2026-10-07', to: '2026-09-08' })],
    ['an agents source marked ok with no host', (d: any) => (d.sources.agents.hosts = [])],
    ['an agents source marked stale whose every host is unavailable', (d: any) => Object.assign(d.sources.agents, { status: 'stale', hosts: [{ ...d.sources.agents.hosts[0], status: 'unavailable' }] })],
    ['the same host listed twice', (d: any) => d.sources.agents.hosts.push({ ...d.sources.agents.hosts[0] })],
    ['a 30-day window in a zone other than UTC', (d: any) => (d.sources.agents.hosts[0].window_30d.time_zone = 'America/New_York')],
  ])('rejects %s', (_, mutate) => {
    const d = ok();
    mutate(d);
    expect(errorsOf(d)).not.toEqual([]);
  });

  it('records an accepted decrease as its previous total and time, never the operator\'s reason', () => {
    const d = ok();
    d.sources.github.accepted_decrease = { previous: 5800, at: '2026-10-07T20:55:00Z' };
    expect(errorsOf(d)).toEqual([]);
    (d.sources.github.accepted_decrease as Record<string, unknown>).reason = 'Deleted the scratch repos';
    expect(errorsOf(d).join('\n')).toMatch(/accepted_decrease\.reason: not an allowed field/);
  });

  it('checks an accepted decrease on an unavailable GitHub source with no readings too', () => {
    const d = fixture('unavailable');
    d.sources.github.accepted_decrease = { previous: 5800, at: '2026-10-07T20:55:00Z' };
    expect(errorsOf(d)).toEqual([]);
    d.sources.github.accepted_decrease.reason = 'Deleted the scratch repos';
    expect(errorsOf(d).join('\n')).toMatch(/accepted_decrease\.reason: not an allowed field/);
  });
});

describe('readDocument (the page reader)', () => {
  it('reads the agents of a document published before schema 2 as unavailable, keeping their last reading', () => {
    const r = readDocument(fixture('v1'));
    expect(r.agents?.status).toBe('unavailable');
    expect(r.agents?.read_at).toBe('2026-10-07T20:00:00Z');
    expect(r.agents?.hosts.map((h) => h.status)).toEqual(['unavailable']);
  });

  it('reads both sources of a valid document', () => {
    const r = readDocument(ok());
    expect(r.github?.contributions_ytd).toBe(5755);
    expect(r.agents?.hosts).toHaveLength(1);
  });

  it('treats an unknown schema as every source unavailable', () => {
    expect(readDocument(fixture('old-schema'))).toEqual({ github: null, agents: null });
    expect(readDocument(null)).toEqual({ github: null, agents: null });
    expect(readDocument('<html>')).toEqual({ github: null, agents: null });
  });

  it('reads a document published before schema 2, leaving out an accepted decrease\'s reason', () => {
    const r = readDocument(fixture('v1'));
    expect(r.github?.contributions_ytd).toBe(5755);
    expect(r.github?.accepted_decrease).toEqual({ previous: 5800, at: '2026-10-05T12:00:00Z' });
  });

  it('reads an agents source with nothing counted, or a host listed twice, as unavailable rather than zero or double', () => {
    const empty = ok();
    empty.sources.agents.hosts = [];
    expect(readDocument(empty).agents).toBeNull();
    const twice = ok();
    twice.sources.agents.hosts.push({ ...twice.sources.agents.hosts[0] });
    expect(readDocument(twice).agents).toBeNull();
    expect(readDocument(twice).github?.contributions_ytd).toBe(5755);
  });

  it('still reads the GitHub source of a schema 1 document whose agents source is malformed', () => {
    const d = fixture('v1');
    d.sources.agents = null;
    const r = readDocument(d);
    expect(r.github?.contributions_ytd).toBe(5755);
    expect(r.agents).toBeNull();
  });

  it('drops only the source that fails its check', () => {
    const r = readDocument(fixture('markup'));
    expect(r.agents).toBeNull();
    expect(r.github?.contributions_ytd).toBe(5755);
  });
});

describe('age and staleness', () => {
  const now = at('2026-10-07T21:00:00Z');
  it('labels whole hours and days, never minutes, since readings are published to the hour', () => {
    expect(ageLabel('2026-10-07T21:00:00Z', now + 59 * 60_000)).toBe('<1h ago');
    expect(ageLabel('2026-10-07T20:55:00Z', now)).toBe('<1h ago');
    expect(ageLabel('2026-10-07T20:00:00Z', now)).toBe('1h ago');
    expect(ageLabel('2026-10-07T17:00:00Z', now)).toBe('4h ago');
    expect(ageLabel('2026-10-04T21:00:00Z', now)).toBe('3d ago');
    expect(ageLabel('2026-10-07T22:00:00Z', now)).toBe('<1h ago');
  });

  it('is stale over 3 hours even when the producer said ok', () => {
    expect(isStale({ status: 'ok', read_at: '2026-10-07T18:30:00Z' }, now)).toBe(false);
    expect(isStale({ status: 'ok', read_at: '2026-10-07T17:59:00Z' }, now)).toBe(true);
    expect(isStale({ status: 'stale', read_at: '2026-10-07T20:59:00Z' }, now)).toBe(true);
  });
});

describe('asOf (the page applies the producer\'s age rules to the document it was served)', () => {
  const read = () => readDocument(ok());

  it('leaves a fresh document as published', () => {
    expect(asOf(read(), at('2026-10-07T21:00:00Z'))).toEqual(read());
  });

  it('makes each source unavailable once its reading is over 7 days old, keeping the reading', () => {
    const view = asOf(read(), at('2026-10-15T00:00:00Z'));
    expect(view.github?.status).toBe('unavailable');
    expect(view.github?.read_at).toBe('2026-10-07T20:00:00Z');
    expect(view.agents?.status).toBe('unavailable');
    expect(view.agents?.hosts.map((h) => h.status)).toEqual(['unavailable']);
  });

  it('marks a host stale after 48 hours without a report, and the source with it', () => {
    const view = asOf(read(), at('2026-10-10T00:00:00Z'));
    expect(view.github?.status).toBe('stale');
    expect(view.agents?.hosts.map((h) => h.status)).toEqual(['stale']);
    expect(view.agents?.status).toBe('stale');
    expect(agentTotals(view.agents!).stale_hosts).toEqual([{ host: 'macbook', read_at: '2026-10-07T20:00:00Z' }]);
  });

  it('drops a host over 7 days old from the totals while another still reports', () => {
    const d = ok();
    d.sources.agents.hosts.push({ ...d.sources.agents.hosts[0], host: 'mac-mini', read_at: '2026-09-29T00:00:00Z', sessions_30d: 0, harness_30d: [] });
    const view = asOf(readDocument(d), at('2026-10-07T21:00:00Z'));
    expect(view.agents?.hosts.map((h) => h.status)).toEqual(['ok', 'unavailable']);
    expect(view.agents?.status).toBe('ok');
    expect(view.agents?.read_at).toBe('2026-10-07T20:00:00Z');
  });

  it('never makes a source more usable than it was published', () => {
    const d = ok();
    d.sources.github.status = 'unavailable';
    expect(asOf(readDocument(d), at('2026-10-07T21:00:00Z')).github?.status).toBe('unavailable');
  });
});

const host = (over: Partial<AgentHost>): AgentHost => ({
  host: 'macbook', status: 'ok', read_at: '2026-10-07T20:50:00Z', since: '2026-02-04',
  sessions_30d: 10, tokens_30d: 1000, window_30d: { from: '2026-09-08', to: '2026-10-07', time_zone: 'UTC' },
  harness: [{ name: 'Codex', sessions: 5 }], harness_30d: [{ name: 'Codex', sessions: 10 }], ...over,
});

describe('agentTotals', () => {
  it('sums every host that reports, stale ones included and listed', () => {
    const t = agentTotals({
      status: 'stale', read_at: '2026-10-05T08:00:00Z',
      hosts: [
        host({}),
        host({ host: 'mac-mini', status: 'stale', read_at: '2026-10-05T08:00:00Z', since: '2026-01-10', sessions_30d: 4, tokens_30d: 50, window_30d: { from: '2026-09-06', to: '2026-10-05', time_zone: 'UTC' }, harness: [{ name: 'Codex', sessions: 2 }, { name: 'Pi', sessions: 1 }], harness_30d: [{ name: 'Codex', sessions: 3 }, { name: 'Pi', sessions: 1 }] }),
      ],
    });
    expect(t).toEqual({
      sessions_30d: 14, tokens_30d: 1050, since: '2026-01-10', window_30d: null, window_ends: ['2026-10-05', '2026-10-07'],
      harness: [{ name: 'Codex', sessions: 7 }, { name: 'Pi', sessions: 1 }],
      harness_30d: [{ name: 'Codex', sessions: 13 }, { name: 'Pi', sessions: 1 }],
      stale_hosts: [{ host: 'mac-mini', read_at: '2026-10-05T08:00:00Z' }],
      unavailable_hosts: [],
    });
  });

  it('leaves an unavailable host out of the totals but lists it with its last report', () => {
    const t = agentTotals({
      status: 'ok', read_at: '2026-10-07T20:50:00Z',
      hosts: [host({}), host({ host: 'mac-mini', status: 'unavailable', read_at: '2026-09-29T00:00:00Z', sessions_30d: 40, tokens_30d: 9 })],
    });
    expect(t.sessions_30d).toBe(10);
    expect(t.stale_hosts).toEqual([]);
    expect(t.unavailable_hosts).toEqual([{ host: 'mac-mini', read_at: '2026-09-29T00:00:00Z' }]);
  });

  it('accepts an unavailable host carried from schema 1, without 30-day harness counts', () => {
    const d = ok();
    const { harness_30d, window_30d: _, ...old } = d.sources.agents.hosts[0];
    d.sources.agents.hosts = [{ ...host({}), host: 'mac-mini' }, { ...old, status: 'unavailable' }];
    expect(errorsOf(d)).toEqual([]);
    expect(harness_30d).toHaveLength(3);
  });

  it('gives one 30-day window only when every counted host shares it', () => {
    const t = agentTotals({ status: 'ok', read_at: '2026-10-07T20:50:00Z', hosts: [host({}), host({ host: 'mac-mini' })] });
    expect(t.window_30d).toEqual({ from: '2026-09-08', to: '2026-10-07', time_zone: 'UTC' });
    const apart = agentTotals({ status: 'ok', read_at: '2026-10-05T20:50:00Z', hosts: [host({}), host({ host: 'mac-mini', read_at: '2026-10-05T20:50:00Z', window_30d: { from: '2026-09-06', to: '2026-10-05', time_zone: 'UTC' } })] });
    expect(apart.window_30d).toBeNull();
    expect(apart.window_ends).toEqual(['2026-10-05', '2026-10-07']);
  });

  it('leaves out an unavailable host', () => {
    const t = agentTotals({ status: 'ok', read_at: '2026-10-07T20:50:00Z', hosts: [host({}), host({ host: 'mac-mini', status: 'unavailable', sessions_30d: 99 })] });
    expect(t.sessions_30d).toBe(10);
  });
});

describe('carryForward and mergeHosts (failed reads)', () => {
  it('keeps the last values, stale within 7 days and unavailable after', () => {
    const prev = ok().sources.github;
    expect(carryForward(prev, at('2026-10-09T00:00:00Z'))).toEqual({ ...prev, status: 'stale' });
    expect(carryForward(prev, at('2026-10-15T00:00:00Z'))).toEqual({ ...prev, status: 'unavailable' });
    expect(carryForward(undefined, at('2026-10-09T00:00:00Z'))).toEqual({ status: 'unavailable', read_at: null });
  });

  it('keeps a host that did not report, marking it stale after 48 hours', () => {
    const now = at('2026-10-07T21:00:00Z');
    const mini = host({ host: 'mac-mini', read_at: '2026-10-05T08:00:00Z' });
    const merged = mergeHosts([host({})], [host({ read_at: '2026-10-06T00:00:00Z', sessions_30d: 3 }), mini], now);
    expect(merged.hosts.map((h) => [h.host, h.status, h.sessions_30d])).toEqual([['macbook', 'ok', 10], ['mac-mini', 'stale', 10]]);
    expect(merged.status).toBe('stale');
    expect(merged.read_at).toBe('2026-10-05T08:00:00Z');
  });

  it('never revives a host stored unavailable just because its reading is recent', () => {
    const merged = mergeHosts([host({})], [host({ host: 'mac-mini', status: 'unavailable', read_at: '2026-10-07T20:00:00Z' })], at('2026-10-07T21:00:00Z'));
    expect(merged.hosts.map((h) => [h.host, h.status])).toEqual([['macbook', 'ok'], ['mac-mini', 'unavailable']]);
  });

  it('marks a host unavailable after 7 days, and the source unavailable with no reporting host', () => {
    const merged = mergeHosts([], [host({ read_at: '2026-09-29T00:00:00Z' })], at('2026-10-07T21:00:00Z'));
    expect(merged.hosts[0].status).toBe('unavailable');
    expect(merged.status).toBe('unavailable');
  });
});

describe('applyRules, with the zero control', () => {
  const now = at('2026-10-07T22:00:00Z');

  it('publishes an ordinary increase as is', () => {
    const next = ok();
    next.sources.github.contributions_ytd = 5760;
    const { document } = applyRules(next, ok(), { now, githubControlOk: true });
    expect(document.sources.github).toEqual(next.sources.github);
  });

  it('never publishes a year-to-date drop: GitHub turns unavailable with the previous reading', () => {
    const { document, notes } = applyRules(fixture('ytd-decrease'), ok(), { now, githubControlOk: true });
    expect(document.sources.github).toEqual({ ...ok().sources.github, status: 'unavailable' });
    expect(notes.join('\n')).toMatch(/5,600.*5,755|decrease/i);
    expect(document.sources.agents).toEqual(fixture('ytd-decrease').sources.agents);
  });

  it('publishes a drop the operator accepted, recording when but not why', () => {
    const { document, notes } = applyRules(fixture('ytd-decrease'), ok(), { now, githubControlOk: true, acceptDecrease: 'Deleted scratch repos' });
    expect(document.sources.github.contributions_ytd).toBe(5600);
    expect(document.sources.github.accepted_decrease).toEqual({ previous: 5755, at: '2026-10-07T22:00:00Z' });
    expect(JSON.stringify(document)).not.toContain('scratch');
    expect(notes.join('\n')).toMatch(/accepted a year-to-date decrease from 5,755/);
    expect(notes.join('\n')).not.toContain('scratch');
  });

  it('resets the year-to-date rule in a new year', () => {
    const next = ok();
    Object.assign(next.sources.github, { year: 2027, contributions_ytd: 3 });
    expect(applyRules(next, ok(), { now, githubControlOk: true }).document.sources.github.status).toBe('ok');
  });

  it('marks a zero after a non-zero unavailable unless the control passes', () => {
    const z = fixture('zero-after-nonzero');
    const failed = applyRules(z, ok(), { now, githubControlOk: false }).document;
    expect(failed.sources.github).toEqual({ ...ok().sources.github, status: 'unavailable' });
    const passed = applyRules(z, ok(), { now, githubControlOk: true }).document;
    expect(passed.sources.github.pull_requests_30d).toBe(0);
  });

  it('treats an agent host zero as believable only if its all-time sessions did not fall', () => {
    const z = fixture('zero-after-nonzero');
    expect(applyRules(z, ok(), { now, githubControlOk: true }).document.sources.agents.hosts[0].sessions_30d).toBe(0);
    z.sources.agents.hosts[0].harness = [];
    const { document } = applyRules(z, ok(), { now, githubControlOk: true });
    expect(document.sources.agents.hosts[0]).toEqual({ ...ok().sources.agents.hosts[0], status: 'unavailable' });
    expect(document.sources.agents.status).toBe('unavailable');
  });
});

describe('applyRules across runs', () => {
  it('keeps refusing the same bogus agent zero on the run after it was refused', () => {
    const bogus = () => {
      const z = fixture('zero-after-nonzero');
      z.sources.agents.hosts[0].harness = [];
      return z;
    };
    const first = applyRules(bogus(), ok(), { now: at('2026-10-07T22:00:00Z'), githubControlOk: true }).document;
    expect(first.sources.agents.hosts[0].status).toBe('unavailable');
    const second = applyRules(bogus(), first, { now: at('2026-10-07T23:00:00Z'), githubControlOk: true }).document;
    expect(second.sources.agents.hosts[0]).toEqual({ ...ok().sources.agents.hosts[0], status: 'unavailable' });
  });

  it('keeps refusing a year-to-date drop on the run after it was refused', () => {
    const first = applyRules(fixture('ytd-decrease'), ok(), { now: at('2026-10-07T22:00:00Z'), githubControlOk: true }).document;
    const second = applyRules(fixture('ytd-decrease'), first, { now: at('2026-10-07T23:00:00Z'), githubControlOk: true }).document;
    expect(second.sources.github).toEqual({ ...ok().sources.github, status: 'unavailable' });
  });
});

describe('checkAgainstPrevious (the validator re-check)', () => {
  it('rejects a published drop without an acceptance, and allows it with one', () => {
    const d = fixture('ytd-decrease');
    expect(checkAgainstPrevious(d, ok())).not.toEqual([]);
    d.sources.github.accepted_decrease = { previous: 5755, at: '2026-10-07T22:00:00Z' };
    expect(checkAgainstPrevious(d, ok())).toEqual([]);
    expect(checkAgainstPrevious(d, null)).toEqual([]);
  });

  it('rejects a GitHub zero after a non-zero unless the document carries a passing 2024 control', () => {
    const z = fixture('zero-after-nonzero');
    z.sources.agents = ok().sources.agents;
    expect(checkAgainstPrevious(z, ok())).toEqual([]);
    z.sources.github.contributions_by_year[0].total = 0;
    expect(checkAgainstPrevious(z, ok()).join('\n')).toMatch(/pull_requests_30d/);
  });

  it('rejects an agent zero after a non-zero when that host\'s all-time sessions fell', () => {
    const z = fixture('zero-after-nonzero');
    z.sources.github = ok().sources.github;
    expect(checkAgainstPrevious(z, ok())).toEqual([]);
    z.sources.agents.hosts[0].harness = [];
    expect(checkAgainstPrevious(z, ok()).join('\n')).toMatch(/hosts\[0\]/);
    z.sources.agents.hosts[0].status = 'unavailable';
    expect(checkAgainstPrevious(z, ok())).toEqual([]);
  });

  it('ignores an unavailable source and a new year', () => {
    const d = fixture('ytd-decrease');
    d.sources.github.status = 'unavailable';
    expect(checkAgainstPrevious(d, ok())).toEqual([]);
  });
});
