#!/usr/bin/env node

/**
 * THE DESKTOP RENDERER'S SIZE RATCHET.
 *
 *   npm run bundle:check:desktop     (build first: npm run desktop:ui)
 *
 * `scripts/bundle-size-check.mjs` does this for the web build. This is the same
 * instrument with the same shape — budgets as constants, a measured baseline
 * recorded beside them, an env override for experiments, non-zero exit when a
 * budget is passed — pointed at `apps/desktop/dist` and answering to different
 * numbers, for a different reason.
 *
 * ── WHY RAW BYTES ARE THE GATE HERE, AND GZIP IS NOT THE HEADLINE ───────────
 *
 * The web gate measures gzip because gzip is what a browser downloads: it is
 * the number a person waits for. NOTHING IS DOWNLOADED HERE. `tauri.conf.json`
 * names `apps/desktop/dist` as `frontendDist` and `tauri::generate_context!`
 * embeds those files into the binary at compile time, so the bytes this build
 * emits are bytes on the user's disk and bytes the WebView parses when the
 * window opens. Compression never enters it.
 *
 * So RAW is the number with a consequence and it is the one that fails a build.
 * Gzip is measured and budgeted anyway, two reasons: `apps/desktop/README.md`
 * has been quoting a gzip figure since slice 29 and a quoted number nobody runs
 * is a number that decays, and it is the only figure directly comparable with
 * the web bundle's — the two editions ship the same components eventually, and
 * the day that comparison matters it should not have to be re-derived.
 *
 * ── WHAT THIS IS ACTUALLY GUARDING AGAINST, AND WHAT IT HAS ALREADY SEEN ────
 *
 * One specific future event, and it happened one slice after this file was
 * written. Slice 30's note said:
 *
 * > The renderer is 259 KiB today because it mounts a chooser and a ledger
 * > screen. … When the app's screens are mounted in the window — the next
 * > programme of work — they arrive through that graph, and they arrive all at
 * > once.
 *
 * They did. The mount slice's second half took the renderer from 259.3 KiB to
 * **3,273.1 KiB raw** — 12.6x — in one commit, and every byte of it was
 * intended. That is exactly the event this file exists to make somebody look at
 * rather than discover, and looking at it is what produced the note below.
 *
 * `desktop:greps` catches the part of an arrival which is a broken promise (a
 * Supabase client, browser storage, Clerk). It cannot catch the part which is
 * merely enormous: a renderer that doubled in size while staying perfectly
 * cloud-free passes every other check in this repository.
 *
 * ── IT REFUSES RATHER THAN SKIPS ────────────────────────────────────────────
 *
 * No build, no answer, non-zero exit — the same ruling `desktop:greps` and the
 * local contract suite already carry (R-8). A size gate that passes because it
 * measured an empty directory is a gate that reports green on a failed build.
 *
 * ── THE BINARY IS RECORDED AND NEVER GATED ──────────────────────────────────
 *
 * The 16 MB figure in `apps/desktop/README.md` was measured by hand once. This
 * prints it when there is a binary to read, so it stops being a claim. It is
 * NOT a budget, and must not become one here, because its size is a function of
 * the toolchain, the platform and the profile: CI's Linux binary and a
 * developer's arm64 macOS binary are different artefacts and neither is the
 * other's regression. A binary budget belongs to a release job that builds one
 * target, not to a check that runs wherever it is run.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(REPO, 'apps', 'desktop', 'dist');
const BINARY = path.join(REPO, 'apps', 'desktop', 'src-tauri', 'target', 'release', 'reckley-desktop');

/**
 * BASELINE, re-measured 2026-08-12 at the mount slice's second half, on
 * `npm run desktop:ui`. 101 files; the ten that matter:
 *
 *   xlsx-*.js                     488.0 KiB raw   158.9 KiB gzip
 *   jspdf.es.min-*.js             377.0 KiB       123.1 KiB
 *   MountedLedger-*.js            306.3 KiB        90.9 KiB
 *   CategoricalChart-*.js         274.0 KiB        84.2 KiB   (recharts)
 *   index-*.js                    231.1 KiB        76.1 KiB   (React, the router, the entry)
 *   html2canvas.esm-*.js          196.7 KiB        46.1 KiB
 *   index.es-*.js                 154.9 KiB        51.5 KiB
 *   EditTransactionModal-*.js     120.3 KiB        33.5 KiB
 *   AccountTransactions-*.js       91.0 KiB        27.1 KiB
 *   Categories-*.js                89.1 KiB        27.9 KiB
 *   …and 91 more
 *   ──────────────────────────────────────────────
 *   total                       3,273.1 KiB     1,006.5 KiB
 *
 * THE PREVIOUS BASELINE WAS 259.3 KiB RAW / 86.7 KiB GZIP, and it was a window
 * that mounted a file chooser. This one is the application: 348 modules from the
 * entry, thirty-six routes, every page the web app serves except three that are
 * named and owed. The multiple is 12.6x and it is not a regression — there was
 * nothing here before.
 *
 * ── WHY THE NEW BUDGETS ARE WHERE THEY ARE ──────────────────────────────────
 *
 * ~10% above measured, which is the convention this file already had, and the
 * convention matters more than the number: it is tight enough that the NEXT
 * accidental arrival fails, which is the only job a ratchet has.
 *
 * ── WHAT SHOULD MAKE IT SMALLER, IN ORDER, AND WHY NOT IN THIS SLICE ────────
 *
 * The four biggest chunks are 1,335 KiB — 41% of the renderer — and not one of
 * them is this edition's own code:
 *
 *   xlsx + jspdf + html2canvas   1,062 KiB. Excel and PDF export. All three are
 *                                already lazy, all three are reachable from the
 *                                Export page, and `docs/bundle-optimization-plan
 *                                .md` has had them on the WEB app's list for
 *                                months. Whatever fixes them there fixes them
 *                                here, and doing it here first would be fixing
 *                                the smaller of two identical problems.
 *   recharts                     274 KiB, and the repo's own audit note says the
 *                                web build ships recharts AND chart.js. Picking
 *                                one is a design decision about every chart in
 *                                the product, not a desktop packaging chore.
 *
 * So: measured, recorded, budgeted, and pointed at the slice that should
 * actually do it. Lower these the day one of those lands. Raising them further
 * is allowed and is a decision that belongs in a commit message — not a number
 * quietly nudged until the build goes green.
 *
 * ── RAISED AT SLICE 31, AND WHAT FOR ────────────────────────────────────────
 *
 * 3273.1 → 3924.1 KiB raw, 1006.5 → 1211.2 KiB gzip. That is +651 KiB raw and
 * +205 KiB gzip, and it is THREE WHOLE ROUTES arriving rather than a module
 * turning up by accident — which is the distinction this ratchet exists to draw,
 * so the growth is named here rather than absorbed:
 *
 *   `investments`      the portfolio page and its charts, which the router
 *                      could not mount until holdings went through the seam.
 *   `enhanced-import`  the CSV wizard, and `xlsx` with it — a spreadsheet
 *                      writer this bundle already carried for the Export page,
 *                      now also read by the import side.
 *   `data`             settings ▸ Data, which is where the delete-everything
 *                      button and the restore dialog live.
 *
 * `src/desktop/routes.ts`'s `AWAITING_THE_MOUNT` is now EMPTY, so this is the
 * last increase of this shape there can be: every address the web app serves has
 * a desktop answer, and the next raise would have to be a page that did not
 * exist before.
 *
 * The four biggest chunks are STILL not this edition's own code and the
 * paragraph above still applies unchanged — xlsx, jspdf, html2canvas and
 * recharts are 1,335 KiB of the 3,924, and the slice that fixes them is the
 * web app's.
 *
 * ── RE-RECORDED AFTER THE DESIGN PASS AND THE FX FEATURE ────────────────────
 *
 * 3924.1 → 4070.0 KiB raw, 1211.2 → 1240.6 KiB gzip, measured on a pristine
 * checkout of a2eec741 (#254). +145.9 raw over two merges, and the whole step
 * decomposes with no unexplained remainder — each part was measured by the
 * change that made it, at the time it was made:
 *
 *   #253 (design batches 3–6)   ~125 KiB. The design pass's own components —
 *                               PeriodBar, NetWorthSummary, the skeleton/
 *                               filtered-empty patterns, the register's new
 *                               chrome, the de-carded gallery — plus the token
 *                               sheet's growth in the shared stylesheet.
 *   #254 (cross-currency FX)    ~20 KiB. The rate dialog, the fx arithmetic,
 *                               the cross-currency matchers and the provenance
 *                               line under converted totals.
 *
 * Neither is an accidental arrival; both wear the tokens and both passed the
 * cloud greps on the day. The baseline had simply fallen two merges behind the
 * renderer it describes, which turned the drift figure into a ~146 KiB head
 * start for whatever came next — the exact blindness this file exists to
 * prevent. Budgets unchanged: 4320/1335 now sit ~6–8% above measured, tighter
 * than the ~10% convention, which is the right side to err on.
 *
 * One correction to the standing analysis above: chart.js is GONE — the web
 * bundle work of 2026-08-12 confirmed recharts is the product's only charting
 * library, so "recharts AND chart.js" is history and the recharts 274 KiB is
 * no longer waiting on a consolidation decision, only on a lazy-loading one.
 *
 * ── LOWERED 2026-09-01: THE SPREADSHEET WRITER IS GONE ──────────────────────
 *
 * The first entry here that goes DOWN, and the paragraph above finally has an
 * answer: *"xlsx + jspdf + html2canvas … `docs/bundle-optimization-plan.md` has
 * had them on the WEB app's list for months. Whatever fixes them there fixes
 * them here."* Nothing fixed them there. What happened instead is that the
 * owner ruled the two editions need not offer the same formats —
 *
 *     "Lose excel is fine as long as they can keep csv."   (1 Sep 2026)
 *
 * — so the desktop edition offers CSV and PDF and no .xlsx, and
 * `@spreadsheet` (a build-time alias, `src/editions/spreadsheet.ts`) makes that
 * true of the BUNDLE rather than only of the buttons. A runtime `if` would have
 * removed the button and kept the library: Vite splits `await import('xlsx')`
 * into a chunk whatever surrounds it, and a chunk is not deferred here — it is
 * embedded in the binary by `generate_context!` and sits on the disk of somebody
 * who never presses the button.
 *
 *   measured, 4a95a763 + the eviction, `npm run desktop:ui`:
 *
 *     before   4289.1 KiB raw   1326.2 KiB gzip   (187 + 2 files)
 *     after    3790.5 KiB raw   1163.8 KiB gzip   (187 files)
 *     shed     −498.6 KiB raw   −162.4 KiB gzip   — 11.6% of the renderer
 *
 * Two chunks left: `xlsx-*.js` (488.0 KiB raw / 159.2 gzip, the largest in the
 * bundle by 124 KiB) and `ExcelExport-*.js`, the modal that was its only
 * dedicated caller. `jspdf` is now the largest chunk and it STAYS — PDF is a
 * format this edition keeps.
 *
 * ── AND WHY THE `before` FIGURE IS NOT THE BASELINE ABOVE ───────────────────
 *
 * Because the baseline had fallen behind again. 4070.0 → 4289.1 raw and 1240.6
 * → 1326.2 gzip is +219.1 / +85.6 of ordinary merged work since #254 — which had
 * quietly eaten seven eighths of the headroom, leaving the ratchet 30.9 KiB from
 * failing on whatever landed next. That is the exact blindness the re-record of
 * 2026-08-12 was written to prevent, happening again, which is worth saying out
 * loud: this file's baseline is only useful if it is re-measured on the day the
 * budgets move.
 *
 * ── WHY THE NEW BUDGETS ARE WHERE THEY ARE, AND THAT THEY ARE TIGHT ─────────
 *
 * 3830 / 1176: measured + 39.5 KiB raw (+1.04%) and + 12.2 KiB gzip (+1.05%),
 * which is the headroom that ACTUALLY existed the day before this change (30.9
 * KiB raw, 8.8 KiB gzip), preserved rather than the ~6–10% the paragraphs above
 * quote. The reason is the whole point of a ratchet: shedding 498.6 KiB and
 * leaving the budget at 4320 would have banked the win as 529 KiB of silent
 * permission for the next arrival, and a gate that has to be argued out of
 * permission it never granted is not a gate.
 *
 * The consequence is deliberate and should surprise nobody: the next intended
 * growth of any size FAILS THIS CHECK, and the person who intended it raises
 * these two numbers in the commit that causes it and says what for — exactly as
 * slice 31 did for three routes and as #253/#254 should have. That is the
 * difference between a ratchet and a number that drifts, and it is cheap: it
 * costs one line in a commit that was going to be written anyway.
 *
 * ── RE-RECORDED 2026-10-14: THE OUTLINED IDENTITY ────────────────────────────
 *
 * Two movements, measured separately by building main at ec8b63f on its own:
 *
 *     1 Sep baseline      3790.5 KiB raw   1163.8 KiB gzip
 *     main at ec8b63f     3806.6 KiB raw   1169.8 KiB gzip   +16.1 / +6.0
 *     + the identity      3814.4 KiB raw   1173.4 KiB gzip    +7.8 / +3.6
 *
 * The +16.1 arrived across the PRs since 1 September, every one inside the
 * budget, so none was asked to say what it was — the case this paragraph's
 * predecessor said a ratchet exists to prevent, recorded here so the next
 * reader does not have to rediscover it. The +7.8 is this commit's and is
 * intended: the Reckley lockup as outlined geometry (`design-system/
 * brandIdentity.ts`), drawn by the desktop's two entry screens and by every
 * PDF footer, which is the one place the mark can only exist as paths.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3854 / 1186
 * (+39.6 KiB raw, +1.04%; +12.6 KiB gzip, +1.07%).
 *
 * ── RE-RECORDED 2026-11-05: THE BUDGET CYCLE MODEL ──────────────────────────
 *
 * Three movements, each built on its own with `npm run desktop:ui` and read
 * with `--report`:
 *
 *     14 Oct baseline         3814.4 KiB raw   1173.4 KiB gzip
 *     main at bbae2f4d        3851.9 KiB raw   1185.9 KiB gzip   +37.5 / +12.5
 *     + the cycle model       3855.5 KiB raw   1187.1 KiB gzip    +3.6 /  +1.2
 *
 * The +37.5 arrived across the PRs between 14 Oct and 5 Nov, every one inside
 * the budget, so none was asked to say what it was — the second time this
 * paragraph's predecessor has had to record exactly that, and with 2.1 KiB of
 * raw headroom left it was the next arrival that would fail, whatever it was.
 * The +3.6 is this commit's and is intended: a budget is now an allowance for
 * a cycle anchored on its start (`utils/budgetPeriods`), and the Budget page
 * — which the desktop edition mounts — captions each card with the days it
 * covers, paces it, and totals per rhythm (`utils/budgetPace`).
 *
 * Budgets reset to the standing rule, ~1% above measured: 3894 / 1199
 * (+38.5 KiB raw, +1.00%; +11.9 KiB gzip, +1.00%).
 *
 * ── RE-RECORDED 2026-11-05, SAME DAY: "RUN THESE BUDGETS FROM" ──────────────
 *
 *     + the cycle model       3855.5 KiB raw   1187.1 KiB gzip
 *     + run-from and Starts   3861.3 KiB raw   1188.6 KiB gzip   +5.8 / +1.5
 *
 * Intended: the budget wizard's step 3 asks the day the budgets run from and
 * offers to move the ones it is not changing; the budget editor asks "Starts"
 * and previews the first period. Both are mounted by the desktop edition.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3900 / 1201
 * (+38.7 KiB raw, +1.00%; +12.4 KiB gzip, +1.04%).
 *
 * ── RE-RECORDED 2026-11-05, SAME DAY AGAIN: "MONTHS I CHOOSE" ───────────────
 *
 *     + run-from and Starts   3861.3 KiB raw   1188.6 KiB gzip
 *     + the custom window     3864.1 KiB raw   1189.3 KiB gzip   +2.8 / +0.7
 *
 * Intended: the budget wizard's "Measured over" gains a From and a To month
 * and the summariser learns to clamp a chosen range and state its figures at
 * a rate (`utils/categorySpendSummary`). The wizard is mounted by the desktop
 * edition. Third raise of the day, each the size of the thing it names.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3903 / 1202
 * (+38.9 KiB raw, +1.01%; +12.7 KiB gzip, +1.07%).
 *
 * ── RE-RECORDED 2026-11-05, A FOURTH TIME: "ENDS" AND "ONE-OFF" ─────────────
 *
 *     + the custom window     3864.1 KiB raw   1189.3 KiB gzip
 *     + Ends and One-off      3866.2 KiB raw   1189.8 KiB gzip   +2.1 / +0.5
 *
 * Intended: the budget editor gains "Ends" and the "One-off" period and reads
 * the two days back in a sentence; `utils/budgetPeriods` bounds every period
 * by the end date through one function; the Budget page captions a finished
 * budget and keeps it out of the live total. All desktop surfaces. Fourth
 * raise of the day, each the size of the thing it names.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3905 / 1202
 * (+38.8 KiB raw, +1.00%; +12.2 KiB gzip, +1.03% — the gzip budget holds).
 *
 * ── RE-RECORDED 2026-11-07: THE DASHBOARD'S "KEY BUDGETS" COG ──────────────
 *
 *     + Ends and One-off      3866.2 KiB raw   1189.8 KiB gzip
 *     + Key Budgets           3870.1 KiB raw   1190.2 KiB gzip   +3.9 / +0.4
 *
 * Intended: the Dashboard's budget card gains the cog the key accounts have —
 * a picker grouped by category group, select all / clear all, a filtered
 * empty state, the choice in a portable preference (owner, 7 Nov 2026). The
 * Dashboard is a desktop surface.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3909 / 1202
 * (+38.9 KiB raw, +1.01%; +11.8 KiB gzip, +0.99% — the gzip budget holds).
 *
 * ── RE-RECORDED 2026-11-07, AGAIN: "EVERY…" ─────────────────────────────────
 *
 *     + Key Budgets           3870.1 KiB raw   1190.2 KiB gzip
 *     + Every…                3872.6 KiB raw   1191.0 KiB gzip   +2.5 / +0.8
 *
 * Intended: the budget editor's period list gains "Every…" with a count and a
 * unit, the cycle model an interval of the user's own, the Budget page a
 * rhythm per interval (owner, 7 Nov 2026). All desktop surfaces.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3911 / 1203
 * (+38.4 KiB raw, +0.99%; +12.0 KiB gzip, +1.01%).
 *
 * ── RE-RECORDED 2026-11-07, A THIRD TIME: ROLLOVER MODES, AND A MOVE DOWN ──
 *
 *     + Every…                3872.6 KiB raw   1191.0 KiB gzip
 *     + Rollover modes        3858.9 KiB raw   1188.8 KiB gzip   −13.7 / −2.2
 *
 * Intended, and DOWN: the "Apply Rollover" screen — a fold on the Budget
 * page that applied a carry by hand, month by month, for monthly budgets
 * alone, with its settings and history in localStorage — is gone, and a
 * per-budget mode in the editor plus a derived carry in the one evaluation
 * weigh less than it did (owner, 7 Nov 2026). The budgets follow the
 * measurement down, as on 1 Sep: a win left as headroom is permission
 * nobody granted.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3898 / 1201
 * (+39.1 KiB raw, +1.01%; +12.2 KiB gzip, +1.03%).
 *
 * ── RE-RECORDED 2026-11-07, A FOURTH TIME: "PAST PERIODS" ──────────────────
 *
 *     + Rollover modes        3858.9 KiB raw   1188.8 KiB gzip
 *     + Past periods          3862.2 KiB raw   1189.0 KiB gzip   +3.3 / +0.2
 *
 * Intended: a fold on each budget card listing its completed cycles — what
 * each was allowed, spent, left, and handed on (owner, 7 Nov 2026). The
 * Budget page is a desktop surface.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3901 / 1201
 * (+38.8 KiB raw, +1.00%; +12.0 KiB gzip, +1.01% — the gzip budget holds).
 *
 * ── RE-RECORDED 2026-11-07, A FIFTH TIME: "PAID IN ONE GO" ─────────────────
 *
 *     + Past periods          3862.2 KiB raw   1189.0 KiB gzip
 *     + Paid in one go        3864.2 KiB raw   1190.2 KiB gzip   +2.0 / +1.2
 *
 * Intended: the editor's "Paid" select, the wizard's "paid once, in …" word
 * on a row, and the card's "not yet paid" / "paid" in place of a pace a lump
 * cannot have (owner, 7 Nov 2026). Desktop surfaces all.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3903 / 1202
 * (+38.8 KiB raw, +1.00%; +11.8 KiB gzip, +0.99%).
 *
 * ── RE-RECORDED 2026-11-07, A SIXTH TIME: WHERE A SURPLUS GOES ─────────────
 *
 *     + Paid in one go        3864.2 KiB raw   1190.2 KiB gzip
 *     + Where a surplus goes  3868.0 KiB raw   1191.2 KiB gzip   +3.8 / +1.0
 *
 * Intended: the editor's "Send what is left to" select, the card's two
 * lines naming where a surplus went and what arrived, the history fold's
 * "Sent on" and "Received" columns, and the one shared ledger in the
 * evaluation (owner, 7 Nov 2026). Desktop surfaces all.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3907 / 1203
 * (+39.0 KiB raw, +1.01%; +11.8 KiB gzip, +0.99%).
 *
 * ── RE-RECORDED 2026-11-07, A SEVENTH TIME: ONE FROM DATE AND ONE TO DATE ──
 *
 *     + Where a surplus goes  3868.0 KiB raw   1191.2 KiB gzip
 *     + One from, one to      3871.1 KiB raw   1191.9 KiB gzip   +3.1 / +0.7
 *
 * Intended: the wizard's "until" beside "Run these budgets from", the move
 * of every budget said rather than offered, the editor's sentence naming the
 * set's dates in place of two fields (owner, 7 Nov 2026 evening). Desktop
 * surfaces all.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3910 / 1204
 * (+38.9 KiB raw, +1.00%; +12.1 KiB gzip, +1.02%).
 *
 * ── RE-RECORDED 2026-11-09: THE IPHONE DUO'S BARS, AND A DRIFT CAUGHT SMALL ─
 *
 *     + One from, one to      3871.1 KiB raw   1191.9 KiB gzip
 *     main at 73153766        3872.0 KiB raw   1192.3 KiB gzip   +0.9 / +0.4
 *     + bars at lg, the pill  3872.0 KiB raw   1192.4 KiB gzip   +0.0 / +0.1
 *
 * The +0.9 is #628 and #629 (the signed-out Welcome paying the Duo's side
 * insets, the phone header in the desktop bar's navy): inside the budget, so
 * neither was asked to say what it was — the third such line in this file,
 * caught at under a kilobyte this time rather than 37.5. The +0.0 / +0.1 is
 * this commit's: the two bars swap at `lg` instead of `md`, the fold of the
 * desktop bar's labels to icons goes because no width that drew it remains,
 * and the bottom pill gains a cap and auto margins — what the pill gained,
 * the fold gave back (owner, 9 Nov 2026). Layout is every desktop surface.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3911 / 1204
 * (+39.0 KiB raw, +1.01%; +11.6 KiB gzip, +0.97% — the gzip budget holds).
 *
 * ── RE-RECORDED 2026-11-10: PENDING AT THE BANK ─────────────────────────────
 *
 *     + bars at lg, the pill  3872.0 KiB raw   1192.4 KiB gzip
 *     main at 96e60402        3872.3 KiB raw   1192.4 KiB gzip   +0.3 / +0.0
 *     + pending at the bank   3875.0 KiB raw   1194.1 KiB gzip   +2.7 / +1.7
 *
 * The +0.3 is #635, the phone card's description-first run — a shared
 * editor's prop, inside the budget and unrecorded until now. The +2.7 / +1.7
 * is this commit's and is intended: the list of what a bank has authorised
 * but not posted, drawn beneath the register and the reconcile list, and the
 * arithmetic that reads it (owner, 10 Nov 2026). Both pages are desktop
 * surfaces. A local file has no bank feed, so the list never draws there —
 * the bytes are the price of one source tree, and the hook answers from an
 * empty snapshot.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3914 / 1206
 * (+39.0 KiB raw, +1.01%; +11.9 KiB gzip, +1.00%).
 *
 * ── RE-RECORDED 2026-11-10, SAME DAY: THE PENDING LIST SAYS LESS ────────────
 *
 *     + pending at the bank   3875.0 KiB raw   1194.1 KiB gzip
 *     + the bank's two lines  3875.4 KiB raw   1194.0 KiB gzip   +0.4 / −0.1
 *
 * Intended: under the pending rows on the reconcile screen, the bank's
 * reported balance and where it lands once they post; the sentence that
 * claimed a share of the difference is gone, and so is the list's height cap
 * (owner, 10 Nov 2026). Budgets hold at 3914 / 1206 — measured + 38.6 KiB raw
 * (+1.00%) and + 12.0 KiB gzip (+1.01%), the standing rule already.
 *
 * ── RE-RECORDED 2026-11-10, SAME DAY: A CARD THIS EDITION DOES NOT DRAW ─────
 *
 *     + the bank's two lines  3875.4 KiB raw   1194.0 KiB gzip
 *     + the widgets' seam     3875.5 KiB raw   1193.8 KiB gzip   +0.1 / −0.2
 *
 * Intended, and nearly nothing: the home-screen widgets' Settings card is
 * the cloud edition's, and what reaches this renderer is the `@service`
 * member that draws nothing, its place on the shared App Settings page,
 * and two names in the inventory of preferences that travel. Recorded
 * rather than left to drift. Budgets hold at 3914 / 1206.
 *
 * ── RE-RECORDED 2026-11-11: A LONG BUDGET, READ BY ITS MONTHS ───────────────
 *
 *     + the widgets' seam     3875.5 KiB raw   1193.8 KiB gzip
 *     + the budget's months   3879.6 KiB raw   1195.4 KiB gzip   +4.1 / +1.6
 *
 * Intended: a yearly budget read "so far", by this month's share, or whole
 * (owner, 10 Nov 2026) — the months worked out once in the evaluation, the
 * three readings off it, the choice on the Dashboard's cog and the Budget
 * page, and the line that keeps the whole period on the card. Both pages
 * are desktop surfaces and the choice is the local edition's too.
 *
 * Budgets reset to the standing rule, ~1% above measured: 3919 / 1208
 * (+39.4 KiB raw, +1.02%; +12.6 KiB gzip, +1.05%).
 *
 * ── RE-RECORDED 2026-11-11, SAME DAY: THE ALERTS FOLLOW THE READING ─────────
 *
 *     + the budget's months   3879.6 KiB raw   1195.4 KiB gzip
 *     + alerts by the reading 3879.9 KiB raw   1195.8 KiB gzip   +0.3 / +0.4
 *
 * Intended: the Budget page's alerts, the notification rules and the
 * Spending Alerts panel measure a long budget as the person reads it
 * (owner, 11 Nov 2026). Budgets hold at 3919 / 1208.
 *
 * ── RE-RECORDED 2026-12-02: WHAT IS EXPECTED, AND THE FORECAST ─────────────
 *
 *     + alerts by the reading 3879.9 KiB raw   1195.8 KiB gzip
 *     + main to #698          3907.9 KiB raw   1203.5 KiB gzip   +28.0 / +7.7
 *     + the forecast slice    3931.1 KiB raw   1214.8 KiB gzip   +23.2 / +11.3
 *
 * The first step arrived UNRECORDED, the third time this file has had to say
 * so: the public demo, its holdings, What's new, feedback and its inbox, the
 * dev-server fix and the one duplicate rule (#691 to #698) each passed inside
 * the budget, so none was asked to say what it was, and between them they
 * left 11.1 KiB raw and 4.5 KiB gzip of headroom. Measured at c78eb75b.
 *
 * The second is intended (owner, 1 and 2 Dec 2026: "a prediction is never a
 * transaction"): what the confirmed recurring patterns say is coming, listed
 * faded under each register; the Forecast tab's dated balance line with the
 * warning line and the lowest point, replacing a placeholder; one calendar-
 * aware stepping rule for every "next expected"; regular income and regular
 * transfers detected and confirmable on Recurring Payments; the Calendar's
 * choice to show transfers in "Due next"; and one "about" figure, the median
 * of the last six, wherever a varying amount is shown. All of it is derived in
 * the renderer from the open ledger, so it is this edition's as much as the
 * cloud's.
 *
 * The owner ruled the raise on 2 Dec 2026. Budgets reset to the standing rule,
 * ~1% above measured: 3971 / 1227 (+39.9 KiB raw, +1.01%; +12.2 KiB gzip,
 * +1.00%).
 *
 * ── 2026-12-02: THE DAY'S OTHER CHANGE, RECORDED AS IT MEETS THIS ONE ──────
 *
 *     + the forecast slice    3931.1 KiB raw   1214.8 KiB gzip
 *     + no future dates       3938.7 KiB raw   1216.9 KiB gzip   +7.6 / +2.1
 *
 * "A transaction cannot be dated after today" (#699) merged the same morning:
 * the one rule and its sentences, the calendars' last selectable day, and the
 * importers' list of rows left out for a future date. It was measured where
 * the two branches met, so it is written down here and not left to be found
 * by the next person as drift. Budgets hold at 3971 / 1227, which the owner
 * ruled that morning with this change already approved for merge.
 *
 * ── 2026-12-02, LATER: THE MONEY IMPORT'S LIST AND THE REFUSAL'S SENTENCE ──
 *
 *     + no future dates       3938.7 KiB raw   1216.9 KiB gzip
 *     + Money's later rows    3941.0 KiB raw   1217.5 KiB gzip   +2.3 / +0.6
 *
 * Intended: the Microsoft Money migration leaves rows dated after today out
 * of its plan, whole, and lists them before and after the import; the history
 * import does the same for trades; and a date the database refuses is told in
 * the app's own sentence, in full, on the toast. The migration and its list
 * are reachable from a desktop window, so the bytes are this edition's too.
 * Measured after merging main (#700) into the branch, with the restore's
 * exemption (SQL only, no renderer bytes) in place. Budgets hold at 3971 /
 * 1227.
 *
 *     + keep the past side    3942.3 KiB raw   1217.7 KiB gzip   +1.3 / +0.2
 *
 * Intended, the same day (owner: "keep the past side"): the side of a Money
 * transfer whose date has come is imported, one-sided, while only its later
 * side is left out; the list says where each one's other half went and how it
 * is matched once the money has moved. Budgets hold at 3971 / 1227.
 *
 *     + expected by hand      3970.4 KiB raw   1227.8 KiB gzip   +28.1 / +10.1
 *
 * Intended, the same day (owner: "go", then "push 4" on the figures put to
 * him): one expected occurrence can be skipped, given another amount or put
 * back; a form given a date after today saves an expected item, with Repeats
 * and an end; the edit screen for such an item; and the reading and writing of
 * both through the ledger file. BUDGETS RAISED to 4010 / 1240, about 1 % above
 * measured as before (+39.6 KiB raw, +12.2 KiB gzip).
 *
 * ── RE-RECORDED 2026-12-03: LOANS, AND WHAT HAD DRIFTED IN ─────────────────
 *
 *     + loans                 4005.3 KiB raw   1238.3 KiB gzip   +34.9 / +10.5
 *
 * Two things in one figure, and they are not told apart to the kilobyte:
 * about 16 KiB raw had come in unrecorded with #703 to #707 (Enter it now, the
 * Dashboard's forecast warning, the demo's forecast, tags on the ticked rows),
 * the third such drift; the rest is intended, the loans change: how interest
 * is charged, car finance's three figures and what they come to, the payoff
 * note's second reading, the Forecast tab's line with estimated interest, the
 * same fields on the add-account form, and a new loan asking whether it is
 * owed or owing.
 *
 * BUDGETS RAISED to 4050 / 1255 on the owner's ruling of the same day ("Yes,
 * raise"), about 1 % above measured as before (+44.7 KiB raw, +16.7 KiB
 * gzip). The review screen's hint naming an entered row (#709, about +3 / +1)
 * is expected inside that.
 *
 *     + the review hint       4008.2 KiB raw   1239.1 KiB gzip   +2.9 / +0.8
 *
 * It was: #709 merged the same afternoon and the two were measured together
 * before either reached a release. Budgets unchanged.
 *
 *     + owed or owing, in     4009.6 KiB raw   1239.7 KiB gzip   +1.4 / +0.6
 *       Account Settings
 *
 * The add form's picker moved into a component of its own and Account
 * Settings draws it too, with the sentence that says what changing the answer
 * will do. Budgets unchanged.
 *
 *     - the old Documents     3947.9 KiB raw   1221.2 KiB gzip   -61.7 / -18.5
 *       page and its OCR
 *
 * A move DOWN (3 Dec 2026). Attachments moved to the cloud account's storage
 * (owner's rulings: pictures and PDFs, nothing read out of a file), so the
 * browser-only Documents page, its upload dialog, the document service and
 * the OCR service's code left this renderer, and `/documents` is owed here
 * until the edition keeps files beside the ledger file. The budgets followed
 * the measurement down, as on 1 Sep and 7 Nov: 3990 / 1235, about 1 % above
 * measured. Leaving 4050 / 1255 would have banked 62 KiB as silent permission.
 *
 *     + undo                  3963.4 KiB raw   1226.5 KiB gzip   +15.5 / +5.3
 *
 * Intended (4 Dec 2026): the Trash page, Past imports with its undo list, the
 * rule for what has changed since a row was imported, the port's six undo
 * verbs over the open file, and the browser store's own copy of the rules
 * (the demo's engine, which this renderer also carries). Inside the budgets
 * set the day before, which are unchanged.
 *
 *     + dividends, splits     3977.4 KiB raw   1230.2 KiB gzip   +14.0 / +3.7
 *
 * Intended (4 Dec 2026): the holding register's Dividend and Split forms, the
 * two new event kinds in the four folds, and the split's price correction.
 * This edition has no event lane yet, so it carries the forms without
 * offering them, as it already carries Buy more and Sell. Inside the same
 * budgets, with 12.6 KiB raw left.
 *
 *     + met by its amount     3979.6 KiB raw   1231.2 KiB gzip   +2.2 / +1.0
 *
 * Intended (4 Dec 2026): a regular payment's occurrence is met by a row at
 * exactly its figure whatever the words, as a hand-made item already was.
 * Inside the same budgets, with 10.4 KiB raw left.
 *
 *     + one payee, several    3981.8 KiB raw   1231.8 KiB gzip   +2.2 / +0.6
 *
 * Intended (4 Dec 2026): a payee taking several regular payments at once is
 * split into one pattern for each. Inside the same budgets, with 8.2 KiB raw
 * left.
 *
 *     - canvg, unused         3831.5 KiB raw   1182.9 KiB gzip   -150.3 / -48.9
 *     + unrecorded, 26-27 Dec 3844.2 KiB raw   1188.7 KiB gzip    +12.7 /  +5.8
 *     + trades, past prices   3845.6 KiB raw   1188.0 KiB gzip     +1.4 /  -0.7
 *     + unrecorded, to 29 Dec 3812.8 KiB raw   1184.4 KiB gzip    -32.8 /  -3.6
 *     + unused code removed   3809.9 KiB raw   1184.2 KiB gzip     -2.9 /  -0.2
 *     + "Add several"         3833.6 KiB raw   1192.9 KiB gzip    +23.7 /  +8.7
 *
 * A move DOWN (26 Dec 2026), the net of the month's investment work and of
 * taking out the SVG drawing library jsPDF loaded and nothing here calls. The
 * budgets followed on the owner's word: 3870 / 1195, about 1 % above measured.
 *
 *     + merge a whole group   3841.4 KiB raw   1196.4 KiB gzip     +7.8 /  +3.5
 *
 * Intended (30 Dec 2026): one category group merged into another. The gzip
 * budget was raised on the owner's word, 1195 to 1210; the raw one stands.
 *
 *     + budgets: currencies,
 *       and what warnings say 3847.2 KiB raw   1198.8 KiB gzip     +5.8 /  +2.4
 *
 * Intended (30 Dec 2026), with #761's small change in it: inside the same budgets.
 *
 *     + files and recurring
 *       payments by currency  3850.6 KiB raw   1200.2 KiB gzip     +3.4 /  +1.4
 *
 * Intended (30 Dec 2026): inside the same budgets.
 *
 *     - XML reader, unused    3790.9 KiB raw   1180.1 KiB gzip    -59.7 / -20.1
 *     + exchange rates        3805.3 KiB raw   1186.4 KiB gzip    +14.4 / +6.3
 *     + search, bell, add     3812.3 KiB raw   1187.7 KiB gzip     +7.0 / +1.3
 *
 * A move DOWN (30 Dec 2026), the net of lists that keep each currency and of
 * taking out what mdb-reader loaded to open password-protected Access
 * databases. The budgets followed on the owner's word: 3830 / 1192.
 *
 *     + attachments           3830.6 KiB raw   1195.8 KiB gzip    +18.3 /  +8.1
 *
 * Intended (31 Dec 2026): files kept in a folder beside the ledger. The figure
 * includes what the pull requests since the line above brought unrecorded.
 * Budgets raised on the owner's word: 3870 / 1208.
 *
 *     + cashflow report       3871.6 KiB raw   1210.0 KiB gzip    +41.0 / +14.2
 *
 * Intended (1 Jan 2027): about 17 / 6 of it is the Cashflow report, the rest
 * the phone and iPad work that came in unrecorded since the line above.
 * Budgets raised on the owner's word: 3890 / 1216.
 */
