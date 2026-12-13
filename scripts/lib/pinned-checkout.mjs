import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

export function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1', GIT_TERMINAL_PROMPT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

// WHY: Only the pinned commit's bytes may be published, so a cached checkout is
// reset and cleaned (tracked edits, untracked and ignored files) before use.
export function pinnedCheckout({ label, repo, sha, dir, sparse = null }) {
  if (existsSync(path.join(dir, '.git'))) {
    try {
      if (git(dir, 'rev-parse', 'HEAD') === sha) {
        git(dir, 'reset', '-q', '--hard', sha);
        git(dir, 'clean', '-q', '-ffdx');
        if (git(dir, 'status', '--porcelain', '--untracked-files=all', '--ignored') === '') return dir;
      }
    } catch {}
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  git(dir, 'remote', 'add', 'origin', `${repo}.git`);
  if (sparse) git(dir, 'sparse-checkout', 'set', sparse);
  git(dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', sha);
  git(dir, 'checkout', '-q', 'FETCH_HEAD');
  const head = git(dir, 'rev-parse', 'HEAD');
  if (head !== sha) throw new Error(`${label}: checked out ${head}, expected ${sha}`);
  return dir;
}
