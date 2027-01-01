#!/usr/bin/env node

/**
 * Bundle size gate.
 *
 * Measures the GZIPPED size of the built JS (the bytes a browser actually
 * downloads) and fails the build if the largest single chunk or the JS total
 * exceeds its budget. This is a RATCHET: the budgets are set just above today's
 * measured size so the gate prevents regression/growth (audit 2026-06-12 #14:
 * "nothing prevents growth") without breaking the current build. Lower the
 * budgets as the bundle-optimization work (BLOCKER #2) lands — never raise them
 * without a deliberate decision.
 *
 * Budgets can be overridden via env for experiments:
 *   BUNDLE_MAX_CHUNK_GZIP_KB, BUNDLE_MAX_TOTAL_JS_GZIP_KB
 *
 * Pass --report for a per-file breakdown. Exits non-zero when a budget is
 * exceeded (or when dist/ is missing in CI, where a build is expected).
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');
const assetsDir = path.join(distDir, 'assets');
const isReport = process.argv.includes('--report');

// Ratchet budgets (KB, gzipped). Headroom is intentionally small.
//
// The JS total was 1500 until 1 Dec 2026, when CI measured main at 1492.6 and
// the public demo added its sample ledger: one chunk of about 7 KB that only a
// visitor to /demo downloads, but which this total counts like any other. The
// owner raised the total to 1510 for it, in the change that caused it. The
// largest-chunk budget did not move.
//
// It became 1520 the same day, again on the owner's word: CI measured main at
// 1503.0 after the demo's holdings, and the What's new and Feedback pages add
// about 7 KB between them, in two chunks only their own visitors download.
//
// It became 1535 on 2 Dec 2026, on the owner's word: main measured 1515.3 at
// c78eb75b (the feedback inbox and the one duplicate rule), and the forecast
// slice adds about 9 KB: the Expected list under each register, the Forecast
// tab's balance line, regular income and transfers on Recurring Payments, and
// the Calendar's transfers choice. Most of it is in the register's and the
// Plan pages' own chunks. The largest-chunk budget did not move.
//
// It became 1550 the same day, on the owner's word ("push 4" on the figures
// put to him): the base measured 1530.6, and skipping or changing one expected
// occurrence, expected items made by hand and their storage add about 12 KB.
// The largest-chunk budget did not move.
//
// BOTH WERE RESET on 3 Dec 2026, on the owner's word, because every figure
// above was measured on a build that left the database client out. CI built
// with no VITE_SUPABASE_URL, so the Supabase client was dead code and the
// bundler dropped it: the same commit (186c48f7) read 282.5 KB largest chunk
// and 1,548.0 KB total in CI, and 326.3 / 1,592.0 as Vercel ships it. So the
// largest chunk had been over its 320 budget on the live site while this gate
// showed it 37 KB under. CI now builds with a placeholder address (see the
// "Run build:check" step) and reads 326.4 / 1,591.9, within 0.1 KB of live.
//
// Nothing grew: the reset is the old budgets plus the 44 KB that was never
// counted. The total is 1604 = 1560 + 44, the 1560 being the owner's raise of
// the same morning for the loan payoff estimate, bulk tags and the demo's
// forecast (about 3.4 KB between them). The largest chunk is 330, about 1 %
// above measured, which is the first time this budget has had a tight fit.
// Compare any figure in the history above with one below by adding 44.
//
// RAISED the same afternoon to 1620 on the owner's word ("Raise"): loans, the
// review screen's hint (#709) and owed or owing in Account Settings brought
// the total to 1,601.4 KB, under 3 KB from 1604, so the next feature of any
// size would not have fitted. 1620 is about 1 % above measured. The largest
// chunk (326.8 KB) did not move and its budget stays at 330.
//
// LOWERED to 1590 on the owner's word (26 Dec 2026): taking out the unused
// `canvg` brought the total from 1,621.0 to 1,569.4 KB, and it is 1,570.8 now.
// Leaving 1620 would have kept that saving as silent permission to grow. The
// largest chunk is 329.8 KB, so its budget stays at 330.
const MAX_CHUNK_GZIP_KB = Number(process.env.BUNDLE_MAX_CHUNK_GZIP_KB ?? 330);
//
// LOWERED to 1530 on the owner's word (1 Jan 2027): writing Excel files with
// the library's small build took the total from 1,588.4 to 1,511.4 KB.
const MAX_TOTAL_JS_GZIP_KB = Number(process.env.BUNDLE_MAX_TOTAL_JS_GZIP_KB ?? 1530);

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** Gzipped size of a JS asset: prefer the emitted .gz, else gzip in-process. */
function gzipSize(filePath) {
  const gzPath = `${filePath}.gz`;
  if (fs.existsSync(gzPath)) {
    return fs.statSync(gzPath).size;
  }
  return zlib.gzipSync(fs.readFileSync(filePath), { level: 9 }).length;
}

if (!fs.existsSync(assetsDir)) {
  console.error('✗ dist/assets not found. Run `npm run build` before the bundle check.');
  process.exit(1);
}

const jsFiles = fs.readdirSync(assetsDir)
  .filter((f) => f.endsWith('.js'))
  .map((f) => ({ name: f, gzip: gzipSize(path.join(assetsDir, f)) }))
  .sort((a, b) => b.gzip - a.gzip);

if (jsFiles.length === 0) {
  console.error('✗ No JS chunks found in dist/assets.');
  process.exit(1);
}

const totalJsGzip = jsFiles.reduce((sum, f) => sum + f.gzip, 0);
const largest = jsFiles[0];

console.log('\n📦 Bundle Size Gate (gzipped)\n');
console.log(`Largest chunk: ${formatKb(largest.gzip)}  (${largest.name})  — budget ${MAX_CHUNK_GZIP_KB} KB`);
console.log(`JS total:      ${formatKb(totalJsGzip)}  — budget ${MAX_TOTAL_JS_GZIP_KB} KB\n`);

if (isReport) {
  console.log('JS chunks (gzipped):');
  jsFiles.forEach((f) => console.log(`  ${formatKb(f.gzip).padStart(10)}  ${f.name}`));
  console.log('');
}

const failures = [];
if (largest.gzip > MAX_CHUNK_GZIP_KB * 1024) {
  failures.push(`Largest chunk ${formatKb(largest.gzip)} exceeds budget ${MAX_CHUNK_GZIP_KB} KB (${largest.name})`);
}
if (totalJsGzip > MAX_TOTAL_JS_GZIP_KB * 1024) {
  failures.push(`JS total ${formatKb(totalJsGzip)} exceeds budget ${MAX_TOTAL_JS_GZIP_KB} KB`);
}

if (failures.length > 0) {
  console.error('✗ Bundle budget exceeded:');
  for (const f of failures) console.error(`  - ${f}`);
  console.error('\nReduce bundle size or, if the growth is justified, raise the budget deliberately.');
  process.exit(1);
}

console.log('✓ Bundle within budget.');
process.exit(0);