const BASELINE_TOTAL_RAW_KIB = 3871.6;
const BASELINE_TOTAL_GZIP_KIB = 1210.0;

// ~1% above measured — see "WHY THE NEW BUDGETS ARE WHERE THEY ARE" above. The
// convention this file inherited was ~10%; the eviction of 2026-09-01 spent that
// slack deliberately rather than banking it, so this is tight ON PURPOSE and
// intended growth is expected to raise it in the commit that causes it.
const MAX_TOTAL_RAW_KIB = Number(process.env.DESKTOP_MAX_TOTAL_RAW_KIB ?? 3890);
const MAX_TOTAL_GZIP_KIB = Number(process.env.DESKTOP_MAX_TOTAL_GZIP_KIB ?? 1216);

const isReport = process.argv.includes('--report');

const say = message => process.stdout.write(`${message}\n`);
const kib = bytes => `${(bytes / 1024).toFixed(1)} KiB`;

const filesUnder = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) filesUnder(full, out);
    else out.push(full);
  }
  return out;
};

if (!fs.existsSync(DIST)) {
  say('');
  say('desktop bundle size — REFUSED');
  say('');
  say(`  There is no build to measure: ${path.relative(REPO, DIST)} does not exist.`);
  say('  Run `npm run desktop:ui` first. This does not skip, because a size gate');
  say('  that passes when there is nothing to weigh reports green on a failed build.');
  say('');
  process.exit(1);
}

