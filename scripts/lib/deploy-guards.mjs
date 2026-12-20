import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

export const ALLOW_UNTESTED = '--allow-untested';
const CHECKS_APP = 'github-actions';

export const FIXTURE_ENV = ['DAVISBUILDS_FIXTURES', 'DAVISBUILDS_CONTENT', 'DAVISBUILDS_ONESHOTS', 'DAVISBUILDS_GAMES', 'DAVISBUILDS_HARNESSVIZ'];
export const fixtureEnvSet = (env) => FIXTURE_ENV.filter((v) => env[v]);

export function readWorkflows(dir) {
  return readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort().map((f) => ({ file: f, text: readFileSync(path.join(dir, f), 'utf8') }));
}

const runsOnPushToMain = (on, file) => {
  if (on === 'push') return true;
  if (Array.isArray(on)) return on.includes('push');
  if (!on || typeof on !== 'object' || !('push' in on)) return false;
  const push = on.push ?? {};
  const branches = push.branches;
  if ('branches-ignore' in push || (branches ?? []).some((b) => /[*?[\]!+]/.test(String(b)))) {
    throw new Error(`${file}: its push filter uses a pattern or an ignore list, so it can't tell whether the workflow runs on main`);
  }
  return !branches || branches.includes('main');
};

// WHY: A job no other job needs is the one that reports the workflow's verdict,
// which is how the required checks (`test` aggregating its gate and demo jobs,
// `check` on its own) are set up in branch protection.
export function requiredChecks(workflows) {
  const names = [];
  for (const { file, text } of workflows) {
    const wf = parse(text);
    if (!runsOnPushToMain(wf?.on, file)) continue;
    const jobs = Object.entries(wf.jobs ?? {});
    const needed = new Set(jobs.flatMap(([, job]) => [job?.needs ?? []].flat()));
    for (const [id, job] of jobs) {
      if (needed.has(id)) continue;
      const name = job?.name ?? id;
      if (typeof name !== 'string' || name.includes('${{')) throw new Error(`${file}: job ${id} has a computed name, so its check can't be named before it runs`);
      names.push(name);
    }
  }
  if (!names.length) throw new Error('no workflow runs on a push to main, so there is no required check to confirm');
  return names;
}

// WHY: Pull-request runs attach to the branch head but test GitHub's merge of it
// into main, so only a push run of this exact commit shows that it passed.
function checkProblems(sha, names, api) {
  const problems = [];
  const suites = new Map();
  const pushOfSha = (run) => {
    const id = run.check_suite?.id;
    if (id === undefined) return false;
    if (!suites.has(id)) suites.set(id, api(`repos/{owner}/{repo}/actions/runs?check_suite_id=${id}`)?.workflow_runs ?? []);
    return suites.get(id).some((w) => w.event === 'push' && w.head_sha === sha);
  };
  for (const name of names) {
    const res = api(`repos/{owner}/{repo}/commits/${sha}/check-runs?check_name=${encodeURIComponent(name)}&filter=all&per_page=100`);
    const runs = (res?.check_runs ?? []).filter((r) => r.name === name && r.app?.slug === CHECKS_APP && pushOfSha(r));
    const latest = runs.sort((a, b) => b.id - a.id)[0];
    if (!latest) problems.push(`${name}: missing (no run from a push of ${sha.slice(0, 7)})`);
    else if (latest.status !== 'completed') problems.push(`${name}: pending (${latest.status})`);
    else if (latest.conclusion !== 'success') problems.push(`${name}: ${latest.conclusion}`);
  }
  return problems;
}

/**
 * Before a build: confirm every required check succeeded in a push run of
 * exactly `sha`. A branch deploy (`allowBranch`) can't be confirmed that way,
 * so it needs `allowUntested`.
 * Returns a line to log; throws with what is missing, pending or failed, and
 * when GitHub can't be read. `workflows()` returns the workflow files, read
 * only when the gate runs; `api(path)` returns parsed `gh api` JSON.
 */
export function ciGate({ sha, workflows, api, allowUntested, allowBranch = false }) {
  const short = sha.slice(0, 7);
  if (allowUntested) return `CI: not confirmed for ${short} (${ALLOW_UNTESTED})`;
  if (allowBranch) throw new Error(`--allow-branch needs ${ALLOW_UNTESTED}: CI confirms only a push run of the exact commit, and a branch's pull-request runs test its merge into main instead`);
  const names = requiredChecks(workflows());
  let problems;
  try {
    problems = checkProblems(sha, names, api);
  } catch (e) {
    throw new Error(`couldn't read the check runs for ${short} from GitHub (${String(e.message).split('\n')[0]}); pass ${ALLOW_UNTESTED} to deploy without confirming CI`);
  }
  if (problems.length) throw new Error(`${short} has not passed its required checks:\n  ${problems.join('\n  ')}\nwait for CI, or pass ${ALLOW_UNTESTED} to deploy it anyway`);
  return `CI: ${names.join(', ')} passed on ${short}`;
}
