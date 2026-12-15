#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { convertNote, sourceOf } from '../src/lib/essay-import.ts';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: node scripts/import-essay.mjs "<vault note>.md" [--dry-run]');
  process.exit(2);
}

const abs = path.resolve(file);
const name = path.basename(abs);
let vault = path.dirname(abs);
while (!existsSync(path.join(vault, '.obsidian')) && path.dirname(vault) !== vault) vault = path.dirname(vault);
if (!existsSync(path.join(vault, '.obsidian'))) {
  console.error(`${file} isn't inside an Obsidian vault (no .obsidian folder above it)`);
  process.exit(1);
}
// WHY: The essay records only the note's file name, so that name must belong to
// exactly one live note, the one asked for. Hidden folders (.obsidian, .trash)
// hold no live notes and are never imported from.
const requested = path.relative(vault, abs).split(path.sep).join('/');
if (requested.split('/').some((part) => part.startsWith('.'))) {
  console.error(`${file} is in a hidden folder (such as the trash), which holds no live notes; import the note from its folder in the vault`);
  process.exit(1);
}
const namesakes = readdirSync(vault, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name === name)
  .map((f) => path.relative(vault, path.join(f.parentPath, f.name)).split(path.sep).join('/'))
  .filter((p) => !p.split('/').some((part) => part.startsWith('.')));
if (namesakes.length > 1) {
  console.error(`the vault has ${namesakes.length} notes named "${name}" (${namesakes.join(', ')}); rename all but one first`);
  process.exit(1);
}

let imported;
try {
  imported = await convertNote(readFileSync(file, 'utf8'), name);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const out = path.join('src/content/writing', `${imported.slug}.md`);
const before = existsSync(out) ? readFileSync(out, 'utf8') : null;
// WHY: Two note names can make the same slug ("A & B" and "A B"); never let one
// replace the other, or a file written by hand.
const owner = before === null ? null : sourceOf(before);
if (before !== null && owner?.note !== name) {
  console.error(`${out} already exists ${owner ? `from vault note "${owner.note}"` : 'and was not imported'}; rename this note or move that file first`);
  process.exit(1);
}
const state = before === null ? 'new' : before === imported.markdown ? 'unchanged' : 'updated';
if (dryRun) {
  process.stdout.write(imported.markdown);
  console.error(`\n(dry run) would write ${out} (${state})`);
} else {
  if (state !== 'unchanged') writeFileSync(out, imported.markdown);
  console.log(`${out} (${state}); the essay will be at /writing/${imported.slug}/`);
}
