import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

function writeNote(relative: string, text = NOTE) {
  const file = join(vault, relative);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
  return file;
}

function importNote(relative: string, text = NOTE) {
  const file = writeNote(relative, text);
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

const header = () => readFileSync(essay(), 'utf8').split('\n')[1];

describe('scripts/import-essay.mjs', () => {
  it('records only the note\'s file name in the committed essay', () => {
    const run = importNote('Client Work/Drafts/Working with Agents.md');
    expect(run.status, run.stderr).toBe(0);
    expect(header()).toBe('# imported from vault note "Working with Agents.md"; edit it there and re-run scripts/import-essay.mjs');
  });

  it('treats a note moved to another folder as the same note', () => {
    expect(importNote('A/Working with Agents.md').status).toBe(0);
    expect(importNote('A/Working with Agents.md').stdout).toContain('(unchanged)');
    rmSync(join(vault, 'A'), { recursive: true });
    const moved = importNote('B/Working with Agents.md');
    expect(moved.status, moved.stderr).toBe(0);
    expect(moved.stdout).toContain('(unchanged)');
  });

  it('refuses while the vault holds two notes with that file name, naming both only in its output', () => {
    writeNote('A/Working with Agents.md');
    const twice = importNote('B/Working with Agents.md');
    expect(twice.status).toBe(1);
    expect(twice.stderr).toContain('A/Working with Agents.md');
    expect(twice.stderr).toContain('B/Working with Agents.md');
    expect(existsSync(essay())).toBe(false);
  });

  it('ignores notes in hidden folders such as the trash', () => {
    writeNote('.trash/Working with Agents.md');
    const run = importNote('A/Working with Agents.md');
    expect(run.status, run.stderr).toBe(0);
  });

  it('never imports a note from a hidden folder, so the trash cannot replace the live essay', () => {
    expect(importNote('Notes/Working with Agents.md').status).toBe(0);
    const before = readFileSync(essay(), 'utf8');
    const trash = importNote('.trash/Working with Agents.md', NOTE.replace('Body text.', 'Discarded draft.'));
    expect(trash.status).toBe(1);
    expect(trash.stderr).toContain('hidden folder');
    expect(readFileSync(essay(), 'utf8')).toBe(before);
  });

  it('refuses to replace an essay imported from a note with another name', () => {
    writeFileSync(essay(), '---\n# imported from vault note "Working With Agents!.md"; edit it there and re-run scripts/import-essay.mjs\ntitle: "x"\n---\n');
    const run = importNote('A/Working with Agents.md');
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('already exists from vault note "Working With Agents!.md"');
  });

  it.each([
    ['a full vault path', '"Projects/Writing/Working with Agents.md"'],
    ['a name and path hash', '"Working with Agents.md" (path hash 0123456789ab)'],
  ])('recognises an essay that recorded %s as the same note, and rewrites the line to the name alone', (_, recorded) => {
    const old = `---\n# imported from vault note ${recorded}; edit it there and re-run scripts/import-essay.mjs\ntitle: "Old"\n---\nOld body.\n`;
    writeFileSync(essay(), old);
    const same = importNote('Elsewhere/Working with Agents.md');
    expect(same.status, same.stderr).toBe(0);
    expect(same.stdout).toContain('(updated)');
    expect(header()).toBe('# imported from vault note "Working with Agents.md"; edit it there and re-run scripts/import-essay.mjs');
  });
});
