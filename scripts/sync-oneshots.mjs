import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GAMES } from '../src/data/games.ts';
import { syncOneshots } from '../src/lib/oneshots/sync.ts';
import { pinnedCheckout } from './lib/pinned-checkout.mjs';

const root = path.resolve(import.meta.dirname, '..');
const generatedDir = path.join(root, 'src/generated/oneshots');
const publicDir = path.join(root, 'public/oneshots');
const nodeModules = path.join(root, 'node_modules');

const checkout = (repo, sha) => pinnedCheckout({ label: 'oneshots', repo, sha, dir: path.join(root, '.cache/oneshots', sha), sparse: 'runs' });

async function releasesFromGitHub(repo) {
  const api = repo.replace('https://github.com/', 'https://api.github.com/repos/');
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'davisbuilds.net-build' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`${api}/releases?per_page=100`, { headers });
  if (!res.ok) throw new Error(`oneshots: GitHub releases request failed (${res.status}); the build can't tell which run assets are published`);
  const list = await res.json();
  return new Map(list.map((r) => [r.tag_name, new Set(r.assets.map((a) => a.name))]));
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const gamesDir = process.env.DAVISBUILDS_GAMES;
const moved = new Set((gamesDir ? readJson(path.join(path.resolve(root, gamesDir), 'games.json')).games : GAMES).map((g) => g.slug));

let opts;
if (process.env.DAVISBUILDS_ONESHOTS) {
  const dir = path.resolve(root, process.env.DAVISBUILDS_ONESHOTS);
  const releases = readJson(path.join(dir, 'releases.json'));
  opts = {
    runsDir: path.join(dir, 'runs'),
    releases: new Map(Object.entries(releases).map(([tag, assets]) => [tag, new Set(assets)])),
    source: { kind: 'fixtures', repo: 'https://example.com/oneshots', sha: 'f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1' },
  };
} else {
  const lock = readJson(path.join(root, 'src/data/oneshots.lock.json'));
  if (!/^[0-9a-f]{40}$/.test(lock.sha)) throw new Error('oneshots: the lock needs a full 40-character commit SHA');
  opts = {
    runsDir: path.join(checkout(lock.repo, lock.sha), 'runs'),
    releases: await releasesFromGitHub(lock.repo),
    source: { kind: 'repository', repo: lock.repo, sha: lock.sha },
  };
}

const data = await syncOneshots({ ...opts, generatedDir, publicDir, nodeModules, moved });

const label = data.source.kind === 'repository' ? `${data.source.repo} @ ${data.source.sha.slice(0, 7)}` : 'fixtures';
const runnable = data.runs.filter((r) => r.demo).length;
console.log(`oneshots: ${data.runs.length} runs from ${label}; ${runnable} runnable demos`);

if (data.source.kind === 'repository') {
  const since = process.argv.includes('--since') ? process.argv[process.argv.indexOf('--since') + 1] : null;
  let base = since;
  if (!base) {
    let committed = null;
    try {
      committed = JSON.parse(execFileSync('git', ['show', 'HEAD:src/data/oneshots.lock.json'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    } catch {
      console.log('  (no lock at HEAD to compare with; pass --since <sha> to list changed demo files)');
    }
    if (committed && committed.sha !== data.source.sha) base = committed.sha;
    else if (committed) console.log('  (lock unchanged since HEAD; pass --since <sha> to list demo files changed since another commit)');
  }
  if (base) {
    if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('oneshots: --since needs a full 40-character commit SHA');
    const tmp = mkdtempSync(path.join(tmpdir(), 'oneshots-baseline-'));
    try {
      await syncOneshots({ ...opts, moved, runsDir: path.join(checkout(data.source.repo, base), 'runs'), source: { ...data.source, sha: base }, generatedDir: path.join(tmp, 'generated'), publicDir: path.join(tmp, 'public'), nodeModules });
      const before = readJson(path.join(tmp, 'generated/demo-files.json')).files;
      const after = readJson(path.join(generatedDir, 'demo-files.json')).files;
      const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]).sort();
      console.log(`  demo files changed since ${base.slice(0, 7)}: ${changed.length}`);
      for (const k of changed) console.log(`  ${!(k in before) ? 'added  ' : !(k in after) ? 'removed' : 'changed'} ${k}`);
    } catch (e) {
      console.log(`  baseline ${base.slice(0, 7)} doesn't sync with the current code, so every demo file is new to review: ${e.message}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
}