const assets = filesUnder(DIST)
  .map(file => {
    const bytes = fs.readFileSync(file);
    return {
      name: path.relative(DIST, file),
      raw: bytes.length,
      gzip: zlib.gzipSync(bytes, { level: 9 }).length
    };
  })
  .sort((a, b) => b.raw - a.raw);

if (assets.length === 0) {
  say('');
  say('desktop bundle size — REFUSED');
  say('');
  say(`  ${path.relative(REPO, DIST)} exists but is empty. The build did not emit anything.`);
  say('');
  process.exit(1);
}

const totalRaw = assets.reduce((sum, asset) => sum + asset.raw, 0);
const totalGzip = assets.reduce((sum, asset) => sum + asset.gzip, 0);
const largest = assets[0];

const drift = (measuredKib, baselineKib) => {
  const delta = measuredKib - baselineKib;
  if (Math.abs(delta) < 0.05) return 'on baseline';
  return `${delta > 0 ? '+' : ''}${delta.toFixed(1)} KiB vs baseline ${baselineKib} KiB`;
};

say('');
say('desktop renderer size — the bytes the binary embeds');
say('');
say(`  bundle            ${path.relative(REPO, DIST)}`);
say(`  files             ${assets.length}`);
say(`  largest           ${kib(largest.raw)} raw  ${largest.name}`);
say('');
say(`  total raw         ${kib(totalRaw).padStart(10)}   budget ${MAX_TOTAL_RAW_KIB} KiB   ${drift(totalRaw / 1024, BASELINE_TOTAL_RAW_KIB)}`);
say(`  total gzip        ${kib(totalGzip).padStart(10)}   budget ${MAX_TOTAL_GZIP_KIB} KiB   ${drift(totalGzip / 1024, BASELINE_TOTAL_GZIP_KIB)}`);

