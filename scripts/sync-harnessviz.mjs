import path from 'node:path';
import { FILM } from '../src/data/harnessviz.ts';
import { syncFilm } from '../src/lib/harnessviz.ts';
import { pinnedCheckout } from './lib/pinned-checkout.mjs';

const root = path.resolve(import.meta.dirname, '..');
const publicDir = path.join(root, 'public', FILM.folder);

let checkout, label;
if (process.env.DAVISBUILDS_HARNESSVIZ) {
  checkout = path.resolve(root, process.env.DAVISBUILDS_HARNESSVIZ);
  label = 'fixtures';
} else {
  if (!/^[0-9a-f]{40}$/.test(FILM.sha)) throw new Error('harnessviz: the film needs a full 40-character commit SHA');
  checkout = pinnedCheckout({ label: 'harnessviz', repo: FILM.repo, sha: FILM.sha, dir: path.join(root, '.cache/harnessviz', FILM.sha), sparse: 'prototypes' });
  label = `${FILM.repo} @ ${FILM.sha.slice(0, 7)}`;
}

const { files, bytes } = syncFilm({ checkout, publicDir });
console.log(`harnessviz: the film, ${files.length} files (${Math.round(bytes / 1024)} KB) from ${label}`);
