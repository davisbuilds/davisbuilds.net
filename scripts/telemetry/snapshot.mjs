#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { checkDocument, HOSTS, SCHEMA_VERSION, toHour, upgradeDocument, WINDOW_DAYS, worse } from '../../src/lib/telemetry-schema.ts';
import { CANDIDATE, DECREASES, PUBLISHED } from './state.mjs';
import { applyRules, carryForward, checkAgainstPrevious, GITHUB_CONTROL, githubControlPasses, mergeHosts, toPublished } from '../../src/lib/telemetry-rules.ts';
import { countMergedPullRequests, weeklySeries } from '../../src/lib/telemetry-github.ts';

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    previous: { type: 'string' },
    out: { type: 'string' },
    'accept-decrease': { type: 'string' },
  },
});

const previousPath = values.previous ?? PUBLISHED;
const outPath = values.out ?? CANDIDATE;

const now = Date.now();
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const day = (ms) => iso(ms).slice(0, 10);
const DAY = 86_400_000;
const failures = [];

function loadPrevious() {
  if (!existsSync(previousPath)) return null;
  const checked = checkDocument(upgradeDocument(JSON.parse(readFileSync(previousPath, 'utf8'))));
  if (!checked.ok) throw new Error(`${previousPath} is not a valid published document:\n  ${checked.errors.join('\n  ')}`);
  return checked.value;
}

// WHY: the weekly series is GitHub's own trailing-year calendar (the profile
// graph), which stays inside the API's one-year limit on any weekday. It
// starts a year back, usually mid-week, so its first week is partial.
// The control year (GITHUB_CONTROL, shared with the validator) must be in
// the per-year totals, so the published document carries its own proof.
const FIRST_YEAR = GITHUB_CONTROL.year;

