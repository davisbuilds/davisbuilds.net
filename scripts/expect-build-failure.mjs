// WHY: Use isolated output directories so the failure fixtures cannot replace the working build.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CASES = [
  { dir: './tests/fixtures/writing-bad', file: 'missing-confidence', field: 'confidence' },
  { dir: './tests/fixtures/writing-bad-date', file: 'impossible-date', field: 'created' },
  { dir: './tests/fixtures/writing-bad-future', file: 'future-published', field: 'published' },
  { dir: './tests/fixtures/writing-bad-comment', file: 'html-comment', field: 'HTML comment', absent: 'HIDDEN-COMMENT-MARKER' },
  { dir: './tests/fixtures/writing-bad-svg-comment', file: 'svg-comment', field: 'HTML comment', absent: 'SVG-COMMENT-MARKER' },
];

const leaked = (outDir, marker) =>
  readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(html|md|xml|txt|json)$/.test(f.name))
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => readFileSync(f, 'utf8').includes(marker))
    .map((f) => f.slice(outDir.length + 1));

let failed = false;
for (const c of CASES) {
  const outDir = mkdtempSync(join(tmpdir(), 'dbs-bad-build-'));
  const run = spawnSync('pnpm', ['exec', 'astro', 'build', '--force', '--outDir', outDir], {
    env: { ...process.env, DAVISBUILDS_CONTENT: c.dir },
    encoding: 'utf8',
  });
  const leaks = c.absent ? leaked(outDir, c.absent) : [];
  rmSync(outDir, { recursive: true, force: true });
  const output = `${run.stdout}\n${run.stderr}`;
  if (leaks.length) {
    failed = true;
    console.error(`FAIL ${c.file}: ${c.absent} reached the build output (${leaks.join(', ')})`);
  } else if (run.status !== 0 && output.includes(c.file) && output.includes(c.field)) {
    console.log(`PASS (build failed on ${c.file}.md, naming ${c.field})`);
  } else {
    failed = true;
    console.error(`FAIL ${c.file}: exit ${run.status}; output ${output.includes(c.file) ? 'names' : 'does not name'} the file`);
    console.error(output.slice(-2000));
  }
}
process.exit(failed ? 1 : 0);
