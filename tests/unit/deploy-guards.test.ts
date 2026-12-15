import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ciGate, FIXTURE_ENV, fixtureEnvSet, readWorkflows, requiredChecks } from '../../scripts/lib/deploy-guards.mjs';

const SHA = 'a'.repeat(40);
const WORKFLOWS = [
  {
    file: 'site.yml',
    text: 'on:\n  push:\n    branches: [main]\n  pull_request:\njobs:\n  gate:\n    name: Gate\n    runs-on: x\n  demos:\n    runs-on: x\n  test:\n    needs: [gate, demos]\n    runs-on: x\n',
  },
  { file: 'hygiene.yml', text: 'on:\n  pull_request:\n  push:\n    branches: [main]\njobs:\n  check:\n    runs-on: x\n' },
  { file: 'pr-only.yml', text: 'on:\n  pull_request:\njobs:\n  lint:\n    runs-on: x\n' },
];

type Run = { id: number; name: string; status: string; conclusion: string | null; app: { slug: string }; check_suite: { id: number } };
const PUSH = 1;
const run = (id: number, name: string, status = 'completed', conclusion: string | null = 'success', app = 'github-actions', suite = PUSH): Run => ({ id, name, status, conclusion, app: { slug: app }, check_suite: { id: suite } });

const SUITES: Record<number, { event: string; head_sha: string }> = {
  [PUSH]: { event: 'push', head_sha: SHA },
  2: { event: 'pull_request', head_sha: SHA },
  3: { event: 'push', head_sha: 'b'.repeat(40) },
};

function client(runs: Run[]) {
  const calls: string[] = [];
  const api = (p: string) => {
    calls.push(p);
    const q = new URL(p, 'https://x/').searchParams;
    if (q.has('check_suite_id')) {
      const suite = SUITES[Number(q.get('check_suite_id'))];
      return { total_count: suite ? 1 : 0, workflow_runs: suite ? [suite] : [] };
    }
    const matching = runs.filter((r) => r.name === q.get('check_name'));
    return { total_count: matching.length, check_runs: matching };
  };
  return { api, calls };
}

describe('the checks a deploy requires', () => {
  it('are the final jobs of every workflow that runs on a push to main', () => {
    expect(requiredChecks(WORKFLOWS)).toEqual(['test', 'check']);
  });

  it("are, for this repository's workflows, the two jobs branch protection requires", () => {
    expect(requiredChecks(readWorkflows('.github/workflows'))).toEqual(['test', 'check']);
  });

  it('refuse to guess when a push filter uses a pattern or an ignore list', () => {
    const job = 'jobs:\n  a:\n    runs-on: x\n';
    expect(() => requiredChecks([{ file: 'glob.yml', text: `on:\n  push:\n    branches: ['ma*']\n${job}` }])).toThrow(/glob\.yml/);
    expect(() => requiredChecks([{ file: 'ignore.yml', text: `on:\n  push:\n    branches-ignore: [dev]\n${job}` }])).toThrow(/ignore\.yml/);
    expect(requiredChecks([{ file: 'other.yml', text: `on:\n  push:\n    branches: [release]\n${job}` }, WORKFLOWS[1]])).toEqual(['check']);
  });

  it('refuse to guess when no workflow runs on a push to main, or a job name is computed', () => {
    expect(() => requiredChecks([WORKFLOWS[2]])).toThrow(/no workflow/);
    expect(() => requiredChecks([{ file: 'x.yml', text: 'on: { push: { branches: [main] } }\njobs:\n  a:\n    name: ${{ matrix.os }}\n' }])).toThrow(/x\.yml/);
  });
});

