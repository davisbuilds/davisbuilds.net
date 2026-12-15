#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { checkDocument, SCHEMA_VERSION, toHour, upgradeDocument } from '../../src/lib/telemetry-schema.ts';
import { checkAgainstPrevious } from '../../src/lib/telemetry-rules.ts';
import { sshVerb } from '../lib/release.mjs';
import { CANDIDATE, DECREASES, PUBLISHED } from './state.mjs';

const HOST = process.env.DAVISBUILDS_TELEMETRY_HOST ?? 'davisbuilds-telemetry';
const { values, positionals } = parseArgs({ allowPositionals: true, options: { previous: { type: 'string' }, 'restore-schema': { type: 'string' } } });
const file = positionals[0] ?? CANDIDATE;
const previousPath = values.previous ?? PUBLISHED;
const keptCopy = (schema) => path.join(path.dirname(previousPath), `published-v${schema}.json`);

const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const fail = (why, errors = []) => {
  console.error(`upload: ${why}`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
};

if (values['restore-schema'] !== undefined) restore(Number(values['restore-schema']));

const checked = checkDocument(read(file));
let errors = checked.ok ? [] : checked.errors;
const previousRaw = existsSync(previousPath) ? read(previousPath) : null;
let previous = null;
if (checked.ok && previousRaw) {
  const p = checkDocument(upgradeDocument(previousRaw));
  previous = p.ok ? p.value : null;
  errors = p.ok ? checkAgainstPrevious(checked.value, p.value) : p.errors.map((e) => `previous: ${e}`);
}
if (checked.ok) {
  const accepted = checked.value.sources.github.accepted_decrease;
  const carried = previous?.sources.github.accepted_decrease;
  const same = (a, b) => toHour(a.at) === toHour(b.at) && a.previous === b.previous;
  if (accepted && !(carried && same(accepted, carried)) && !journal().some((j) => same(j, accepted))) {
    errors.push(`sources.github.accepted_decrease: no reason kept for it in ${DECREASES}; accept a decrease with snapshot.mjs --accept-decrease, not from a --dry-run preview`);
  }
}
if (errors.length) fail(`${file} failed validation; nothing was uploaded:`, errors);

mkdirSync(path.dirname(previousPath), { recursive: true });
console.log(sshVerb(HOST, ['put'], readFileSync(file)));
// WHY: The last document of an older schema is what a site rolled back past a
// schema bump can read again, so it is kept for --restore-schema.
if (previousRaw && Number.isInteger(previousRaw.schema) && previousRaw.schema < SCHEMA_VERSION) {
  copyFileSync(previousPath, keptCopy(previousRaw.schema));
  console.log(`kept the schema ${previousRaw.schema} document as ${keptCopy(previousRaw.schema)} for --restore-schema ${previousRaw.schema}`);
}
copyFileSync(file, `${previousPath}.tmp`);
renameSync(`${previousPath}.tmp`, previousPath);
console.log(`uploaded ${file}; ${previousPath} is the new baseline`);

function journal() {
  if (!existsSync(DECREASES)) return [];
  return readFileSync(DECREASES, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

function restore(schema) {
  if (!Number.isInteger(schema) || schema < 1 || schema >= SCHEMA_VERSION) fail(`--restore-schema takes a schema older than the current schema ${SCHEMA_VERSION}`);
  const kept = keptCopy(schema);
  if (!existsSync(kept)) fail(`no schema ${schema} document kept at ${kept}; nothing was uploaded`);
  const doc = read(kept);
  if (doc.schema !== schema) fail(`${kept} is schema ${JSON.stringify(doc.schema)}, not ${schema}; nothing was uploaded`);
  const upgraded = checkDocument(upgradeDocument(doc));
  if (!upgraded.ok) fail(`${kept} failed validation; nothing was uploaded:`, upgraded.errors);
  const { accepted_decrease: _, ...github } = doc.sources.github;
  console.log(sshVerb(HOST, ['put'], `${JSON.stringify({ ...doc, sources: { ...doc.sources, github } }, null, 2)}\n`));
  console.log(`restored the schema ${schema} document for a site rolled back to its reader; ${previousPath} stays the baseline. Redeploy the current site before the next upload.`);
  process.exit(0);
}
