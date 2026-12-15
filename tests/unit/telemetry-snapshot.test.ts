import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkDocument } from '../../src/lib/telemetry-schema';

const ROOT = path.resolve(import.meta.dirname, '../..');
const fixture = (name: string) => JSON.parse(readFileSync(path.join(ROOT, `tests/fixtures/telemetry/${name}.json`), 'utf8'));

// WHY: The snapshot runs as the owner does, but with PATH holding only these
// stubs and node, and fetch replaced before the script loads, so it can never
// reach the real GitHub API or the real agentmonitor store.
const PRELOAD = `
const stub = JSON.parse(process.env.STUB_SPEC);
Date.now = () => Date.parse(stub.now);
process.env.STUB_PRELOADED = '1';
globalThis.fetch = async (url, init) => {
  if (url !== 'https://api.github.com/graphql') throw new Error('unexpected fetch: ' + url);
  const { query } = JSON.parse(init.body);
  const reply = (data) => new Response(JSON.stringify({ data }), { status: 200 });
  if (query.includes('pullRequests')) return reply({ viewer: { pullRequests: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } });
  const viewer = {};
  for (const [, y] of query.matchAll(/y(\\d{4}): contributionsCollection/g)) viewer['y' + y] = { contributionCalendar: { totalContributions: stub.years[y] } };
  viewer.weekly = { contributionCalendar: { weeks: stub.weeks } };
  return reply({ viewer });
};
`;
const BIN = {
  gh: `if (process.env.STUB_PRELOADED !== '1') process.exit(9); console.log('stub-token');`,
  hostname: `console.log('macbook');`,
  amon: `
const fs = require('node:fs');
const stub = JSON.parse(process.env.STUB_SPEC);
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_CALLS, JSON.stringify({ args, tz: process.env.AGENTMONITOR_TIMEZONE ?? null }) + '\\n');
const ranged = args.includes('--date-from');
const key = args.slice(0, 2).join(' ') + (ranged ? ' ranged' : '');
if (!(key in stub.amon)) { console.error('no stub for ' + key); process.exit(2); }
console.log(JSON.stringify(stub.amon[key]));
`,
};

const week = (firstDay: string, days: number, perDay: number) => ({ firstDay, contributionDays: Array.from({ length: days }, () => ({ contributionCount: perDay })) });
function calendar(firstDay: string, n: number) {
  const first = Date.parse(`${firstDay}T00:00:00Z`);
  const lead = 7 - new Date(first).getUTCDay();
  const sunday = first + lead * 86_400_000;
  return [week(firstDay, lead, 1), ...Array.from({ length: n - 1 }, (_, i) => week(new Date(sunday + i * 7 * 86_400_000).toISOString().slice(0, 10), i === n - 2 ? 3 : 7, 2))];
}

const AGENTS_ALL_TIME = { data: [
  { agent: 'codex', session_count: 985, first_started_at: '2026-02-04T10:00:00Z' },
  { agent: 'claude', session_count: 200, first_started_at: '2026-03-01T10:00:00Z' },
  { agent: 'claude_code', session_count: 39, first_started_at: '2026-03-02T10:00:00Z' },
  { agent: 'antigravity', session_count: 62, first_started_at: '2026-05-01T10:00:00Z' },
] };

