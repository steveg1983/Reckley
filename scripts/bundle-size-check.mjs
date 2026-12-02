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
const MAX_CHUNK_GZIP_KB = Number(process.env.BUNDLE_MAX_CHUNK_GZIP_KB ?? 320);
const MAX_TOTAL_JS_GZIP_KB = Number(process.env.BUNDLE_MAX_TOTAL_JS_GZIP_KB ?? 1550);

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