async function graphql(query, variables = {}) {
  const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'davisbuilds.net-telemetry' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL answered ${res.status}`);
  const body = await res.json();
  if (body.errors?.length) throw new Error(`GitHub GraphQL: ${body.errors.map((e) => e.message).join('; ')}`);
  return body.data;
}

const MERGED_PRS = `query($cursor: String) {
  viewer { pullRequests(states: MERGED, first: 100, after: $cursor, orderBy: { field: UPDATED_AT, direction: DESC }) {
    nodes { id mergedAt updatedAt }
    pageInfo { hasNextPage endCursor }
  } }
}`;

async function readGithub() {
  const year = new Date(now).getUTCFullYear();
  const years = Array.from({ length: year - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
  const query = `query {
    viewer {
      ${years.map((y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y === year ? iso(now) : `${y}-12-31T23:59:59Z`}") { contributionCalendar { totalContributions } }`).join('\n      ')}
      weekly: contributionsCollection { contributionCalendar { weeks { firstDay contributionDays { contributionCount } } } }
    }
  }`;
  const v = (await graphql(query)).viewer;
  const mergedPrs = await countMergedPullRequests(
    async (cursor) => (await graphql(MERGED_PRS, { cursor })).viewer.pullRequests,
    now - 30 * DAY,
    now,
  );
  const byYear = years.map((y) => ({ year: y, total: v[`y${y}`].contributionCalendar.totalContributions }));
  const control = byYear.find((y) => y.year === GITHUB_CONTROL.year).total;
  return {
    control,
    source: {
      status: 'ok',
      read_at: iso(now),
      year,
      contributions_ytd: byYear.at(-1).total,
      contributions_by_year: byYear,
      pull_requests_30d: mergedPrs,
      weekly_contributions: weeklySeries(v.weekly.contributionCalendar.weeks),
    },
  };
}

// WHY: agentmonitor's own read contracts (`amon … --json`), so the numbers match its app:
// sessions from Analytics, tokens (every bucket, as its Monitor counts them)
// from Usage. Harness names map onto the allowlist; anything new is "Other".
// The 30-day sessions are the 30-day by-agent rows summed, so the split by
// harness always adds up to the total it breaks down.
const HARNESS = { codex: 'Codex', claude: 'Claude Code', claude_code: 'Claude Code', antigravity: 'Antigravity', opencode: 'OpenCode', pi: 'Pi', cursor: 'Cursor', gemini: 'Gemini CLI' };

const host = execFileSync('hostname', ['-s'], { encoding: 'utf8' }).trim();

function readAgents() {
  if (!HOSTS.includes(host)) throw new Error(`host "${host}" is not a reporting host (${HOSTS.join(', ')})`);
  // WHY: agentmonitor reads a bare day in its reporting zone, the machine's by
  // default; pinning it to UTC makes the days asked for the days counted.
  const env = { ...process.env, AGENTMONITOR_TIMEZONE: 'UTC' };
  const amon = (...args) => JSON.parse(execFileSync('amon', [...args, '--json'], { encoding: 'utf8', timeout: 60_000, env }));
  const window = { from: day(now - (WINDOW_DAYS - 1) * DAY), to: day(now), time_zone: 'UTC' };
  const range = ['--date-from', window.from, '--date-to', window.to];
  const usage = amon('usage', 'summary', ...range);
  const agents = amon('analytics', 'agents').data;
  const recent = byHarness(amon('analytics', 'agents', ...range).data);
  return {
    host,
    status: 'ok',
    read_at: iso(now),
    since: agents.map((a) => a.first_started_at.slice(0, 10)).sort()[0] ?? day(now),
    sessions_30d: recent.reduce((n, h) => n + h.sessions, 0),
    tokens_30d: usage.total_input_tokens + usage.total_output_tokens + usage.total_cache_read_tokens + usage.total_cache_write_tokens,
    window_30d: window,
    harness: byHarness(agents),
    harness_30d: recent,
  };
}

function byHarness(rows) {
  const harness = new Map();
  for (const a of rows) {
    const name = HARNESS[a.agent] ?? 'Other';
    harness.set(name, (harness.get(name) ?? 0) + a.session_count);
  }
  return [...harness].map(([name, sessions]) => ({ name, sessions })).sort((a, b) => b.sessions - a.sessions);
}

const previous = loadPrevious();
const prev = previous?.sources;

let github, githubControlOk = false;
try {
  const read = await readGithub();
  githubControlOk = githubControlPasses(read.source);
  if (!githubControlOk) throw new Error(`the ${GITHUB_CONTROL.year} control returned ${read.control}, expected ${GITHUB_CONTROL.total}`);
  github = read.source;
} catch (e) {
  failures.push(`github: ${e.message}`);
  github = carryForward(prev?.github, now);
}

let agents;
try {
  agents = mergeHosts([readAgents()], prev?.agents.hosts ?? [], now);
} catch (e) {
  failures.push(`agents: ${e.message}`);
  // WHY: This host's read failed: its last report carries forward as stale. Other
  // hosts keep their own 48-hour clock.
  const hosts = prev?.agents.hosts ?? [];
  const own = hosts.find((h) => h.host === host);
  const carried = own ? [{ ...own, status: worse(own.status, carryForward(own, now).status) }] : [];
  agents = mergeHosts(carried, hosts, now);
}

const candidate = { schema: SCHEMA_VERSION, generated_at: iso(now), producer: 'snapshot', sources: { github, agents } };
const applied = applyRules(candidate, previous, { now, githubControlOk, acceptDecrease: values['accept-decrease'] });
const document = toPublished(applied.document), notes = applied.notes;
const checked = checkDocument(document);
const errors = checked.ok ? checkAgainstPrevious(checked.value, previous) : checked.errors;

for (const n of [...failures, ...notes]) console.error(`note: ${n}`);
if (errors.length) {
  console.error('the candidate failed validation; nothing was written:');
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}

const g = document.sources.github, a = document.sources.agents;
console.error(`github: ${g.status}${g.contributions_ytd !== undefined ? ` · ${g.contributions_ytd} contributions in ${g.year} · ${g.pull_requests_30d} PRs merged (30d)` : ''}`);
console.error(`agents: ${a.status} · ${a.hosts.map((h) => `${h.host} ${h.status}: ${h.sessions_30d} sessions, ${h.tokens_30d} tokens (30d)`).join('; ') || 'no hosts'}`);

const json = `${JSON.stringify(document, null, 2)}\n`;
if (values['dry-run']) {
  process.stdout.write(json);
} else {
  const accepted = g.accepted_decrease;
  if (accepted && accepted.at === toHour(iso(now)) && values['accept-decrease']) {
    // WHY: The reason is the owner's own note and may name a private repository,
    // so it stays on this machine, readable by its owner only, and is kept
    // before the candidate that records only the total and time can be uploaded.
    mkdirSync(path.dirname(DECREASES), { recursive: true, mode: 0o700 });
    appendFileSync(DECREASES, `${JSON.stringify({ at: accepted.at, year: g.year, previous: accepted.previous, next: g.contributions_ytd, reason: values['accept-decrease'] })}\n`, { mode: 0o600 });
    chmodSync(DECREASES, 0o600);
    console.error(`kept the reason in ${DECREASES}`);
  }
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(`${outPath}.tmp`, json);
  renameSync(`${outPath}.tmp`, outPath);
  console.error(`wrote ${outPath}`);
  console.error('publish it with: node scripts/telemetry/upload.mjs');
}
process.exit(failures.length ? 3 : 0);
