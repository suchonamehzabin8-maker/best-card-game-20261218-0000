// Thorn & Tide — entry program (Node 22+, standard library only).
//
// The game itself is the static site in game/ (index.html + ES modules, fully offline).
// This program hands it in: it copies game/ and screenshots/ next to this file into the
// output directory (/output in the grader, or $MAKEFUN_OUTPUT_DIR locally) and writes
// dossier.json there with the vendored make.fun library, which summarises the entry for
// the judge. Caps mirror the scorer's: at most 4 screenshots of 256 KiB each, a bounded
// game/ tree, and a 160 KiB dossier text budget.
//
// Play locally:  node serve.ts   then open the printed URL.
// Dry-run here:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Thorn & Tide: game/, screenshots/ and dossier.json written to ${out}`);
} catch (err) {
  if (err instanceof DossierError) {
    // The dossier builder refuses entries the scorer would refuse (too many or too large
    // screenshots, an oversized game/ tree, a missing index.html, ...). Surface its reason
    // verbatim and fail, so a local dry-run catches the problem before submission.
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    console.error('Check screenshots/ (max 4 images, each at most 256 KiB, PNG or JPEG) and game/index.html.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}