describe('the CI gate before a deploy builds', () => {
  const gate = (runs: Run[], allowUntested = false) => {
    const c = client(runs);
    return { c, go: () => ciGate({ sha: SHA, workflows: () => WORKFLOWS, api: c.api, allowUntested }) };
  };

  it('passes when every required check succeeded on exactly this commit', () => {
    const { c, go } = gate([run(1, 'test'), run(2, 'check'), run(3, 'Dependabot', 'completed', 'failure')]);
    expect(go()).toMatch(/test, check passed on aaaaaaa/);
    expect(c.calls.filter((p) => p.includes('/check-runs')).every((p) => p.includes(`commits/${SHA}/check-runs`))).toBe(true);
  });

  it('names a missing check', () => {
    expect(gate([run(1, 'test')]).go).toThrow(/check: missing/);
  });

  it('names a pending check', () => {
    expect(gate([run(1, 'test', 'in_progress', null), run(2, 'check')]).go).toThrow(/test: pending \(in_progress\)/);
  });

  it('names a failed check, and says how to override', () => {
    expect(gate([run(1, 'test', 'completed', 'failure'), run(2, 'check')]).go).toThrow(/test: failure.*--allow-untested/s);
  });

  it('reads the newest run of a re-run check', () => {
    expect(gate([run(5, 'test'), run(1, 'test', 'completed', 'failure'), run(2, 'check')]).go()).toMatch(/passed/);
    expect(gate([run(1, 'test'), run(5, 'test', 'completed', 'cancelled'), run(2, 'check')]).go).toThrow(/test: cancelled/);
  });

  it('ignores a check of the same name from another app', () => {
    expect(gate([run(1, 'test', 'completed', 'success', 'someone-else'), run(2, 'check')]).go).toThrow(/test: missing/);
  });

  it('accepts only runs from a push of exactly this commit', () => {
    expect(gate([run(1, 'test', 'completed', 'success', 'github-actions', 2), run(2, 'check')]).go).toThrow(/test: missing \(no run from a push of aaaaaaa\)/);
    expect(gate([run(1, 'test', 'completed', 'success', 'github-actions', 3), run(2, 'check')]).go).toThrow(/test: missing/);
    expect(gate([run(1, 'test'), run(5, 'test', 'completed', 'failure', 'github-actions', 2), run(2, 'check')]).go()).toMatch(/passed/);
    const { c, go } = gate([run(1, 'test'), run(2, 'check')]);
    go();
    expect(c.calls.filter((p) => p.includes('check_suite_id'))).toEqual([`repos/{owner}/{repo}/actions/runs?check_suite_id=${PUSH}`]);
  });

  it('refuses --allow-branch without --allow-untested, since a branch has no push run to confirm', () => {
    const c = client([run(1, 'test'), run(2, 'check')]);
    expect(() => ciGate({ sha: SHA, workflows: () => WORKFLOWS, api: c.api, allowUntested: false, allowBranch: true })).toThrow(/--allow-branch needs --allow-untested/);
    expect(c.calls).toEqual([]);
    expect(ciGate({ sha: SHA, workflows: () => WORKFLOWS, api: c.api, allowUntested: true, allowBranch: true })).toMatch(/not confirmed/);
  });

  it('fails closed when GitHub cannot be read', () => {
    const api = () => {
      throw new Error('gh: could not resolve host');
    };
    expect(() => ciGate({ sha: SHA, workflows: () => WORKFLOWS, api, allowUntested: false })).toThrow(/couldn't read.*could not resolve host.*--allow-untested/s);
  });

  it('with --allow-untested, deploys without asking GitHub or reading workflows, and says so', () => {
    const { c, go } = gate([], true);
    expect(go()).toMatch(/not confirmed/);
    expect(c.calls).toEqual([]);
    const unread = () => {
      throw new Error('no .github/workflows');
    };
    expect(ciGate({ sha: SHA, workflows: unread, api: c.api, allowUntested: true })).toMatch(/not confirmed/);
  });
});

describe('the production-build guard', () => {
  const ROOT = path.resolve(import.meta.dirname, '../..');
  const buildInputs = [
    ...readdirSync(path.join(ROOT, 'scripts')).filter((f) => /^sync-.*\.mjs$/.test(f)).map((f) => `scripts/${f}`),
    'astro.config.mjs',
    ...readdirSync(path.join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|mjs|astro)$/.test(f) && !f.startsWith('generated')).map((f) => `src/${f}`),
  ];
  const read = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
  const envReads = [...new Set(buildInputs.flatMap((f) => [...read(f).matchAll(/process\.env\.(DAVISBUILDS_\w+)/g)].map((m) => m[1])))].sort();
  const fixtureBuild = [...new Set([...JSON.parse(read('package.json')).scripts['build:fixtures'].matchAll(/\b(DAVISBUILDS_\w+)=/g)].map((m) => m[1]))].sort();

  it('control: finds the variables the build reads and the fixture build sets', () => {
    expect(envReads).toContain('DAVISBUILDS_ONESHOTS');
    expect(fixtureBuild).toContain('DAVISBUILDS_FIXTURES');
  });

  it('refuses every variable that points the build at fixtures', () => {
    expect([...FIXTURE_ENV].sort()).toEqual(envReads);
    for (const v of fixtureBuild) expect(FIXTURE_ENV).toContain(v);
    expect(fixtureEnvSet(Object.fromEntries(envReads.map((v) => [v, 'x'])))).toEqual(FIXTURE_ENV);
    expect(fixtureEnvSet({ DAVISBUILDS_DEPLOY_HOST: 'x', DAVISBUILDS_CONTENT: '' })).toEqual([]);
  });
});
