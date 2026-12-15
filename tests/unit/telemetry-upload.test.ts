import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const fixture = (name: string) => JSON.parse(readFileSync(path.join(ROOT, `tests/fixtures/telemetry/${name}.json`), 'utf8'));

// WHY: The uploader runs as the owner runs it, but PATH holds only this ssh
// stub and node, so nothing can reach a real server; the stub records what
// would have been sent.
const SSH = `#!/usr/bin/env node
const fs = require('node:fs');
const input = fs.readFileSync(0, 'utf8');
fs.appendFileSync(process.env.STUB_SENT, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
console.log('stored');
`;

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function setup({ previous, journal }: { previous?: unknown; journal?: unknown[] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'telemetry-upload-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(path.join(dir, 'bin', 'ssh'), SSH);
  chmodSync(path.join(dir, 'bin', 'ssh'), 0o755);
  const state = path.join(dir, 'state', 'davisbuilds.net', 'telemetry');
  mkdirSync(state, { recursive: true });
  if (previous) writeFileSync(path.join(state, 'published.json'), JSON.stringify(previous));
  if (journal) writeFileSync(path.join(state, 'accepted-decreases.jsonl'), journal.map((j) => `${JSON.stringify(j)}\n`).join(''));
  const upload = (args: string[], candidate?: unknown) => {
    if (candidate) writeFileSync(path.join(state, 'candidate.json'), JSON.stringify(candidate));
    const run = spawnSync(process.execPath, ['scripts/telemetry/upload.mjs', ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { PATH: `${path.join(dir, 'bin')}:${path.dirname(process.execPath)}`, XDG_STATE_HOME: path.join(dir, 'state'), HOME: dir, STUB_SENT: path.join(dir, 'sent.jsonl'), DAVISBUILDS_TELEMETRY_HOST: 'stub-telemetry' },
    });
    const sentFile = path.join(dir, 'sent.jsonl');
    const sent = existsSync(sentFile) ? readFileSync(sentFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    return { status: run.status, stderr: run.stderr, stdout: run.stdout, sent };
  };
  const read = (name: string) => (existsSync(path.join(state, name)) ? JSON.parse(readFileSync(path.join(state, name), 'utf8')) : null);
  return { upload, read };
}

const decreased = () => {
  const d = fixture('ytd-decrease');
  d.sources.github.accepted_decrease = { previous: 5755, at: '2026-10-07T22:00:00Z' };
  return d;
};

describe('upload: an accepted decrease needs its reason kept locally', () => {
  it('refuses a document whose new accepted decrease has no journal entry, as a dry-run preview would', () => {
    const { upload } = setup({ previous: fixture('ok') });
    const r = upload([], decreased());
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/accepted_decrease: no reason kept for it/);
    expect(r.sent).toEqual([]);
  });

  it('uploads it once the journal holds the reason', () => {
    const journal = [{ at: '2026-10-07T22:00:00Z', year: 2026, previous: 5755, next: 5600, reason: 'Deleted the scratch-tool repo' }];
    const { upload, read } = setup({ previous: fixture('ok'), journal });
    const r = upload([], decreased());
    expect(r.status).toBe(0);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0].args).toEqual(['-o', 'BatchMode=yes', 'stub-telemetry', 'put']);
    expect(r.sent[0].input).not.toContain('scratch-tool');
    expect(read('published.json')).toEqual(decreased());
  });

  it('uploads an acceptance carried from the previous document without asking again', () => {
    const { upload } = setup({ previous: decreased() });
    expect(upload([], decreased()).status).toBe(0);
  });

  it('matches an acceptance recorded to the second, before timestamps were rounded, to its hour', () => {
    const toSecond = decreased();
    toSecond.sources.github.accepted_decrease.at = '2026-10-07T22:14:09Z';
    const journal = [{ at: '2026-10-07T22:14:09Z', year: 2026, previous: 5755, next: 5600, reason: 'Deleted the scratch-tool repo' }];
    expect(setup({ previous: toSecond }).upload([], decreased()).status).toBe(0);
    expect(setup({ previous: fixture('ok'), journal }).upload([], decreased()).status).toBe(0);
    const other = decreased();
    other.sources.github.accepted_decrease.at = '2026-10-07T23:00:00Z';
    expect(setup({ previous: fixture('ok'), journal }).upload([], other).status).toBe(1);
  });
});

describe('upload: rolling back across a schema bump', () => {
  it('keeps the last document of the older schema when a newer one replaces it as the baseline', () => {
    const { upload, read } = setup({ previous: fixture('v1') });
    expect(upload([], fixture('ok')).status).toBe(0);
    expect(read('published-v1.json')).toEqual(fixture('v1'));
    expect(read('published.json')).toEqual(fixture('ok'));
  });

  it('never sends an older-schema document through a normal upload', () => {
    const { upload } = setup({ previous: fixture('ok') });
    const r = upload([], fixture('v1'));
    expect(r.status).toBe(1);
    expect(r.sent).toEqual([]);
  });

  it('restores the kept older document on request, without its decrease record, leaving the baseline alone', () => {
    const { upload, read } = setup({ previous: fixture('v1') });
    upload([], fixture('ok'));
    const r = upload(['--restore-schema', '1']);
    expect(r.status).toBe(0);
    expect(r.sent).toHaveLength(2);
    const restored = JSON.parse(r.sent[1].input);
    const { accepted_decrease: _, ...github } = fixture('v1').sources.github;
    expect(restored).toEqual({ ...fixture('v1'), sources: { ...fixture('v1').sources, github } });
    expect(read('published.json')).toEqual(fixture('ok'));
  });

  it('refuses a restore with no kept copy, or of the current schema', () => {
    const { upload } = setup({ previous: fixture('ok') });
    expect(upload(['--restore-schema', '1']).stderr).toMatch(/no schema 1 document kept/);
    expect(upload(['--restore-schema', '2']).stderr).toMatch(/older than the current schema 2/);
    expect(upload(['--restore-schema', '1']).sent).toEqual([]);
  });
});