if (isReport) {
  say('');
  say('  per file (raw / gzip)');
  for (const asset of assets) {
    say(`    ${kib(asset.raw).padStart(10)}  ${kib(asset.gzip).padStart(10)}  ${asset.name}`);
  }
}

say('');
if (fs.existsSync(BINARY)) {
  const bytes = fs.statSync(BINARY).size;
  // MiB, to match the KiB above. The README's "16 MB" was the same bytes in
  // decimal units; both are printed so neither reading looks like a regression.
  say(
    `  binary            ${(bytes / 1024 / 1024).toFixed(1)} MiB ` +
      `(${(bytes / 1e6).toFixed(1)} MB)  ${path.relative(REPO, BINARY)}`
  );
  say('                    recorded, never gated — its size is a function of the');
  say('                    toolchain and the platform, so two machines disagree');
  say('                    without either of them having regressed.');
} else {
  say('  binary            not built here (npm run desktop:build) — nothing to record.');
  say('                    This is not a failure: the renderer is what this gate weighs.');
}

const failures = [];
if (totalRaw > MAX_TOTAL_RAW_KIB * 1024) {
  failures.push(
    `total raw ${kib(totalRaw)} exceeds budget ${MAX_TOTAL_RAW_KIB} KiB.\n` +
      '    Raw is the gate here because nothing is downloaded: these bytes are\n' +
      '    embedded in the binary and parsed when the window opens.'
  );
}
if (totalGzip > MAX_TOTAL_GZIP_KIB * 1024) {
  failures.push(`total gzip ${kib(totalGzip)} exceeds budget ${MAX_TOTAL_GZIP_KIB} KiB.`);
}

say('');
if (failures.length > 0) {
  say('FAIL  the desktop renderer grew past its ratchet');
  say('');
  for (const failure of failures) say(`  - ${failure}`);
  say('');
  say('  If a module arrived by accident, `npm run desktop:ui` names it: build with');
  say('  the renderer config and read what the 59-module graph turned into.');
  say('  If the growth is intended, raise the budget in this file deliberately and');
  say('  say why in the commit — that is the whole difference between a ratchet and');
  say('  a number that drifts.');
  say('');
  process.exit(1);
}
say('PASS  the desktop renderer is within its ratchet');
say('');
