import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/import-essay.mjs');
const NOTE = `---
title: Working with Agents
description: Lessons from building with agents
type: article
status: finished
confidence: likely
importance: 8
created: 2026-08-16
updated: 2026-10-09
published: 2026-10-10
tags:
  - agents
---
Body text.
`;

let site: string;
let vault: string;
const essay = () => join(site, 'src/content/writing/working-with-agents.md');

function importNote(relative: string) {
  const file = join(vault, relative);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, NOTE);
  return spawnSync(process.execPath, [SCRIPT, file], { cwd: site, encoding: 'utf8' });
}

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'import-essay-'));
  site = join(root, 'site');
  vault = join(root, 'vault');
  mkdirSync(join(site, 'src/content/writing'), { recursive: true });
  mkdirSync(join(vault, '.obsidian'), { recursive: true });
});

afterEach(() => rmSync(join(site, '..'), { recursive: true, force: true }));

describe('scripts/import-essay.mjs', () => {
  it('keeps the note\'s vault folders out of the committed essay', () => {
    const run = importNote('Client Work/Drafts/Working with Agents.md');
    expect(run.status, run.stderr).toBe(0);
    const header = readFileSync(essay(), 'utf8').split('\n')[1];
    expect(header).toContain('"Working with Agents.md"');
    expect(header).not.toMatch(/Client Work|Drafts/);
  });

  it('re-imports the same note, and refuses a note with the same name from another folder', () => {
    expect(importNote('A/Working with Agents.md').status).toBe(0);
    expect(importNote('A/Working with Agents.md').stdout).toContain('(unchanged)');
    const other = importNote('B/Working with Agents.md');
    expect(other.status).toBe(1);
    expect(other.stderr).toContain('already exists');
  });

  it('recognises an essay that recorded the note\'s full path as the same note', () => {
    const recorded = '---\n# imported from vault note "Projects/Writing/Working with Agents.md"; edit it there and re-run scripts/import-essay.mjs\ntitle: "Old"\n---\nOld body.\n';
    writeFileSync(essay(), recorded);
    expect(importNote('Elsewhere/Working with Agents.md').status).toBe(1);
    expect(readFileSync(essay(), 'utf8')).toBe(recorded);
    const same = importNote('Projects/Writing/Working with Agents.md');
    expect(same.status, same.stderr).toBe(0);
    expect(same.stdout).toContain('(updated)');
    expect(readFileSync(essay(), 'utf8').split('\n')[1]).not.toContain('Projects/Writing');
  });
});