function spec(over: Record<string, unknown> = {}) {
  return {
    now: '2026-10-07T20:55:00Z',
    years: { 2024: 21, 2025: 248, 2026: 5755 },
    weeks: calendar('2025-10-07', 53),
    amon: {
      'analytics summary ranged': { total_sessions: 287 },
      'usage summary ranged': { total_input_tokens: 1000, total_output_tokens: 200, total_cache_read_tokens: 30, total_cache_write_tokens: 4 },
      'analytics agents': AGENTS_ALL_TIME,
      'analytics agents ranged': { data: [{ agent: 'codex', session_count: 200, first_started_at: '2026-09-09T00:00:00Z' }, { agent: 'claude', session_count: 87, first_started_at: '2026-09-10T00:00:00Z' }] },
    },
    ...over,
  };
}

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function snapshot(stub: ReturnType<typeof spec>, args: string[], previous: unknown = fixture('ok')) {
  const dir = mkdtempSync(path.join(tmpdir(), 'telemetry-snapshot-'));
  dirs.push(dir);
  const bin = path.join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  for (const [name, body] of Object.entries(BIN)) {
    writeFileSync(path.join(bin, name), `#!/usr/bin/env node\n${body}`);
    chmodSync(path.join(bin, name), 0o755);
  }
  writeFileSync(path.join(dir, 'preload.mjs'), PRELOAD);
  const prev = path.join(dir, 'published.json');
  if (previous) writeFileSync(prev, JSON.stringify(previous));
  const out = path.join(dir, 'candidate.json');
  const run = spawnSync(process.execPath, ['scripts/telemetry/snapshot.mjs', '--previous', prev, '--out', out, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${path.dirname(process.execPath)}`,
      NODE_OPTIONS: `--import ${path.join(dir, 'preload.mjs')}`,
      STUB_SPEC: JSON.stringify(stub),
      STUB_CALLS: path.join(dir, 'calls.jsonl'),
      XDG_STATE_HOME: path.join(dir, 'state'),
      HOME: dir,
    },
  });
  const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  return {
    status: run.status,
    stderr: run.stderr,
    raw: read(out),
    doc: read(out) ? JSON.parse(read(out)) : null,
    calls: read(path.join(dir, 'calls.jsonl')).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    state: (name: string) => read(path.join(dir, 'state', 'davisbuilds.net', 'telemetry', name)),
    statePath: (name: string) => path.join(dir, 'state', 'davisbuilds.net', 'telemetry', name),
  };
}

describe('the snapshot, against stubbed GitHub and agentmonitor', () => {
  it('writes a valid document from the stubbed readings', () => {
    const r = snapshot(spec(), []);
    expect(r.stderr).not.toMatch(/failed validation/);
    expect(r.status).toBe(0);
    expect(checkDocument(r.doc)).toEqual({ ok: true, value: r.doc });
    expect(r.doc.sources.github.weekly_contributions.start).toBe('2025-10-07');
    expect(r.doc.sources.agents.hosts[0].harness).toEqual([{ name: 'Codex', sessions: 985 }, { name: 'Claude Code', sessions: 239 }, { name: 'Antigravity', sessions: 62 }]);
  });

  it('splits the 30-day sessions by harness over the same days as the 30-day total', () => {
    const r = snapshot(spec(), []);
    const h = r.doc.sources.agents.hosts[0];
    expect(h.harness_30d).toEqual([{ name: 'Codex', sessions: 200 }, { name: 'Claude Code', sessions: 87 }]);
    expect(h.sessions_30d).toBe(287);
    const ranged = r.calls.filter((c) => c.args.includes('--date-from'));
    expect(ranged.map((c) => c.args.slice(0, 2).join(' '))).toContain('analytics agents');
    expect(new Set(ranged.map((c) => c.args.slice(2, 6).join(' '))).size).toBe(1);
  });

  it('counts 30 whole UTC days, and says so, even when run in a US evening', () => {
    const r = snapshot(spec({ now: '2026-12-16T01:30:00Z' }), []);
    expect(r.status).toBe(0);
    const ranged = r.calls.filter((c) => c.args.includes('--date-from'));
    expect(ranged).toHaveLength(2);
    for (const c of ranged) {
      expect(c.args.slice(2, 6)).toEqual(['--date-from', '2026-11-17', '--date-to', '2026-12-16']);
    }
    expect(r.calls.every((c) => c.tz === 'UTC')).toBe(true);
    expect(r.doc.sources.agents.hosts[0].window_30d).toEqual({ from: '2026-11-17', to: '2026-12-16', time_zone: 'UTC' });
  });

  it('keeps a host carried from schema 1 unavailable when its own read fails', () => {
    const stub = spec();
    delete (stub.amon as Record<string, unknown>)['analytics agents'];
    const r = snapshot(stub, [], fixture('v1'));
    expect(r.status).toBe(3);
    expect(r.stderr).not.toMatch(/failed validation/);
    expect(r.doc.sources.agents.status).toBe('unavailable');
    expect(r.doc.sources.agents.hosts.map((h: { status: string }) => h.status)).toEqual(['unavailable']);
  });

  it('publishes an accepted decrease without its reason, and keeps the reason in local state', () => {
    const reason = 'Deleted the scratch-tool repo';
    const r = snapshot(spec({ years: { 2024: 21, 2025: 248, 2026: 5600 } }), ['--accept-decrease', reason]);
    expect(r.status).toBe(0);
    expect(r.doc.sources.github.contributions_ytd).toBe(5600);
    expect(r.doc.sources.github.accepted_decrease).toEqual({ previous: 5755, at: '2026-10-07T20:00:00Z' });
    expect(r.raw).not.toContain('scratch-tool');
    expect(statSync(r.statePath('accepted-decreases.jsonl')).mode & 0o777).toBe(0o600);
    const log = r.state('accepted-decreases.jsonl').trim().split('\n').map((l) => JSON.parse(l));
    expect(log).toEqual([{ at: '2026-10-07T20:00:00Z', year: 2026, previous: 5755, next: 5600, reason }]);
  });

  it('never prints the reason, on a dry run or otherwise', () => {
    const years = { 2024: 21, 2025: 248, 2026: 5600 };
    for (const args of [['--dry-run'], []]) {
      const r = snapshot(spec({ years }), [...args, '--accept-decrease', 'Deleted the scratch-tool repo']);
      expect(r.status).toBe(0);
      expect(r.stderr).toMatch(/accepted a year-to-date decrease/);
      expect(r.stderr).not.toContain('scratch-tool');
    }
  });

  it('keeps the reason locally when the clock is not on a whole second', () => {
    const r = snapshot(spec({ now: '2026-10-07T20:55:00.123Z', years: { 2024: 21, 2025: 248, 2026: 5600 } }), ['--accept-decrease', 'Deleted the scratch-tool repo']);
    expect(r.status).toBe(0);
    expect(r.doc.sources.github.accepted_decrease).toEqual({ previous: 5755, at: '2026-10-07T20:00:00Z' });
    expect(r.state('accepted-decreases.jsonl')).toContain('Deleted the scratch-tool repo');
  });

  it('publishes every timestamp rounded down to the hour, carried readings included', () => {
    const previous = fixture('ok');
    const [macbook] = previous.sources.agents.hosts;
    previous.sources.agents.hosts.push({ ...macbook, host: 'mac-mini', read_at: '2026-10-07T18:42:13Z' });
    previous.sources.agents.read_at = '2026-10-07T18:42:13Z';
    const r = snapshot(spec({ now: '2026-10-07T20:55:07.123Z' }), [], previous);
    expect(r.status).toBe(0);
    const { github, agents } = r.doc.sources;
    expect(r.doc.generated_at).toBe('2026-10-07T20:00:00Z');
    expect(github.read_at).toBe('2026-10-07T20:00:00Z');
    expect(agents.hosts.map((h: { host: string; read_at: string }) => [h.host, h.read_at])).toEqual([['macbook', '2026-10-07T20:00:00Z'], ['mac-mini', '2026-10-07T18:00:00Z']]);
    expect(agents.read_at).toBe('2026-10-07T18:00:00Z');
    expect(r.raw.match(/\d{4}-\d\d-\d\dT[\d:.]+Z/g)!.every((t) => t.endsWith(':00:00Z'))).toBe(true);
  });

  it('rounds an acceptance carried from an earlier document, which the uploader still matches to its reason', () => {
    const previous = fixture('ok');
    previous.sources.github.accepted_decrease = { previous: 5800, at: '2026-10-06T09:31:45Z' };
    const r = snapshot(spec({ weeks: [] }), [], previous);
    expect(r.doc.sources.github.status).toBe('stale');
    expect(r.doc.sources.github.accepted_decrease).toEqual({ previous: 5800, at: '2026-10-06T09:00:00Z' });
  });

  it('reads a previous document published before schema 2 as its baseline', () => {
    const r = snapshot(spec({ years: { 2024: 21, 2025: 248, 2026: 5600 } }), [], fixture('v1'));
    expect(r.status).toBe(0);
    expect(r.stderr).toMatch(/year-to-date fell from 5,755 to 5,600/);
    expect(r.doc.sources.github).toEqual({ ...fixture('ok').sources.github, status: 'unavailable', accepted_decrease: { previous: 5800, at: '2026-10-05T12:00:00Z' } });
    expect(r.raw).not.toContain('scratch');
  });

  it('refuses a calendar that is not in Sunday weeks, publishing GitHub stale from the previous reading', () => {
    const weeks = calendar('2025-10-07', 53);
    weeks[5].firstDay = '2025-11-10';
    const r = snapshot(spec({ weeks }), []);
    expect(r.status).toBe(3);
    expect(r.stderr).toMatch(/week 5 starts 2025-11-10/);
    expect(r.doc.sources.github).toEqual({ ...fixture('ok').sources.github, status: 'stale' });
  });
});

describe('the validator and the upload baseline', () => {
  const validate = (...args: string[]) => spawnSync(process.execPath, ['scripts/telemetry/validate.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

  it('accepts a document published before schema 2 as the previous one, but never as the candidate', () => {
    expect(validate('tests/fixtures/telemetry/ok.json', '--previous', 'tests/fixtures/telemetry/v1.json').status).toBe(0);
    const old = validate('tests/fixtures/telemetry/v1.json');
    expect(old.status).toBe(1);
    expect(old.stderr).toMatch(/schema: expected 2, got 1/);
  });
});
