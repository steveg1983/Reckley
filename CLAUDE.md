# Engineering Bible – Reckley Web

**Owner**: Frontend/Platform (ChatGPT)  
**Branch**: `claude-lint-cleanup`  
**Updated**: 2026‑11‑02

---

## 1. Current State

| Check | Command | Status | Notes |
| --- | --- | --- | --- |
| Lint | `npm run lint` | ✅ | Zero warnings/errors |
| Strict types | `npm run typecheck:strict` | ✅ | TS 5.8 strict |
| Smoke tests | `npm run test:smoke` | ✅ | JSdom + Vitest |
| Realtime suite | `npm run test:realtime` | ✅ | Driven by `scripts/realtime-tests.json` |
| Coverage | `npm run test:coverage` | ✅ | Enforced floor ≥75 % statements / ≥80 % branches |
| Threshold | `node scripts/verify-coverage-threshold.mjs …` | ✅ | ≥75 % statements / ≥80 % branches (raised 2026-08-12 from 63/55; measured 77.13/82.48) |
| Supabase smoke | `npm run test:supabase-smoke` | ✅ | Logs saved to `logs/supabase-smoke/` |
| Build parity | `npm run build` | ✅ | Mirrors Vercel’s `vite build` via `scripts/build-web.mjs` |
| Desktop bundle | `npm run desktop:verify` | ✅ | Builds `src/desktop` → `apps/desktop/dist`, then PHASE3-PLAN §5’s two bundle greps **plus the one that is about weight rather than the cloud** (`xlsx`, 1 Sep 2026), then the size ratchet, then the mount run. REFUSES rather than skips when there is no build |
| Desktop size | `npm run bundle:check:desktop` | ✅ | 3,871.6 KiB raw / 1,210.0 KiB gz; budgets 3890 / 1216 KiB. **Raw** is the gate — nothing is downloaded, the bytes are embedded in the binary. Binary size recorded, never gated. Budgets sit ~1 % above measured, which is tight ON PURPOSE: the big move was DOWN (−498.6 KiB raw, the spreadsheet writer, owner's ruling 1 Sep 2026 — "lose excel is fine as long as they can keep csv"), and leaving 4320 would have banked the win as silent permission. The last six moves were UP (5–7 Nov): +3.6 KiB for the budget cycle model, re-recorded with the +37.5 KiB that had drifted in unrecorded since 14 Oct — the second such re-recording, and the drift had left 2 KiB of headroom — then +5.8 KiB for the wizard's "Run these budgets from" and the editor's "Starts", then +2.8 KiB for the wizard's "Months I choose" guide window, then +2.1 KiB for the editor's "Ends" and the One-off period, then +3.9 KiB (7 Nov) for the Dashboard's "Key Budgets" cog, then +2.5 KiB for the editor's "Every…" interval. Then one DOWN (7 Nov, −13.7 KiB): the "Apply Rollover" fold went, replaced by a per-budget mode and a derived carry, and the budgets followed the measurement down rather than banking it; then +3.3 KiB for the card's "Past periods" fold, then +2.0 KiB for "Paid in one go", then +3.8 KiB for where a surplus goes, then +3.1 KiB for one from date and one to date; then (9 Nov) +0.9 KiB that two iPhone Duo PRs brought unrecorded — caught under a kilobyte — and +0.0 raw / +0.1 gz for the bars swapping at lg and the capped pill, the fold's bytes paying for the pill's; then (10 Nov) +0.3 KiB unrecorded from the phone card's description-first run and +2.7 KiB for the pending-at-the-bank list under the register and the reconcile list. Then (11 Nov) +4.1 KiB for a long budget read by its months — so far, this month's share, or whole — and +0.3 KiB for the alerts measuring by the same reading. Then (2 Dec, the owner's ruling) a re-recording: +28.0 KiB raw / +7.7 gz that #691 to #698 had brought in unrecorded, and +23.2 / +11.3 for the forecast slice (the Expected list under each register, the Forecast tab's balance line, one date rule, regular income and transfers on Recurring Payments, the Calendar's transfers choice, one "about" figure), and +7.6 / +2.1 for "a transaction cannot be dated after today" (#699), recorded where the two met. Then +2.3 / +0.6 for the Microsoft Money import's list of rows left out for a later date, and the database refusal's sentence in full; then +1.3 / +0.2 for keeping the past side of a Money transfer. Then (the same day, the owner's ruling: budgets 3971 / 1227 raised to 4010 / 1240) +28.1 / +10.1 for one expected occurrence skipped or changed and expected items made by hand. Then (3 Dec, the owner's ruling: budgets raised to 4050 / 1255) +34.9 / +10.5, of which about 16 KiB raw had come in unrecorded with #703 to #707 and the rest is loans (how interest is charged, car finance's three figures, the Forecast tab's line with estimated interest, owed or owing on a new loan), then +2.9 / +0.8 for the review screen's hint naming an entered row (#709), then +1.4 / +0.6 for owed or owing in Account Settings, all inside the same budgets. Then one DOWN the same day (−61.7 / −18.5): the browser-only Documents page and its OCR left when attachments moved to the cloud account, and the budgets followed to 3990 / 1235. Then (4 Dec) +15.5 / +5.3 for undo (the Trash, Past imports and the rules behind them), then +14.0 / +3.7 for dividends and share splits (forms this edition carries and does not offer yet), then +2.2 / +1.0 for a regular payment met by its amount, then +2.2 / +0.6 for one payee split into its several regular payments, all inside those budgets. Then one DOWN (26 Dec, −150.3 / −48.9 net): the unused `canvg` went, and the budgets followed to 3870 / 1195 on the owner's word. Then (27 Dec) +12.7 / +5.8 that the pull requests after it had brought unrecorded, and +1.4 / −0.7 for the trades and past prices behind a holding, with "Add several" left out. Then (29 Dec) −32.8 / −3.6 that the pull requests after it had taken off unrecorded, −2.9 / −0.2 for unused code, and +23.7 / +8.7 for "Add several". Then (30 Dec, the owner's ruling: the gz budget raised to 1210) +7.8 / +3.5 for merging one category group into another, then +5.8 / +2.4 for budgets in other currencies and the period a warning is about, then +3.4 / +1.4 for files and recurring payments that keep each currency, inside those budgets. Then one DOWN the same day (−59.7 / −20.1 net): the unused XML reader went, and the budgets followed to 3830 / 1192 on the owner's word. Then +14.4 / +6.3 for exchange rates: the switch, and the ones entered by hand, then +7.0 / +1.3 for the search box, the bell and quick add, inside those budgets. Then (31 Dec, the owner's ruling: budgets raised to 3870 / 1208) +18.3 / +8.1 for attachments kept in a folder beside the ledger, with what had come in unrecorded since. Then (1 Jan 2027, the owner's ruling: budgets raised to 3890 / 1216) +41.0 / +14.2, about 17 / 6 of it the Cashflow report and the rest the phone and iPad work that had come in unrecorded. The next intended growth raises these two numbers in the commit that causes it; the header of `scripts/desktop-bundle-size.mjs` narrates every step. |
| Desktop shell | `npm run desktop:check` | ✅ | clippy `-D warnings` + the shell crate's own 39 tests (`apps/desktop/src-tauri`). Was 12; licensing brought 26 — the offline verifier, the clock's high-water mark, the read allowlist held to the crate's own enum by asking serde to recite it, and a real ledger proving that an expired window is refused a write BY NAME while a read and the export both still answer |
| Desktop build | `npm run desktop:build` | ✅ | `vite` → `apps/desktop/dist`, then `cargo build --release` → ~20 MB arm64 (was 16.1 MB; the 0.1.1 updater brings an HTTP/TLS stack with it). The renderer must be built first: `generate_context!` embeds it. Since 0.1.1 a release build also emits `Reckley.app.tar.gz` + `.sig` — what an INSTALLED copy downloads, which is not the installer |

### The local edition's lanes

Node **22+** (they open ledger files with `node:sqlite`), and a release bridge
binary: `cargo build --manifest-path crates/Cargo.toml --features cli --release`.
Every one of them refuses to run without what it needs rather than skipping.

| Check | Command | Status | Notes |
| --- | --- | --- | --- |
| Ledger core | `cargo test --manifest-path crates/Cargo.toml --all-features` | ✅ | 602 tests, 29 suites. The money lints (`unwrap_used`, `panic`, `float_arithmetic`, …) are `deny` in `Cargo.toml`; clippy is what enforces them |
| Contract | `npm run test:local-contract` | ✅ | 176 checks, 5 files — the real crate against real SQLite files through `DataPort` |
| Admission | `npm run test:local-admission` | ✅ | 117 specs: the shipping TypeScript against the Rust port of it |
| Constraint parity | `npm run test:local-sqlite` | ✅ | 74 specs, 16 declared divergences. **Needs `bash scripts/local-db/up.sh`** |
| Verb parity | `npm run test:local-verbs` | ✅ | 561 specs, 31 declared divergences, 26 single-engine. Same cluster |

**Where they run.** The desktop renderer trio, the Rust core suites, contract
and admission are on **every PR**. The two differential lanes and
`desktop:check`/`desktop:build` are **nightly** — the first pair needs a
PostgreSQL cluster with the migration history applied, the second needs
webkit2gtk and 262 CPU-seconds to link 454 crates. The split is by cost, never
by importance; `docs/edition-gating.md` argues it out, and
`src/desktop/__tests__/desktopIsGated.test.ts` fails if a step is dropped from
either workflow.

⚠️ **A type error in `src/desktop` fails none of the desktop commands.** Vite hands
TypeScript to esbuild, which strips types without reading them — measured,
`desktop:ui` exits 0 on a renderer that does not typecheck. Only
`typecheck:strict` catches it, through the root `tsconfig.json`'s reference to
`tsconfig.desktop.json`.

⚠️ **Vercel type-checks `api/` with `strict: false`, and only reports.** `@vercel/node` reads the
root `tsconfig.json`, which has no `compilerOptions`, so its `fixConfig()` forces NodeNext and
`strict: false`. Errors print red in the build log and the deploy goes ahead anyway, so code that
is sound under `typecheck:strict` can still be flagged there: #605 was `reduce` picking another
overload without `strictFunctionTypes`, red in every production build since 21 Oct. A red line in a
production build log is never "normal" — read it.

Latest Vercel preview: `wealthtracker-l514dsq11` (2025‑10‑29 21:33 UTC). Build chunk warnings (Plotly/XLSX) tracked in `docs/bundle-optimization-plan.md`.

---

## 2. Guardrails & Tooling

### Quality Gates
1. **Lint** → **Strict TS** → **Smoke** → **Realtime Suite** → **Coverage** → **Coverage Threshold** → **Bundle Check** → **Build** (see `.github/workflows/handoff-snapshot.yml`, job `quality-gates`).
   Two more jobs run beside it on every PR: **`desktop-renderer`** (build, cloud greps, size ratchet) and **`local-core`** (clippy, 600 Rust tests, contract, admission). The environment-heavy lanes are nightly in `.github/workflows/local-edition-nightly.yml`.
2. `scripts/realtime-tests.json` enumerates every deterministic/timer-heavy service test. `npm run test:realtime` calls `scripts/run-realtime-suite.mjs` so adding coverage is a manifest edit.
3. Coverage enforcement runs through `scripts/verify-coverage-threshold.mjs` (loads `coverage/coverage-final.json`, merges shards automatically).
4. ⚠️ **The web bundle check measures what Vercel ships only because CI builds with a placeholder database address** (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` on the "Run build:check" step). Without one the Supabase client is dead code and the bundler drops it: until 3 Dec 2026 the gate read 44 KB under the live site, and the largest chunk was over its budget unseen. Budgets since the reset: largest chunk 330 KB, JS total 1620 KB (gzipped; the total raised from 1604 the same afternoon on the owner's word, measured 1,601.4; LOWERED to 1590 on 26 Dec, measured 1,570.8, and to 1530 on 1 Jan 2027, measured 1,511.4). A local `npm run build` with `.env.local` reads the same as CI now; `scripts/bundle-size-check.mjs` has the history.

### Supabase
- `scripts/run-supabase-smoke.mjs` discovers `supabase` tests, loads `.env.test.local`, and writes timestamped logs to `logs/supabase-smoke/<ISO>_supabase-smoke.log` plus `latest.log`. Nightly GitHub workflow uploads the log artifact for auditing.
- Schema + migrations live under `supabase/`. Use `npm run db:migration:new`, `db:migrate`, `db:diff`, `db:lint`, `db:reset` with `SUPABASE_DB_URL`.
- CI secrets required: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`.
- ⚠️ **Never prefix a service-role key with `VITE_`.** Vite inlines every `VITE_*` var into the
  public browser bundle at build time; a `VITE_SUPABASE_SERVICE_ROLE_KEY` leaked the master key
  into `dist/` in June 2026. The server/CI name is `SUPABASE_SERVICE_ROLE_KEY` (no prefix) — that
  is the GitHub Actions secret and the only name `api/_lib/supabase.ts` accepts.

### Vercel environment
- ⚠️ **`ENCRYPTION_KEY` is never rotated by pasting a new value.** It is the single AES‑256‑GCM
  key the stored bank tokens are encrypted with (`api/_lib/encryption.ts`): no key id, no
  re‑encryption path. A new value leaves every stored token undecryptable and every bank needing
  reconnection — and a decrypt failure is itself a reauth fact, so the first sync after a wrong
  value marks each bank it touches. It has been a Secret (Production and Preview) since 2 Nov, same
  value; **the only readable copy is in the owner's password manager.** Vercel cannot make a
  Secret for Development, so it split off a readable Development copy of the production key;
  that copy was deleted.
- **Readable secrets are flagged "Needs Attention"**, Vercel's prompt since its April 2026 incident
  (readable variables were exposed; the owner received no notice). **All cleared, 29 Oct – 2 Nov:**
  - The eight leftovers of the old Supabase marketplace link (`POSTGRES_*` ×4,
    `SUPABASE_JWT_SECRET`, `SUPABASE_SECRET_KEY`, the two publishable‑key copies) were deleted — no
    code read them. Their values (the database password, the JWT secret) were **not** rotated.
  - `TWELVE_DATA_API_KEY`: same value, now a Secret. Twelve Data's dashboard has one key and no
    regenerate. Proven by its credit counter rising on a US quote — a price on screen proves
    nothing, because quotes and symbol search both fall back to Yahoo.
  - Pre‑production `CLERK_SECRET_KEY`: the value in Vercel was an old `sk_test_` key that Clerk's
    development instance no longer had, so it was already dead; replaced by a new development key,
    "Vercel preview". Production's key was never involved.
  - `TRUELAYER_CLIENT_SECRET`: a genuinely new secret, with no gap. TrueLayer holds up to six at
    once, so: add one, put it in Vercel, redeploy, prove it with a bank re‑consent (the code
    exchange uses the secret), then delete the old ones. Since #608 a wrong or missing secret is a
    reported failed sync, not every bank marked for re‑linking — before it, this rotation had to
    be timed against the :07 hourly sync.
  - `ENCRYPTION_KEY`: same value, Secret (above).
- **Public values stay Config.** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`,
  `BANKING_ALLOWED_ORIGINS` and `TRUELAYER_REDIRECT_URI` are in the bundle or on the wire anyway,
  and a Secret cannot be read back to check. `CLERK_AUTHORIZED_PARTIES` is a Secret, which is
  why a 28 Oct reading of it came back "EMPTY": a write‑only value reads blank.

### Editions
- Shared UI imports the data layer as **`@data`**, never by path. The specifier is what
  chooses the engine: `services/port/index.ts` (DataService) in the web build,
  `services/local/deviceDataPort.ts` (the open ledger file) in a desktop window.
  `eslint.config.js` enforces it; `docs/edition-gating.md` explains the whole mechanism.
- A desktop-reachable module may not import Supabase, Clerk, Sentry, Stripe, the banking
  service or the web's choosing line. Checked at three altitudes: lint, two import-graph
  walks, and the bundle greps.
- The renderer also has a **size** ratchet, because growth that is perfectly cloud-free
  passes all three of those. 3,871.6 KiB raw today, budget 3890 — about half a percent of headroom,
  because the big move was a deliberate 498.6 KiB DOWN and that slack was spent
  rather than banked, and a later move down (7 Nov, −13.7 KiB) followed the same
  rule, and so did the ones after it (3 Dec, −61.7 KiB, the old Documents page; 26 Dec, −150.3 KiB, unused `canvg`; 30 Dec, −59.7 KiB, an unused XML reader).
  Intended growth raises the budget in the commit that causes it (the last
  raise: the Cashflow report, owner's ruling of 1 Jan 2027).
- A seam may also be about **weight** rather than the cloud. `@spreadsheet` is the
  first: the desktop edition writes CSV and PDF and no .xlsx (owner, 1 Sep 2026), and
  the same import that decides what is BUILT decides what is DRAWN, so the button and
  the bundle cannot disagree.
- `src/desktop/routes.ts` must have an answer for every `path=` in `src/App.tsx`. Adding a
  route to the web router without one fails `desktopRouter.test.tsx`.

### Collaboration Rules
- Keep selectors stable for dashboard/import journeys; log multi-file UI refactors in the latest regression audit doc.
- No schema/service contract changes without Supabase smoke updates or feature flags.
- Husky + CI hooks may not be bypassed. If an emergency hotfix requires it, run the full gate locally immediately afterwards.

---

## 3. Focus Forward

| Area | Owner | Description |
| --- | --- | --- |
| **Mobile** | Frontend | The August 13th sweep fixed the status-bar overlap, the floating button's overlap, Settings, onboarding and the count colours — but the phone is where the last three days' bugs came from, and it is still the least-tested surface. Test there first. |
| **Supabase coverage** | BE + Platform | Continue monitoring nightly Supabase smoke logs; add RLS/import edge cases as regressions appear. |
| **PITR — ON since 13 Nov 2026** | Platform | Point‑in‑time recovery is **enabled** (owner, 2026‑11‑13), the day he decided to show the app to an accountant friend who may pass it to colleagues: the gate this row used to describe was "the day before the first external user's money goes in", and that day arrived. It had been off by decision since 2026‑10‑08 (enabled, costed at ~$100/mo for the 7‑day window, switched back off while the database held only the owner's, Danielle's and a test account's money). Daily backups (Pro, 7 days) remain beside it. Nothing in CI can check this; it is a setting in the Supabase dashboard (Add‑ons → Point in time recovery), seen ENABLED there on the day. **It should not be switched off again while anyone outside the household has money in the database.** |
| **Rename — phases 6 and 7** | Platform + owner | Phases 1–4 shipped (see below). **Phase 6 is the domain and identity move, in this order — each step is safe before the next and none is safe after it:** **(a) DONE 14 Oct** — `www.reckley.co.uk` serves the same deployment (GoDaddy A `@` → 216.150.1.1/216.150.16.1, CNAME `www` → Vercel's per‑project host; apex 308 → www; Let's Encrypt via Vercel), both CSPs admit `clerk.reckley.co.uk` beside the old Clerk host (`connectSrcCoversFetchOrigins.test.ts` holds both), `App.entitlements` claims both `www` hosts, and `capacitor.config.ts` `allowNavigation` lists the new host so installed builds survive cutover. **(b) DONE 14 Oct** — Vercel env, Production: `CLERK_AUTHORIZED_PARTIES` and `BANKING_ALLOWED_ORIGINS` each hold both `www` hosts, redeployed (a stale `AUTHORIZED_PARTIES` 401s every API route while Clerk shows green). `BANKING_ALLOWED_ORIGINS` did not exist in Production until that day — see the Stripe section. Measured: a CORS preflight from either host gets 200 and its own origin back, a foreign origin gets 403. **(c) DONE 26–28 Oct** — Clerk production domain → `reckley.co.uk` (five CNAMEs at GoDaddy, Clerk verified + SSL), Supabase trusts `clerk.reckley.co.uk` (it fetches the JWKS live, so the trust could only be added AFTER the DNS resolved — the other order fails), the new `pk_live` in Vercel Production, all three social providers accept the new callback (Google by the owner; Apple's Services ID and its relay‑mail source driven through the Apple Developer console on 28 Oct — no relay source had EVER been registered; **Microsoft REPLACED on 28 Oct**: the account that owned the original Entra registration could not be found, so a new app "Reckley" was registered under `contact@reckley.co.uk` (Microsoft 365 from GoDaddy), Web platform, client ID `0efea7d9-a6c4-4e21-b487-fe4d7c3c880a`, and proven by a sign‑up through it — **its client secret expires 27 Oct 2028**: before then, a new secret in Entra → Clerk → SSO connections → Microsoft, or Microsoft sign‑in stops), the Claude connector re‑consented on the new host (Clerk Logs show it; the OAuth‑applications list does not change for a CIMD client). **(d) Cutover DONE 28 Oct**, two days early because the phone forced it: the iOS shell still loaded the old host, Clerk's session cookie had moved to the new site, and WebKit drops a third‑party cookie — "Authenticating…" forever. `vercel.json` now 308s the old `www` host to the new one (exempting `/.well-known`, which Apple fetches without following redirects), `server.url` is the new host for the next build, and the old Clerk host is out of both CSPs. Build 5 carried `allowNavigation` for the new host, so the installed copy follows the redirect in‑app. **(e) Tidy‑up DONE 28–29 Oct**, each measured: `CLERK_AUTHORIZED_PARTIES` = `https://www.reckley.co.uk` (Production, redeployed; the bank list then loaded and synced through the API — the 28 Oct "EMPTY" reading was the write‑only Secret reading back blank; Vercel showed it last updated 14 Oct, the day (b) set both hosts); `BANKING_ALLOWED_ORIGINS` = the new host alone (preflight: reckley 200, the old host 403, a foreign origin 403); `TRUELAYER_REDIRECT_URI` = `https://www.reckley.co.uk/auth/callback` (all environments), with TrueLayer's Live console holding only that in place of `wealthtracker-web.vercel.app/auth/callback`, proven by a Revolut re‑consent landing back in the app; the old Clerk host out of all three provider consoles (Google answers `redirect_uri_mismatch` and Apple "Invalid web redirect url" for it, both still accept the new one); and the five old Clerk CNAMEs deleted from `wealthtrackerpro.co.uk`'s Vercel DNS on 29 Oct. **The move is now final — there is no revert path**, and nothing on the old domain points at Clerk. **Build 6 uploaded 29 Oct** (from `ad0e2d4`, released Xcode 27.1; the synced `capacitor.config.json` names the new host, and the signed app carries both `webcredentials` hosts), so the phone stops riding the redirect once it is installed from TestFlight; Apple's beta review approved it for Danielle's External Group the same day. Then **Stripe — a go‑live, not a rename; its sequence is its own section below**. **(f) Repo rename DONE 7 Nov**: `steveg1983/wealthtracker-pro` → `steveg1983/reckley` (GitHub stored the name as `Reckley`, and serves the lowercase path without a redirect — measured). The old address answers 301 to the new one and then GitHub's usual 302, so an installed 0.1.6 — which has the old address compiled in — still reaches `latest.json` (measured: 0.1.6's manifest arrives intact through the old address). Desktop 0.1.7 is the proof against the installed copy, and the first release to carry the new address, so from 0.1.7 nothing depends on the redirect. **Never create a repository named `wealthtracker-pro` again**: it would take the old address over and strand every installed copy older than 0.1.7. The only code that named the repo was the updater endpoint; the release workflow composes download URLs from `GITHUB_REPOSITORY`, so it followed on its own. **Phase 7 DONE 4 Nov**: storage generation 2 in `lib/storageMigration.ts` deletes the old `wealthtracker_*` copies — only behind a present copy under the new name, so a copy that never landed keeps its old key; a device that skipped generation 1 copies and deletes in one boot; a delete that fails withholds the watermark like a copy that fails. Never the legacy backup tags — files are not on our release schedule. The old-prefix literals that remain are the migration table itself and the storage adapter's two prefix predicates, which merely find nothing now. |

### The rename: phases 1–4 DONE (2026‑10‑09)

WealthTracker is **Reckley** everywhere a person can see it, and the storage
underneath moved first so the words could follow safely:

- **Phases 1–2 (#580).** Every brand‑carrying browser key moved to the neutral
  `ledger_*` prefix via `lib/storageMigration.ts` — copy‑not‑move, envelopes
  verbatim, awaited before first render — and the backup readers accept every
  tag ever written. (Phase 7, 4 Nov, deleted the old copies: see the table row.) `src/brand.ts` holds the prefix and the reasons it is not
  the brand. `money_management_*` (a wire format in the cloud preferences
  document and in backup files) and `wt_*` (the encryption key lives there)
  stay, on purpose.
- **Phase 3** collapsed to a day: three known users each opened the app once.
- **Phase 4** was one sweep over 144 files plus the backup writer
  (`reckley-backup-v2`). **What stays, by the owner's ruling that an identifier
  nobody sees is not worth its migration:** `com.wealthtracker.desktop` and
  `com.wealthtracker.mobile` (registered with the OS and TestFlight; the mobile
  one is permanent), the PWA manifest `id`, `WealthTrackerDB`, the legacy
  `wealthtracker_*` literals in the migration table, the `wealth-core` crate
  (descriptive, not brand), the owner's on‑disk paths
  (`~/Documents/WealthTracker-signing/`, `WealthTracker-Backups/`) and the
  `WEALTHTRACKER_*` env knobs. The host strings moved in phase 6 and the
  repo path in the updater endpoint on 7 Nov (6f). The sweep protected each of these
  by name; `git log -p` on the phase‑4 commit shows the exact regex.

### Identity: the mark is outlined and placed (2026‑10‑14)

Claude Design's handover (16 Sep, mark **2a**: a capital R in IBM Plex Sans 600
ruled off with a double underline) is built. **`node scripts/brand/build-identity.mjs`
is the only way any logo file changes** — it outlines the glyphs from the
committed font (`scripts/brand/`, OFL) and writes every SVG, PNG and ICO, the
iOS icon and splash (light and dark), the desktop master, the boot splash
inside `index.html`, and `design-system/brandIdentity.ts`. Then
`npm run tauri --prefix apps/desktop -- icon app-icon.png` for the desktop set.
`brandIdentity.test.ts` reruns it with `--check`, so a hand-edited asset fails CI.

- **In the app:** `<ReckleyLockup>` (one colour — `currentColor` — two rules,
  never under 96px, named "Reckley" as text for headings and tests). Top bar,
  mobile bar and menu, landing header: horizontal. Sign-in and the desktop's
  two entry screens: stacked. Every PDF page: horizontal, navy, footer left, as
  vector paths (`utils/pdfBrand.ts`) — no PDF reader has Plex.
- **Decided where the handover was silent, and recorded in the generator's
  header:** ink centred on x=24 (the text anchor put it at 25.26); the word set
  at the mark's own size on its baseline; gaps measured ink to ink with "mark
  height" = the 48 box; lockups cropped to ink + one rule stroke; tiles centre
  the ink; the .ico and favicon.svg snapped to whole pixels.
- **Two deliberate departures.** §5 drew the signed‑out landing header navy on
  white; the landing has been on a dark ground since August, so its lockup is
  light. And §5's "21px" mark in the header is read as the visible mark: at a
  21px *box* the lockup is 74px wide, under §4's own 96px minimum.
- **Not in the repo:** `Reckley Identity.dc.html`, the full spec the handover
  cites. If its lockup proportions differ from the decisions above, they are
  constants at the top of the generator — change, rerun, commit.
- **Reaches people only when shipped:** the iOS icon and splash need a new
  TestFlight build; the desktop icon needs a desktop release.

### The public demo (2026‑12‑01)

`/demo` opens the app with no sign-in, over the showcase ledger. Built in two
steps on one day (owner, 1 Dec): everything the browser's simple store can
hold, then holdings.

- **One generator, two writers.** `src/demo/showcaseLedger.ts` builds the ten
  years; `scripts/seedShowcaseUser.mts` writes them to the review account and
  `src/demo/showcaseSeed.ts` writes them for the browser, ending on the
  visitor's own day. The seeder's dry run prints a fingerprint of every row;
  it read `1762db22ffa7d71b` before the generator moved and after, and reads
  `9c3a7ff7739bf56a` since step 2, which moved the salary to the 1st (it was
  dated after the month's bills, and the current account read overdrawn in
  118 months of 124) and the seeder's `TODAY` to 1 Dec 2026. The fingerprint
  moves with `TODAY`; the review account matches it only once reseeded.
- **The demo's ledger lives in memory, never in the browser's stores.** In a
  demo session `services/storageAdapter` answers from a map
  (`utils/runtimeMode`, `usesMemoryLedger`). The reason is one harm:
  `autoSyncService` uploads whatever ledger it finds in that adapter into the
  first empty account that signs in on the browser. So a reload starts the
  demo again, and the banner says so.
- **So does its `localStorage`.** A dozen places write to `localStorage`
  directly (notifications, the activity log's balance per account) and know
  nothing of a demo; after five minutes the preview's browser held a sample
  household's budget warnings. `main.tsx`'s first import
  (`demo/installDemoBrowserStorage`) gives a demo page a `localStorage` in
  memory, with the visitor's cookie choice and theme carried in and nothing
  carried out. A browser that refuses the swap runs as before.
- **The demo is the signed-out app.** The seed runs only for a signed-out boot
  (`editions/cloud/session.ts`), `ProtectedRoute` loads a signed-in person
  their own page with `demo=true` taken off, and `autoSyncService` reads no
  local ledger in a demo. `testMode`, the end-to-end auth bypass, is still
  refused in production.
- ⚠️ **A page that began as a demo is one until it is unloaded**
  (`isDemoSession`). `?demo=true` begins a demo; it does not keep it going.
  It was read from the address on every call, and the first preview showed the
  cost: the phone's bottom bar links to `/accounts`, bare, and one tap ended
  the demo and put the visitor on the landing page. Dozens of links build
  their own address, so keeping the flag on all of them is a rule nothing can
  enforce. `DemoModeIndicator` puts the flag back on the address so a reload
  restarts the demo where the visitor was. Ask `isDemoMode()`, never the
  query string.
- ⚠️ **Enter and leave by a page load.** The ledger is seeded while the app
  boots, from the address it booted at. A router link into the demo arrives in
  an app that already booted empty. `pages/DemoEntry` and every "Try the demo"
  link are plain ones for that reason.
- **The preview found what the tests could not** (1 Dec): the first-run
  dialog opened over the full ledger (it was latched while the ledger was
  still loading; `pages/Dashboard` now waits), and the banner was painted
  over by the app bar's shoulder, which had hidden the plan-ended banner too
  since the day it shipped (`Layout`; the shoulder is the status-bar inset
  alone, and `chromeOffsets.test.ts` holds it there).
- **Holdings have an engine of their own in a demo.** The browser's store
  keeps no holdings (divergence B-12), so `demo/demoInvestments` holds the
  positions, trades and prices in memory, written to
  `services/api/investmentService`'s rules method for method, and
  `dataService`'s holdings branch answers from it in a demo session and
  nowhere else. A signed-out browser outside the demo is refused as before.
  The registers are at cost and the gain is in the holdings, as in the
  database. Live prices are not fetched: the sample's prices are made to
  agree with its ledger.
- ⚠️ **The demo is built on whatever day a visitor arrives**, so the generator
  must build on every day. It refused to on the first nine days of each
  quarter (a purchase dated next week), which would have opened the demo
  empty from 1 January 2027; such a purchase is now left out.
  `showcaseSeed.test.ts` builds those days.
- **What the browser cannot hold**, a visitor is told: bank feeds
  (`components/NeedsAnAccount`).

### What's new, and feedback (2026‑12‑01)

Two public pages (owner, 1 Dec), outside `Layout` like the Money page.

- **`/whats-new`** lists what changed, newest first, from
  `src/pages/whatsNewEntries.ts`. Its entries are held to the landing page's
  gate: literally true of what is shipped. No prices (the catalogue is the one
  place a price is written), nothing about the desktop edition, and the iPhone
  app is said to be in TestFlight wherever it is spoken of.
  `WhatsNew.test.tsx` holds those; the truth of the words is the writer's.
  **Add an entry in the change that ships the thing.**
- **`/feedback`** is one box, open to anybody, signed in or not. It posts to
  `api/feedback/submit.ts`, the one endpoint a stranger may write through:
  rate limited by address before the message is read, bounded in
  `api/_lib/feedback.ts` and again by the table's constraints, and storing no
  IP address. A sign-in is used when there is one and never required.
- **The table is `public.feedback`** (migration `20261201120000`), closed to
  every browser role: the site writes a message and can read none back. A
  message sent from an account is deleted with the account, which is what the
  privacy policy says.
- **The owner reads them in the app, at `/feedback-inbox`** (owner, the same
  evening: a desk on one Mac tells him nothing until he remembers to look).
  `api/feedback/inbox.ts` lists them and marks or deletes one, for the one
  account `FEEDBACK_OWNER_USER_ID` names: a `users.id`, set in Vercel, checked
  on the server against a verified session. ⚠️ **It fails closed.** Unset or
  not a UUID means nobody can read a message and no push is sent; the form
  still saves. Any other account gets 403, and the page says the address has
  nothing for it. Settings shows the owner a link with the count of new ones
  (`components/settings/FeedbackInboxLink`), and nothing to anybody else.
- **The app tells him too**, at the top of every screen, while a message is
  unopened (owner, once the first push had arrived: a notification can be
  missed). `components/NewFeedbackBanner` takes the plan-ended banner's strip
  when the plan has not ended, so there is still only ever one banner. Every
  signed-in account asks the server once per page load whether it is the
  owner (`hooks/useNewFeedbackCount`); one told no never asks again.
- **His phone is told** when a message is saved (`tellTheOwner` in
  `submit.ts`): "New feedback", and none of the message, because a stranger's
  words do not go on a lock screen. It is awaited and can never fail the
  message. It skips the cloud-mode and per-kind switches the other pushes
  obey: it is the owner's alert, not a ledger notification.
- **The feedback desk**: `npm run feedback:desk` (127.0.0.1:8379), the plans
  desk's sibling and now the spare. Reads the messages with the service-role
  key from `.env.local`, marks one read or done, deletes one. Every field of
  a message is a stranger's text and goes through `esc()` before it reaches
  the page. It needs no owner configured.
- **Both pages are hosted-service pages.** `CHROME_HAS_HOSTED_PAGES` (the
  `@chrome` seam) is what the help menu, the phone's menu and the Settings
  About card ask before linking to them; the desktop edition answers false
  and both routes are in `NEVER_ON_A_DESKTOP`.

### Plans are held to on the server (2026‑11‑30)

Two plans (owner, 29 Nov): Premium is the ledger, Pro adds bank feeds and the
Claude connection. Until 30 Nov only the pricing screen knew that.

- **One rule for "still carries its plan"**: `src/utils/subscriptionLive.ts`.
  **One reader of which plan**: `api/_lib/plan.ts` (`requirePro`, `holdsPro`).
  Pro is held three ways and the gate treats them alike: bought, complimentary
  (active, no Stripe subscription) and the thirty‑day sign‑up trial.
- **What is gated**: the six bank‑feed endpoints that speak to a bank
  (`create-link-token`, `exchange-token`, `discover-accounts`, `link-accounts`,
  `sync-accounts`, `sync-transactions`), the hourly cloud refresh (a connection
  whose owner lacks Pro is skipped, never disconnected), and both connector
  routes (`403 plan_required`). **Listing and disconnecting a bank stay open**:
  a person must always be able to see and remove a connection.
- **A plan that could not be checked is never "no plan."** The endpoints answer
  `503 plan_check_failed`, the cron skips the hour and records nothing against
  the bank, and the browser's `useHoldsPro()` answers `null`, which holds
  nothing back.
- **The plans desk**: `npm run plans:desk` (127.0.0.1:8378), the licence desk's
  twin. Gives complimentary Pro, sets a trial of N days, removes a plan it
  gave; refuses anything paid through Stripe. Its record is
  `~/Documents/WealthTracker-signing/plans-ledger.jsonl`, never the repo.
- **An account with no plan is read‑only** (owner, 30 Nov). The browser writes
  the ledger straight to the database, so the rule is there: a statement
  trigger, `refuse_write_without_plan`, on the fifteen ledger tables
  (`20261130120000`), asking `requesting_user_holds_plan()`, the database's
  copy of `subscriptionLive`. A trigger and not a restrictive policy, because
  a policy fails an UPDATE or DELETE silently (no rows, "success"); the trigger
  refuses all three aloud as `plan_required`. It stands aside for the service
  role, and for DELETE inside `wipe_user_financial_data` (erasing is not
  editing). Reading, preferences, layouts and notifications are untouched.
  `api/data/*` write with the service role, so they ask `requirePlan`. In the
  app, `PlanEndedBanner` takes the demo banner's strip. Proven by
  `scripts/local-db/plan-read-only.test.sql`, which runs as the `authenticated`
  role: as postgres it would pass with the trigger deleted.
- ⚠️ **The app's plan comes from `/api/subscriptions/status`, nowhere else.**
  `SubscriptionContext` used to read `subscriptions` from the browser by the
  `user_profiles` id, which is never the `users.id` plans are filed under. It
  found no plan for anybody, unnoticed, until #680 gated the bank screen on it
  and told every account bank feeds were not in its plan (#681). Before a
  screen is gated on any reading, prove that reading against real accounts.

### No transaction dated after today (2026‑12‑02)

The owner's ruling (1–2 Dec): "Nothing with a forward date can impact today's
real balance." A transaction records money that has moved.

- **The app's rule** is `src/utils/futureDate.ts` (#699): every form, the
  register's Quick Add and row editor, reconciliation adjustments, holdings,
  the three statement importers (a later row is left out and listed apart,
  never paired as a duplicate) and the connector. "Today" is the person's
  local day; the server reads Europe/London. A row already dated after today
  keeps its date through an edit of anything else.
- **The database's backstop** is `20261202120000_transactions_not_dated_after_today`:
  a row trigger refusing, by name (`date_after_today`), a date after
  `ledger_today() + 1`, on UPDATE only when the date moves. **One day of
  tolerance** because the browser's clock can run ahead of London (abroad,
  or a fast device at midnight) and the backstop must not overrule an honest
  "today"; the app stays strict. It stands aside for the service role (bank
  feed, statement-file imports, connector), as the plan guard does.
  `ledger_today()` has **no pin**: a setting a test could set, a signed-in
  session could set too. `scripts/local-db/future-date.test.sql` proves it as
  the `authenticated` role with dates relative to `ledger_today()`. The browser
  shows the field's sentence if it is reached (`handleSupabaseError`).
- ⚠️ **Two browser writers are held to it**: restore from a backup and the
  Microsoft Money import both write as the signed-in user. The Money import
  leaves every row dated after today out of its plan before writing (a split
  goes whole, and so does a trade with its cash leg; of a transfer only the
  later side goes, and the side that has happened is written as a transfer
  with no other side yet: owner, 2 Dec, "keep the past side"), recomputes each
  account's balance from what it writes, and lists them
  (`summary.leftOutAfterToday`, shown before and after); the history import
  leaves future trades out too. **A restore is let through** (owner, 2 Dec:
  "Let the restore through"): `restore_user_chunk` sets the transaction-local
  `reckley.restoring` and the trigger stands aside, as the plan guard does for
  `reckley.erasing`. No session can set it itself (PostgREST exposes `public`
  only; no public function sets a caller-named setting or runs caller SQL),
  but anyone signed in can post a `transactions` chunk to the restore RPC
  directly, into their own ledger: the header says how wide that door is. The
  migration's header has a read-only pre-flight count; run it first.
- **The owner applies the migration**: `npm run db:migrate` from the worktree
  (see `supabase/migrations/README.md`). The local core does not refuse; the
  parity lanes cannot see the guard (they run as superuser), so no divergence
  is declared.

### What is expected: the owner's say, and items made by hand (2026‑12‑02)

"A prediction is never a transaction." An expected item is in no balance,
cannot be ticked or reconciled, and never reaches `transactions`.

- **One selector**: `utils/expectedItems.selectExpectedItems` takes the
  confirmed patterns, the hand-made items and the says. The register's list,
  the Forecast tab (line and list), the Calendar's "Due next" and Recurring
  Payments' "next expected" all read it, so they cannot disagree.
- **The say** (`expected_item_says`): skip this one, change this one's amount
  (exact, never "about"), put back one dropped after a week unseen; each can be
  undone. Keyed by occurrence: a pattern's key WITHOUT its `accountId::` prefix
  (`pattern_subject`, the account in its own column so a restore remaps it),
  or a hand-made item's id, plus the date. ⚠️ **A say follows its occurrence**
  when the computed date moves (a late payment re-anchors the rhythm): nearest
  occurrence within half the rhythm, never over 7 days, one each way. A say
  that reaches nothing does nothing and is never pruned by a reader; it goes
  with its account or item. On a transfer, a say on one leg is a say on the
  other leg's nearest occurrence.
- **"The date decides"** (`utils/expectedDraft`): Quick Add and Add
  Transaction with a date after today say "This is after today, so it will be
  saved as expected, not as a transaction." and save an `expected_items` row,
  with Repeats (one stepping rule: `stepRecurringDate`; quarterly is three
  calendar months). Every other writer still refuses a future date, and so
  does editing a real transaction.
- **Meeting is derived, never stored**: a real row in the same account and
  direction, from 3 days before to 5 after, meets an occurrence at the penny,
  or by payee wording at any amount (said once, for a week: "came in at X,
  expected Y"). Nearer date first; one row, one occurrence. Unmet hand-made
  occurrences older than 31 days are not listed.
- ⚠️ **A regular payment is met by its amount too** (owner, 4 Dec 2026). A
  pattern's occurrence was seen only under a label the pattern had worn, so a
  row renamed by one space ("OPENAI" for "OPEN AI") left it listed as never
  having come. An occurrence the wording did not see is now met by a row of
  the same account, kind and direction at EXACTLY the pattern's figure, in the
  same 3-before to 5-after window. Never for a pattern whose amounts vary,
  never by another confirmed pattern's own payment, never by a row entered
  from an occurrence; one row, one occurrence, across patterns and hand-made
  items. The renamed row is still outside the pattern's run: the rhythm steps
  on from the last row under its own words.
- ⚠️ **One payee can be several regular payments** (owner, 4 Dec 2026: "it
  should show 3 lines"). A service taking three payments a month under one
  name was read as one muddle. `detectRecurring` now reads a payee by amount
  first: each figure with three or more payments on a weekly, monthly or
  annual rhythm is a stream, and when two or more RUN AT THE SAME TIME the
  payee is split into lanes, one pattern each. Streams that follow one another
  are a price change, never a split. A lane's key ends `::@` and its oldest
  figure; `amountKeys` lists the figures its rows have had, and
  `expectedItems.ownRowsOf` reads it so a sibling's payment never passes for
  this lane's. A later row relabelled by the bank joins its lane on the
  stitch's evidence (words contained, the figure to the penny, the category,
  the rhythm). **A verdict is still per payee**: confirming one lane confirms
  them all. A say stored before a payee was split names its old key and
  reaches nothing.
- **Three engines**: `20261202180000_expected_items` (RLS, composite account
  keys, the plan guard, the restore; the wipe needs no change, the accounts'
  cascade takes both), the browser store (table-shaped rows under
  `ledger_expected_items` / `ledger_expected_item_says`, cascades applied on
  read; the demo seeds three items in memory), and the local core
  (`verbs/expected_plans`, `schema.sql` version 5, the 4 → 5 upgrade adds the
  two tables). Backups carry both. Proof:
  `scripts/local-db/expected-items.test.sql`. **The owner applies the
  migration**: `npm run db:migrate` from the worktree.
- **The Dashboard's forecast warning** (2026‑12‑03, `utils/forecastWarning`):
  an open account with a warning line whose forecast, built exactly as the
  Forecast tab builds it (same selector, `forecastBalance`, 90 days, pending
  total), is past the line on a day from today to today + 30 gets one "Needs
  Your Attention" row naming the first day, linking `/forecast?tab=forecast&account=<id>`.
  ⚠️ **Boundary**: `isPastWarningLine`'s strict `<`, so ON the line is not past
  it; a crossing on today counts; an account whose real balance is already past
  the line keeps its low-balance row and gets no forecast row.
- **The phone is told too** (2026‑12‑03, `api/_lib/forecast-push.ts`, cron
  `/api/cron/forecast-warnings` hourly at :22, after the :07 bank refresh).
  The server runs `forecastWarningDay` itself, the SAME code, so it cannot
  name another day. It rides the "Low balances" switch (one line, one switch)
  and cloud mode; "today" is the person's day from their phone's zone. Once
  per prediction: `forecast_warning_marks` (`20261203120000`, service role
  only), cleared when the forecast no longer crosses, the account is past the
  line for real, or the warning goes off. A day, never an amount. A ledger
  that could not be read whole is never forecast. **The owner applies the
  migration**; until then the cron fails loudly (500, Sentry) and sends nothing.
- ⚠️ **The forecast's files run on the server now.** `forecastWarning`,
  `expectedItems`, `balanceForecast`, `recurringDetection`, `expectedRepeat`,
  `confirmedPatterns` and `services/expectedPlans/rows` are in the serverless
  import closure: `.js` on every relative import, and nothing that reaches
  the browser's services. That is why `dayOf` lives in `utils/dayKey`, the
  answer key in `utils/recurringAnswerKey`, and why the label order is HANDED
  IN (`compareLabels`, required) instead of imported from `localeFormat`.
  `serverlessImportClosure.test.ts` fails on a slip.

### Enter it now, and the row that remembers (2026‑12‑03)

An expected occurrence that has happened can be written as the real
transaction it is, and that row "remembers it and gets a wider match (a few
days), asking when in doubt, never silently" (owner, 2 Dec).

- **"Enter it now"** (`utils/expectedEntry`, in `ExpectedItemControls`'
  Options): only on an occurrence dated today or earlier (due, late, or
  dropped and put back), refused by `planEntry` whatever a screen asks, and
  never on a skipped one. One ordinary row through `addTransaction`, unticked,
  date defaulting to the occurrence's and movable to any day up to today
  (`utils/futureDate`), amount editable (a varying pattern starts at its
  "about" figure). An expected transfer is two ordinary rows and
  `linkTransferPair`, the Add Transaction form's two-sided route, chosen over
  the one-call counterpart RPC because both rows must remember; both or
  neither. A transfer between currencies asks for both figures (29 Dec 2026,
  below).
- **The memory is `transactions.origin`**: `typed` | `imported` | `fed` |
  `expected`, NULL = unknown, never backfilled or guessed; for `expected`, the
  hand-made item's id or the pattern's subject (exactly one) and the
  occurrence's date. Information, never money. **Only "Enter it now" writes
  it today**; the forms, importers and feed leave it NULL. The selector meets
  the remembered occurrence by that row whatever its date or amount (nearest
  within a say's reach, one each way, in the row's own account), so a changed
  date or amount still retires it; a repeating item keeps its later dates.
- **The wider match, for `expected` rows only.** Feed
  (`importedRowAdoption`, TypeScript only: the desktop has no feed): ±5 days
  instead of ±1 under the same mutually unique rule; one clear match is adopted
  as before (the entered row becomes the bank's row, category and notes kept,
  origin kept), anything else inserts as an ordinary row for review, and **the
  review surface names the entered row it may be** (owner, 3 Dec 2026,
  `utils/enteredRowHints`): on the To Review list the row editor's strip says
  "This may be the payment you entered on 8 November from an expected item."
  and opens it, never merging anything. Paired in memory (same account and
  direction, within `EXPECTED_ENTRY_ADOPTION_DAYS`, same pence or same payee
  wording), then held true by asking the port's `getBankFedTransactionIds`
  about those rows only: shown only where the review row has a bank id and the
  entered row has none. The bank id stays out of the boot columns; only the
  cloud answers (B-13), and a failed read shows nothing. Statement
  files (`statementDuplicates`, ported in `statement_duplicates.rs`): between
  the next-day and two-day passes, 2 to 5 days with no other reading is `close`,
  basis `expected-entry`, left out and listed "you entered this from an
  expected item"; two candidates either way, an ordinary row 2 or 3 days away, or
  the same words out by up to 99p is `possible`, basis `expected-doubt`, which
  the three importers start TICKED, so it imports unless left out.
- **Three engines**: `20261203090000_transaction_origin` (four nullable
  columns, two CHECKs, `create_transaction_atomic` copied from
  `20260808150000` plus the four; no row rewritten; the item id is a plain
  uuid with no foreign key because a restore sends transactions first, and the
  backup remaps it), the browser store (whole objects, so nothing to add but
  the backup's columns), and the local core (`schema.sql` version 6, the
  5 → 6 upgrade ADDs the four columns lifted from `schema.sql`; the write and
  boot projections carry them, the audit row does not). Proof:
  `scripts/local-db/transaction-origin.test.sql`. The boot's column ladder has
  a new top rung, so the app loads before the migration is applied; the feed
  asks again without `origin` on 42703. **The owner applies the migration**:
  `npm run db:migrate` from the worktree.
- ⚠️ An item deleted after a row was entered from it leaves the row's
  `origin_expected_item_id` naming nothing; a later restore reports it as one
  unresolved reference.

### Loans: an interest rate, and when it will be paid off (2026‑12‑03)

The owner's roadmap (1 Dec): "Loans: interest rate, payoff projection." Then
(3 Dec) two ways a lender charges interest, the same fields on the add-account
form, and the interest drawn on the Forecast tab.

- **Five columns on `accounts`, one migration** (`20261203150000`, all
  nullable, all information and never money: **nothing posts from them**, and
  no balance, budget or report reads them):
  `interest_rate` (numeric(7,4), a percentage a year, 0 to 100, **zero is a
  real rate**); `interest_method` (`'reducing'` = daily interest added as it
  goes, most mortgages and bank loans; `'added'` = the whole term's interest
  added at the start, most UK car finance; NULL = not said, and **a rate with
  no method is read as reducing**, so slice 1's data and the demo mortgage
  keep working); `loan_amount_borrowed` and `loan_monthly_payment`
  (numeric(20,2), > 0); `loan_term_months` (1 to 600). **The total to repay is
  derived, never stored.**
- **One form, two screens.** `components/LoanTermsFields` (drawn by Account
  Settings and by `AddAccountModal`) and `utils/loanTermsForm` (the reading):
  "How is interest charged?", then the rate for reducing or not said, or the
  three figures for added, where the person gives EITHER the number of
  payments OR the total to repay (`termFromTotal`: it must be a whole number of
  payments to within a penny of the last one, else said in words). Payments
  that come to less than was borrowed are refused in words. A field not on
  screen keeps what is stored.
- ⚠️ **Each of the five is sent only when it changed** (on a create, only when
  said: `accountMapping.loanTermColumns`): a database without the columns
  rejects the whole write when one is named. So the migration is needed to
  SAVE them, not to save or create an account.
- **The derivation** is `utils/fixedSumLoan` (Decimal): total = monthly x
  months; interest = total − borrowed (zero is 0% finance); flat rate =
  interest ÷ borrowed ÷ years; APR = (1 + i)^12 − 1, with i solved by halving
  an interval (deterministic). 50,000 / 1,000 / 60 is 4% flat, about 7.7% APR.
- **The payoff note** (`LoanPayoffNote` under the register; wording all in
  `utils/loanPayoffWords`): for reducing, `utils/loanPayoff`'s model, daily
  interest on what is owed added on each monthly anniversary of today, with
  **only money expected INTO the account** as a payment, read from the one
  selector (`utils/loanPayoffEstimate`). For added, no interest on top; if
  nothing is expected in but a monthly payment is stated, it estimates from
  that (a month from today, monthly) and says so; it shows the interest over
  the whole loan, the flat rate and the APR when all three figures are known,
  and one line that settling early usually costs less than the balance. It
  never names a settlement figure. Forty years ahead and no further. Every
  figure "about"; nothing stored.
- **The Forecast tab's second line** (`utils/forecastInterestLine`, drawn by
  `BalanceForecastPanel`): for reducing (or not said) with a rate above zero,
  the forecast's own day-end series with interest added on each monthly
  anniversary by **the same interest step** the note walks
  (`loanPayoff.createInterestClock`), so the two cannot disagree. Dotted,
  named "With estimated interest (about)", one caption. ⚠️ **`forecastBalance`
  and the main line are untouched**: the Dashboard warning and the push read
  the main line. The new module is not in the serverless closure, and
  `balanceForecast`, `forecastWarning` and `expectedItems` did not change.
- **Three engines**: the cloud columns; the browser store (whole objects, so
  only the backup's columns were added); the local core (`schema.sql`
  **version 7**, which never shipped, so all five joined it and its 6 → 7
  upgrade: `interest_rate_e4`, `interest_method`, `loan_amount_borrowed_minor`,
  `loan_monthly_payment_minor`, `loan_term_months`, each CHECK under the
  cloud's name). One declared divergence, from slice 1: Postgres rounds a
  fifth decimal place on a rate, the core refuses it. The terms add four
  matching verb specs and none.
- **Microsoft Money's own loan rate is NOT imported.** The importer reads
  `ACCT` (`at = 6` is a loan) and no loan table; nothing in the repo
  establishes which table and column hold a Money loan's rate, or its scale,
  and no fixture has one. Settling it needs the table and column list of a
  Money file with a loan (Microsoft's sample would do), names and shapes only.
- **A new loan asks which way round it is** (owner, 3 Dec: "I could set up a
  loan account that is me loaning money to someone else"). `utils/owedDirection`:
  on the add-account form a loan is "I owe it" or "I am owed it", a liability
  is owed by its name, and both take the amount WITHOUT a sign, the answer
  deciding it. Every other type keeps a signed field (a card can be in credit).
  Account Settings asks a LOAN the same (`components/OwedDirectionPicker`, one
  picker for both forms): the stored sign becomes the answer, so an untouched
  save writes back what was stored, and changing the answer says what it will
  do first (`owedFlipWords`: the balance moves by the two added together).
  ⚠️ A liability keeps its signed figure there: one stored the wrong way
  round would be flipped by saving a rename.
- The demo mortgage carries 3%, the rate its generator charges interest at.
  The demo has no car loan and was given nothing new.
- **The owner applies the migration**: `npm run db:migrate` from the worktree.

### Attachments, kept with the account (2026‑12‑03)

The owner's roadmap (1 Dec): "Attachments stored on the server." His rulings
(3 Dec): Supabase Storage; pictures and PDFs, 10 MB a file, 1 GB per account;
no OCR, types, tags or expiry dates ("remove it all"); both plans, and an
ended plan can still open, download and delete; the desktop edition later.

- **What was there before did not work.** Attach in the transaction editor
  chose a file and never saved it; the Documents page saved files into the
  browser's IndexedDB and used their ids as image addresses, so it could not
  show or download them. `DocumentManager`, `DocumentUpload`,
  `documentService`, `ocrService` and `tesseract.js` are gone.
- **The bytes are an object, the facts are a row.** Private bucket
  `attachments`, object `<users.id>/<attachments.id>`; `public.attachments`
  holds the transaction, name, type, size and `uploaded_at`
  (`20261203180000_attachments.sql`). A person is shown confirmed rows only.
- **An upload is three steps** (`services/attachments/attachmentStore`):
  insert the row unconfirmed, upload the object (storage admits it only for an
  unconfirmed row of the caller's own, while a plan is held), then
  `confirm_attachment`, which takes the size STORAGE recorded. A failure at
  step 2 or 3 deletes the row again.
- ⚠️ **A browser never deletes a file, and has no UPDATE grant.** It deletes
  the row; a trigger leaves the object's name in `attachment_removals`
  (service role only), however the row went (by hand, with its transaction,
  in the wipe, with the account), and `api/_lib/attachment-sweep` removes the
  object through the storage API: hourly at :37 (`api/cron/attachment-sweep`)
  and at once in `api/account/delete`. Deleting `storage.objects` rows by SQL
  would leave the bytes. The sweep also clears uploads unfinished for a day.
- **The allowance is in the database**: the insert trigger and the
  confirmation both refuse past 1 GB (`attachment_allowance_full`), and at
  most twenty uploads may be unfinished. The app's copy, for saying so first,
  is `services/attachments/attachmentRules`. Raising 1 GB is the owner's
  ruling, as a budget is.
- **The plan guard is on INSERT alone**, unlike the ledger tables: deleting a
  file is not editing the ledger.
- ⚠️ **A backup file holds no attachments, and "delete all my data" and a
  restore both erase them** (the files go with their transactions). The wipe
  dialog and the restore dialog say so before the word is typed.
- **Two `@service` members**, each its own chunk behind its own Suspense
  (outright they put 4 KB into the main chunk and broke its budget):
  `TransactionAttachments` (the editor's whole section, heading included) and
  `AttachmentsLibrary` (the `/documents` list, each file linking to its
  transaction). A chosen file is saved AT ONCE: neither Save nor Cancel on
  the editor decides whether it stays. The demo says it has no account to
  keep a file with.
- **The desktop edition keeps them in a folder** (31 Dec 2026, below).
- **Files the old page left in a browser** are listed on `/documents` while
  any remain (`components/attachments/BrowserHeldFiles`): download or remove.
  They belong to no transaction, so nothing moves them for anybody.
- **A PDF is shown in place by the browser's own viewer** (31 Dec 2026), which
  is why `frame-src` admits `blob:` in `vercel.json` and `security/csp.ts`.
- Proof: `scripts/local-db/attachments.test.sql`, as the `authenticated`
  role, against a stand-in for the storage schema that `up.sh` creates.
  ⚠️ **Unproven until the migration is applied and a file is attached on the
  live site**: that Supabase's storage API honours the two policies with the
  Clerk session token, as the tables do.
- **The owner applies the migration**: `npm run db:migrate` from the worktree.

### Attachments on the desktop, and four additions to both (2026‑12‑31)

- **The screens are one set and take a store** (`AttachmentStore`,
  `services/attachments/attachmentPlace`). `CloudAttachments` hands them the
  account's; `src/desktop/DeviceAttachments` a folder's. `CHROME_KEEPS_ATTACHMENTS`
  says which, for the dialogs that talk about backups.
- **`My money.db` keeps its files in `My money attachments`** beside it, one file
  per row of the ledger's `attachments` table (schema **version 11**), named by the
  row's id. The shell alone touches the folder (`src-tauri/src/attachments.rs`): the
  window sends bytes or an id, never a path. There is no command that records an
  attachment, because the shell has to write the file first.
- ⚠️ **A file is removed only when `attachment_removals` names it**, which a trigger
  does when its row goes, however it goes. Never tidy files the ledger does not
  know: that is what an older copy of a ledger looks like beside a newer folder.
- ⚠️ **Neither a backup nor a copy of the `.db` alone holds the files.** The folder
  has to be copied, moved or renamed with the ledger; Documents and Export say so,
  and a file that is not there says which folder it should be in.
- **Files chosen in an add form are attached after the save** (`hooks/useChosenFiles`),
  and `attachTo` never rejects: by then the money is in, and a form that reported a
  failure would be pressed again.
- **The paperclip** is `AttachmentMark`, from one list asked for once
  (`createAttachmentMarks`). A list that fails draws none and says nothing.
- **`utils/saveFile` is how a file is given to a person.** In the iPhone app it opens
  the share sheet, because a WebView has no downloads. Every export and backup goes
  through it since the same day (`src/test/filesAreSaved.test.ts`): in the app they had
  saved nothing and said they had. ⚠️ It answers false when the sheet was closed. Whatever
  unlocks once a backup is made must ask: the Microsoft Money import, which wipes first,
  opened on a file nobody had. The sheet needs a recent press, so after a long read it
  asks for another.
- ⚠️ **A banner's measured height includes the status bar**, so chrome under one takes the
  LARGER of the two (`TOP_CHROME_OFFSET`), never the sum.
- **A failed read is never also "No files attached"**, and the space used counts files
  whose transactions are in the Trash.

### Undo: the Trash, and a file import as one thing (2026‑12‑04)

The owner's roadmap (1 Dec): "Undo: trash for deleted transactions, undo an
import." His rulings (3 Dec): the Trash keeps things 30 days; undoing an
import is "show them, I choose"; new file imports only; all three editions
together.

- **The Trash is a table, not a flag.** A deleted row LEAVES `transactions`
  and is copied whole, with its splits, into `deleted_transactions`
  (`20261204090000_trash_and_import_runs.sql`). A "deleted" flag would have to
  be excluded by every sum in the app and the database; one that forgot would
  count money that is not there.
- **By hand, or for good.** `deleteTransaction(id)` is by hand and goes to the
  Trash. `{ forGood: true }` is ONLY for the app taking back a row it wrote a
  moment ago and could not finish (six sites: a transfer whose other side
  failed, an entered expected item). ⚠️ Nothing a person presses may pass it.
  The wipe, a deleted account and an erased login do not go to the Trash.
- **Putting one back is exact** (`restore_deleted_transaction`): the row under
  its own id with every column, its splits, the balance, the feed's tombstone
  lifted, attached files returned. A transfer is linked again ONLY when the
  other side is still there and unlinked, and that side gets back the transfer
  fields it had (the app re-files a side left alone, so they are kept in
  `counterpart_before`). ⚠️ **Both sides deleted**: the first delete unlinks
  the second, so the second entry finds the first by that entry and keeps
  `own_before`; the pair is whole once the second is back, in either order.
  Refused by name when the row has come in again (`restore_would_duplicate`).
- **Attached files wait with their transaction** (`attachments.trashed_transaction_id`),
  moved by two SECURITY DEFINER triggers that act only inside the delete and
  the restore, because a browser has no UPDATE on `attachments`. They still
  count toward the 1 GB. Emptied or expired, they cascade to the removal queue.
- **Thirty days**: `purge_expired_trash()`, called daily at 03:30 by
  `api/cron/trash` (then the storage sweep). The desktop and the browser store
  count them when the Trash is listed. Changing 30 is the owner's ruling;
  `TRASH_KEEPS_DAYS` in `types/undo.ts` is the app's copy.
- **An import is one entry**: `import_runs`, made FIRST, named on every row
  (`transactions.import_run_id`, via `importRunId` on `api/data/import-transactions`).
  Recording is bookkeeping: if it cannot be made the rows go in unlisted. The
  CSV wizard records one per account it fills. Not the feed, not a Money
  import (it wipes first: its way back is the backup), not older imports.
- **Undoing one** (`undo_import_run`, `pages/PastImports`): the chosen rows go
  to the Trash, marked with the import, in one transaction.
  `utils/importRunChanges` says what has changed since a row arrived, read
  against the ledger's own record of the write (the audit log's first create;
  the browser store keeps its own copy). ⚠️ Being marked reviewed is not a
  change; a row whose arrival cannot be read is never called untouched; a row
  the feed has adopted is always said and never ticked.
- ⚠️ **A backup carries each row's `import_run_id` but not `import_runs`**, so
  `restore_user_chunk` strips it (as it strips `connection_id`). Neither new
  table is in a backup, and the wipe takes both.
- **Three engines, one contract**: `DataPortUndo` (six verbs). Cloud:
  `services/undo/cloudUndoStore`. Browser store (the demo):
  `services/undo/browserUndoStore`, the same rules written out. Desktop core:
  `verbs/trash.rs`, `verbs/import_runs.rs`, schema **version 8**; the shell's
  `READ_VERBS` lists the three reads. Eleven undo rules in the shared contract
  suite run against the browser store and the real crate. Declared
  differences: attached files and the feed's tombstone exist only in the cloud.
- **The proof runner fails on a check that is false or NULL** (30 Dec 2026),
  not only on a file that stops early, for any column whose name ends the way
  `test.sh` lists (`_correct`, `_match` and so on). A check named otherwise is
  not judged. Ask with `IS NOT DISTINCT FROM` where a value may be NULL.
- Proof: `scripts/local-db/trash.test.sql` (71 checks, as the `authenticated`
  role). **The owner applies the migration**: `npm run db:migrate` from the
  worktree. It is safe before the code (the delete keeps its signature).

### Dividends and share splits (2026‑12‑04)

The owner's rulings (1 Dec): a dividend is cash or new shares, "choice
offered each time", "per-holding default remembered"; a reinvested dividend
is "a purchase from dividend, distinct from a purchase from cash" and "still
records income equal to the cost of the new shares, cash balance untouched";
share splits, as Money offers them.

- **A dividend is still a ledger row, never an event** (the 26 Aug ruling).
  Cash: one income row, `Dividend: SYM`, in the portfolio's nested cash (or
  the portfolio itself when it has none), filed under the tree's Dividends.
  New shares: one income row of the shares' cost, `Dividend reinvested: q SYM`,
  IN THE PORTFOLIO, beside a `reinvest` event. The ledger then carries the new
  shares at cost as it carries every buy, which is what the valuation assumes.
- **Two new event kinds**, `reinvest` and `split` (`investment_events`,
  migration `20261204150000`, one nullable column `split_from`). A split is
  `quantity` new units for every `split_from` held: two numbers and not a
  ratio, because 1 for 3 is not a decimal. It carries no price and no amount.
- ⚠️ **Every fold asks `addsUnits`, `removesUnits` and `splitFactor`**
  (`services/investments/events.ts`). FOUR folds read "a buy, else a sale"
  (`securityRegister`, `investmentValuation`, `refoldPosition`,
  `holdingsAsAt`); a new kind met by that sentence is folded as a sale. A
  fifth fold must ask the same three.
- **A split scales the last known price the other way**, inside the folds, so
  the position is worth on the day what it was the day before. The holding
  row's price SNAPSHOT is outside the folds: `shareSplit.priceAfterSplit`
  writes the scaled price on the split's day unless a later price exists, and
  deleting the split puts it back (`priceAfterSplitRemoved`).
- **A split is recorded in every portfolio that holds the security**, and the
  holding row follows by RE-FOLDING its events, never by multiplying what the
  row says: a split dated before some of the buys multiplies only the units
  held on its day. A portfolio that cannot fold it is left alone and named.
- ⚠️ **A holding with no events gets its first one before anything is added**
  (`ensureHistory` in `pages/Investments`). The folds take events over the
  holding row the moment one exists, so a lone later event would BECOME the
  position. Buy more and Sell had this fault; they ask it now too. Refused in
  words when the row has no purchase date.
- **The remembered choice is derived, not stored**: how this holding's most
  recent dividend row was taken (`services/investments/dividends`). Rows are
  found by the writer's exact words, as a trade's are; a reworded row is the
  person's and matches nothing.
- **The reinvest event is written BEFORE its income row**, unlike a buy: the
  row exists only because the shares do, so a refused event leaves nothing.
- **The app reads events before and after the migration**: the read asks for
  `split_from` and asks again without it on 42703.
- ⚠️ **A share priced abroad has two currencies** (owner, 26 Dec 2026,
  `services/investments/foreignTrade`). Events, the pool and the ledger are the
  ACCOUNT's money; the holding row's average cost and the price series are the
  SECURITY's own. Buy more, Sell and a dividend taken as shares ask for both
  totals, and what is stored is what was in the boxes; `investment_events.fx_rate` (migration
  `20261226120000`, the owner applies it) is the rate they come to, and
  deleting a trade needs it to put the average cost back. One buy with no rate
  is worked out from the pool; two are refused in words. A sale's gain is
  proceeds less the events' pooled cost, never the holding row's.
- **All three editions, the desktop since 27 Dec 2026** (below). Not the
  Microsoft Money import, which still reads no reinvestments or splits.
- **Tax taken off a dividend is split lines on its ONE row** (27 Dec 2026): the
  row is the money that arrived, so it matches the statement and moves or goes
  with its trade; the lines are the dividend before tax (Dividends) and the tax
  (the tree's own tax-withheld category, made once). "Dividends so far" is
  before tax. If the lines cannot be written the row is taken back.
- **Cash left over from new shares** is a second dividend income row where the
  cash landed, worded with the units it was left over from, so deleting that
  dividend finds it. It adds to the total and is not another payment.
- ⚠️ **A part share after a split is a SALE recorded after the split**, by
  `handleSell`. So same-day events are read in the order they were recorded
  (`created_at`), and every fold rounds a split's units to the eight places
  they are stored to (`unitsAfterSplit`): 1 for 3 of 99 is 33, not 32.999….
  A share priced abroad is told to use Sell, which asks for both currencies.
- Proof: `scripts/local-db/investment-events.test.sql` (20 checks, as the
  `authenticated` role). **The owner applies the migration**:
  `npm run db:migrate` from the worktree. It is safe before the code.

### A transfer with one side can be finished (2026‑12‑27)

- **Transfer Links has two lists.** `utils/oneSidedTransfers` finds rows already
  called transfers with no link; `components/OneSidedTransfers` links the match
  or adds the missing row. The sweep (`transferSweep`) never looks at a row
  already typed as a transfer or filed, so it cannot settle those: until 27 Dec
  the page counted them above the sweep's button.
- ⚠️ **Adding moves the other account's balance**, and an imported balance is
  usually right already, so both figures are said first, one transfer at a time.
  Nothing is added to a closed account; matches there are still linked.

### A backup carries trades and past prices (2026‑12‑27)

- **`investments` is only the holding row.** A backup left out
  `investment_events` and `investment_prices` until 27 Dec, so a restore put the
  holdings back with no history. They are the nineteenth and twentieth tables
  of the format. A new table is in a backup only when it is in
  `BACKUP_ENTITIES`; nothing fails when one is forgotten.
- **Migration `20261227120000`**: `restore_user_chunk` takes both, and the wipe
  deletes past prices, which belong to no account and used to survive "delete
  all my data". ⚠️ **Apply it BEFORE the code ships**: a restore from the new
  app stops part way without it. The owner applies it: `npm run db:migrate`.
- **The file's price wins** over one already held for that share and day: a
  login erased before the migration still has its old prices and counts as empty.
- **A signed-out browser keeps neither** and says so before a restore. The
  desktop edition keeps both (below).
- Proof: `scripts/local-db/backup-investment-history.test.sql`.

### The desktop keeps the trades behind a holding (2026‑12‑27)

- **`schema.sql` version 9**: `investment_events` and `investment_prices`, the
  cloud's rules under the cloud's names. A version-8 file gains both empty when
  it is next opened; its holdings are untouched, and `ensureHistory` writes a
  holding's first event when one is next needed.
- **The rules are `verbs/investment_history.rs`**, a port of
  `services/api/investmentService.ts` method for method, each one transaction.
  `apply_investment_prices` also files the day's price, and a buy's own price is
  kept at the create ("born priced"). Trades are audited; dated prices are not.
- ⚠️ **The app sends figures it worked out, to every place.** The core refuses a
  ninth, so `services/local/mappers/investmentHistory.ts` rounds first, half
  away from zero, as Postgres does.
- **"Add several" is in the desktop edition since 29 Dec 2026**, inside the same
  budgets (1,192.9 KiB gzipped against 1195). It has no share search or live
  price there: tickers, currencies and prices are typed (`canLookUpShares`), and
  a currency several lines are missing is asked for once, above them.
- A backup file moves both ways between the editions whole:
  `capabilities().cannotKeep` is empty on a desktop.

### Which holdings have a live price, and when it is old (2026‑12‑26)

- **`src/services/investments/livePrice.ts` answers both**, for the Portfolio
  tab and for the server. A symbol shaped like a ticker has a live price; a
  holding listed under a name (a structured product, a fund added by hand)
  does not. Nothing stored marks a hand-added holding, so the symbol's shape is
  the rule, and `api/_lib/quotes` reads the same pattern before it asks.
  `updateQuotes` never asks for the rest, and the row says "You set this price".
- **A live price over 7 days old is a warning**, above the table and on its row.
  A price the person sets is never called old, which on a desktop is every price.
- **The desktop edition has no live prices to ask for** (`CHROME_HAS_LIVE_PRICES`,
  27 Dec 2026): it draws no Update quotes and asks for nothing after a buy. A
  price there is set by hand. Nor has it the Watchlist, which is nothing but live
  prices, or the share search: its add form takes the ticker and name as typed
  (`PortfolioManager canLookUpShares`).
- ⚠️ `fetchQuote`'s error is a whole sentence naming its symbol: print it, never
  put "Couldn't fetch X" in front of it.
- **Both register tables share `components/registerTableLayout`**: six columns
  from `md`, two by two on a phone.

### Many holdings at once (2026‑12‑26)

"Add several" on the Portfolio tab: paste or choose a table, say which column
is which, check every line, save the ones that are ready.

- **`services/investments/bulkHoldings` reads and checks; `AddHoldingsModal`
  draws it; `Investments.saveHolding` writes**, one line at a time. It is the
  one-holding form's own writer, without its reload: the page reloads once at
  the end of a run.
- ⚠️ **`HoldingPartlySavedError` means the shares are IN.** Anything that fails
  after the holding is created throws it. Such a line leaves the list with a
  note, because offering it again would hold the shares twice. Any other error
  keeps the line, with its reason.
- **Nothing is guessed**: a name is never turned into a ticker, a line with no
  units is listed as left out, a date that cannot be read is asked for, and a
  statement price more than a quarter away from the live one is pointed out.
- Costs are the ACCOUNT's money. The published rate for the day it was bought
  is offered for a share priced abroad, and can be typed over.
- **The bell says nothing about the rows it writes** (`utils/quietActivity`):
  two notices a holding, to somebody watching the list that made them.
- **Its own chunk**, downloaded only by somebody who opens it.

### Small faults in adding and removing a holding (2026‑12‑26)

- **`useFxQuote` takes the day the money moved.** A past day gets that day's
  published rate; the rate box empties while there is none, so another day's
  rate is never left in it.
- **Adding units asks for their live price** (`priceNewUnits`): add a holding,
  Add several and Buy more. Never in the demo.
- **A deleted holding's redated rows are named, unticked** (`holdingRedatedRows`):
  worded exactly as its trades word theirs, on another day. A reworded row still
  matches nothing.
- **A read of trades keys on `useInvestmentValuationVersion`**, as "Securities
  traded" does, or it goes stale when a holding changes.

- **Every "add a holding" button is `openAddHoldingFor`**, and opens the form
  alone (`PortfolioManager formOnly`); the list unfolds only for "Show holdings".
- **`quietly(work)` (`utils/quietActivity`) wraps what a person has just pressed
  a button for** on the investments side, so the bell does not announce it back.
  Never round a feed or an import they are not watching.
- **`DatePicker` closes on a complete typed date**, and when focus moves to
  another field. A blur to nowhere keeps it open: that is Safari pressing a day.
- **`canvg` is aliased to a module that throws, in both Vite configs**
  (`src/lib/canvgNotBuilt`): jsPDF loaded it for SVG drawing nothing here does.
  Web JS total 1,621.0 to 1,569.4 KB; desktop 3,827.5 KiB raw / 1,181.8 gz. The
  budgets followed the same day, on the owner's word: 1590 KB, and 3870 / 1195.

### One price for a share, one total across currencies (2026‑12‑26)

- **Every account holding a share shows its latest price.** Each row still keeps
  its own snapshot; `toHoldings` (`services/investments/holding`), which every
  engine reads through, gives rows of the same symbol AND currency the newest
  dated one. Nothing is written back, so no price is lost.
- **`hooks/useRatesTo` is how a figure is added up across currencies**: today's
  rates, or a past day's own. ⚠️ A missing rate answers null and
  `sumInOneCurrency` names the currency, so there is no total, never a wrong
  one. (`convertMultipleCurrenciesWithProvenance` adds a missing currency in as it
  stands, and answers which, so its caller must say so.)
- The Portfolio tab and the Holdings report keep a line per currency and add one,
  marked ≈, in the reader's own. The report's Value sort uses the same rates.
- **A total gain is the sum of the rows' gains**, not value less cost: a holding
  with no price is in the cost and not the value, and read as a total loss.

### What a holding is called, and suggested totals (2026‑12‑26)

- **`services/investments/holdingLabel` is what a screen calls a holding**: a
  name typed by hand once, a fund by name with its code beneath, a share by its
  ticker. Prices, trades and ledger rows still match on `symbol`, which is not
  changed.
- **"Total paid" on the add form is read, never copied into state by an effect**
  (`totalPaidShown`): choosing the paying account last used to empty it.
- **Buy more and Sell suggest the account's total** for a share priced abroad, at
  the published rate for the trade's day. A suggestion, said to be one: the
  contract note's figure is typed over it, and `fx_rate` is still what the two
  totals come to.
- **The price of a trade that is the whole holding is not a revaluation.** Both
  registers fold it into the trade's line. ⚠️ With units already held it revalues
  those, so the line is drawn: hiding it would move the value unexplained.
- **The register's Description column has a floor of 180px**; dates and money never
  shrink, and Category, Tags and Notes give way. Headings are clipped to their
  column, so a resize cannot draw one over the next.

### An expected transfer between currencies (2026‑12‑29)

- **Each side has its own figure.** `counterpart_amount_minor` on `expected_items` is
  about what the OTHER account's side comes to; NULL means the same figure, which is every
  transfer inside one currency. The add forms ask for it in `CrossCurrencyTransferDialog`.
- **A changed date carries both sides** (`expected_item_says.counterpart_amount_minor`,
  hand-made items only). ⚠️ A pattern's two sides are two patterns: an AMOUNT said about one
  never reaches the other, a skip does. Until this day a figure in one currency was laid on both.
- ⚠️ **The stored other side is an estimate**, so a row within 5% of it meets it
  (`CONVERTED_TOLERANCE`), after every exact and worded match, and is said as "came in at X".
- "Enter it now" asks what moved on each side and writes the rate they come to on both rows.
- **Migration `20261229120000`**, the owner applies it: `npm run db:migrate`. It is safe
  before the code. After the code without it, only a transfer between currencies fails to save.
  Desktop: `schema.sql` version 10. Proof: `scripts/local-db/expected-items.test.sql`, (h).

### Merging a category group (2026‑12‑29)

- **`merge_category_group`** (migration `20261229180000`; the browser store's
  `services/categories/browserCategoryMerge`; `verbs/merge_category_group.rs`) joins one
  group to another from a PLAN naming every category inside it: joined to one in the
  other group, or moved across. All or nothing. `utils/categoryGroupMerge` lays the plan
  out, `MergeGroupModal` draws it, and same names are paired to start with.
- ⚠️ **A plan the ledger has moved past is refused** (`merge_plan_out_of_date`), a
  category added since included: nobody was asked about it.
- **Rows filed on the group ITSELF go to the other group itself.** Most real groups have some.
- ⚠️ **A new table that names a category must be added to `absorb_category`, to `absorb`
  in `merge_categories.rs` and to `browserCategoryMerge`.** Expected items and forecast
  figures were not, so until this day a merge blanked the first and deleted the second.
  Of two forecast figures, the category that stays keeps its own.
- **The owner applies the migration**: `npm run db:migrate`. It is safe before the code.
  Proof: `scripts/local-db/merge-category-group.test.sql`.

### The watchlist travels, .qfx opens, and "last time in March" (2026‑12‑27)

- **The watchlist is an account setting** (`watchlist.items.v1`, `hooks/useWatchlist`).
  ⚠️ `stock-watchlist` is the list a browser held before: it is ADDED to the
  account's, never replaced by it, and deleted only once `preferences.flush()`
  has answered that the save landed. Until the settings have been read
  (`preferences.hasLoaded()`), a change is written to the browser's copy.
- **A `.qfx` is OFX** (`utils/ofxFileName`), and may be one long line: an unclosed
  tag's value ends at the next tag, not only at the end of the line.
- **A bill paid in one go says when it was last paid** while it is unpaid
  (`EvaluatedBudget.lastPaidOn`). A refund is not a payment.

### Audit Logs reads the real record (2026‑12‑27)

- **`listLedgerHistory` on the port**, read only: `financial_audit_log` in the
  cloud (`services/history/cloudHistory`), the ledger file's own table on a
  desktop (`verbs/ledger_history.rs`). The page used to read a browser list that
  only the security settings wrote to; that list is gone from `securityService`.
- ⚠️ **It never says who.** `actor_clerk_id` is null for the bank feed and also
  for a deletion pressed by a person, because both go through the server.
- **The browser's store keeps no record** and answers `recorded: false`. A screen
  must not turn that into "nothing has changed".
- Pages are cut by (moment, id), or `seq` on a desktop: a bulk edit writes
  hundreds of entries at one moment. Nothing is dropped for being unreadable.
- Every difference is worded in `utils/ledgerHistoryWords`; a new field a person
  can see needs a line there, or its changes read as "a detail of its own".

### The overnight prices, and two smaller things (2026‑12‑29)

- **`api/cron/quotes` files each price in `investment_prices`**, as "Update quotes" does. It
  wrote only the holding row before, so a price nobody pressed for never reached the history.
- ⚠️ **Yahoo refuses, and asking again does not help.** On 30 Dec both later runs
  (`?missed=1`, 05:20 and 06:20, for what has no price from yesterday or since) were refused
  in full, and so was a home connection. Amsterdam, Toronto and London fund codes therefore go
  to Twelve Data, as US and London shares do. Copenhagen is not on its Grow plan.
- ⚠️ **Twelve Data labels a London fund as pence and quotes pounds.** `api/_lib/fundPrice` settles
  the unit from the last price held, and gives no price when that does not fit. A fund with no
  price held is left to Yahoo.
- It never replaces a price set by hand for that day, or puts an older one over a newer.
- **A custom report chart is by day until its period reaches a third month**
  (`reportPeriods.chartsByDay`), and draws the quiet days and months too.
- **A `?txn=` link clears the register's filters when they hide the row it names.**

### A press in Safari must not close what is being pressed (2026‑12‑29)

- **`utils/focusLeft` decides whether focus has moved on**, for every list and calendar
  that closes when it does. ⚠️ Safari gives a pressed button or tick box no focus: it goes
  to the dialog's panel or the page's main area (both `tabIndex={-1}`). Closing on that
  loses the click. From 26 to 29 Dec no day could be picked in a calendar with a mouse.
- No browser we automate shows it. A real `NSEvent` into a `WKWebView` does.
- **Find a category root by its level and type, never by `type-expense`**: only the
  signed-out app has that id, so the demo works and every real account is empty. The full
  add form listed no categories for that reason; it uses `CategorySelector` now.

### The app asks its own questions (2026‑12‑28)

- ⚠️ **Never `confirm`, `alert` or `prompt`.** The desktop shell's dialog plugin
  replaces `window.confirm` with one that answers with a promise, which is always
  true, and the window has no permission to draw it: in 0.1.9 and before,
  `if (confirm(...))` deleted a budget, category, tag, report, rule or template
  unasked. `prompt` did nothing there. Lint (`no-alert`) refuses all three.
- **`utils/askUser`**: `askToConfirm` is true only when the button that goes ahead
  is pressed; `tellUser` has one button. `AskUserHost`, in `Layout`, draws them. A
  test of a page that asks must render the host too.

### Budgets and other currencies, and what a warning is about (2026‑12‑30)

- **Spending in another currency counts, at its own day's rate**, on every surface that
  quotes a budget. With no rate it is left out and said to be; it is NEVER added in as it
  stands. The phone's alerts, the widget and the connector did exactly that until this day:
  a dollar was a pound. The browser's rule is `useFlowConvert`, the server's
  `api/_lib/flow-rates`, both reading `services/fx/referenceRates`.
- ⚠️ **Factors need closed accounts too**: `useLedgerFlowConvert`, never
  `useFlowConvert(useApp().accounts)`. The context holds open accounts and every
  account's transactions, so a closed dollar account's rows went in as pounds.
- **A server reader of budgets asks `budgetReadStart`** how far back to read. Reading only
  the running cycle made a budget that carries look unspent in every earlier one.
- **`budgetAlertView`** (`utils/budgetAlerts`, `hooks/useBudgetAlertView`) is what the
  warnings are about: this month, so far, or whole. Unset, they follow the Budget page.
  The bell, the panel at the foot of the page and the phone all read it, and every warning
  ends with its days ("this month", "so far this budget year").

### Files, recurring payments and the connector keep each currency (2026‑12‑30)

- **A row is printed in its own account's currency and a total is converted**, in every
  export, on Recurring Payments and in the connector's three spending answers. With no rate
  the figure is left out and named, or each currency has a total of its own.
- ⚠️ **An export asks `useHistoricalAccounts` for names, currencies and headers.** With open
  accounts alone a closed account's rows were "Unknown", and QIF and OFX dropped them.
- **`budgetsForPeriod`** (`services/reports`) sets a period's spending beside each budget's
  share of it, for the custom reports and the report builder. The spreadsheet's Budgets sheet
  is the Budget page's own evaluation. Both used to set a month beside a whole year's budget.
- The CSV files' new Currency column is LAST, so a sheet built on the old columns still works.

### The desktop's exchange rates are the person's to switch on (2026‑12‑30)

- **Off unless they say so**, in App Settings (`src/desktop/ExchangeRatesSettings`), after a
  pop-up that names the two services and what they are sent. The switch is a file in this
  Mac's settings, never the ledger. **The shell fetches (`rates.rs`), to addresses it holds**;
  the window's CSP still admits nothing outside. Never open it for this.
- **`services/fx/rateSource` is where every rate is asked for.** A browser fetches; the desktop's
  `main.tsx` installs the shell's. Nothing else may call either service.
- **Rates typed by hand** (`utils/enteredRates`) are in the ledger's settings, so a backup has
  them. Each is used from its day until the next, the first for the days before it too. With the
  switch on they fill in only a currency nobody publishes.
- ⚠️ **A total never adds a payment it has no rate for**, on the web either: `useTotalsConvert`
  gives it a factor of zero and `MixedCurrencyDisclosure` names the currency. Lists, budgets and
  whatever counts what it leaves out keep `useFlowConvert`, whose null means "no rate".
- To try the window, build it under another identifier with `licence-public-key.txt` set to its
  placeholder, then put the real file back and check `git status`. A window opened behind others
  is drawn blank.

### Every list keeps each currency, and closed accounts can be chosen (2026‑12‑30)

- **`hooks/useRowMoney` is how a list prints a payment**: `moneyOf(amount, accountId)`, closed
  accounts included. `useRowWorth` is what a TOTAL adds up; null means no rate, and the row is
  left out and counted (`leftOut`), never added as it stands.
- **The report account filters list closed accounts, in a band at the foot.** They were in "All
  accounts" and nowhere on the list, so unticking one open account dropped their history unsaid.
- **`fast-xml-parser` is aliased to `src/lib/xmlParserNotBuilt` in both Vite configs**: mdb-reader
  loads it only for password-protected Access databases. ⚠️ It throws when used, not when loaded.
  Web JS total 1,586.7 to 1,566.4 KB.

### A closed account is named wherever its payments are (2026‑12‑30)

- **`hooks/useClosedAccounts` is the one asker**, and `useHistoricalAccounts`, `useAccountNames` and
  `useAccountCurrencies` read through it. Everything drawn together shares one question; a later screen asks
  again, or an account closed in between would be missing.
- ⚠️ **`createCategoryLabeller` needs closed accounts too**, or a transfer to one reads "Transfer > Unknown".
  The register asks for them only when a row there needs one: an ordinary register costs no extra request.
- The row editor offers a closed row's own account beside the open ones, and no other closed account.
- **Closing an account keeps its transactions in memory.** They used to be dropped until the next load, so every
  report and budget lost them for that visit.
- The Calendar lists nothing as due in a closed account: no money can move in it.
- A category's search finds an amount as it is printed (`matchesFindText`). A file is named, and a new budget
  starts, by the person's own day (`todayIsoDay`), not London's winter one.

### The backup before a Microsoft Money import is a real one (2026‑12‑30)

- ⚠️ **It could not be restored.** It was the app's loaded state with no `format` on it, named
  `money-tracker-export-…json`; Restore refused it and every closed account was missing. It is
  `dataPort.collectBackup()` now, the same file as Export's, and the import stays shut until one is made.
  **Anything that offers a way back before a wipe must offer a file `validateBackupBundle` accepts.**
- The import leaves bank connections standing, so the next sync can make their accounts again beside
  the imported ones (`sync-accounts-core`). The dialog says so; disconnecting them is the person's choice.

### The desktop has the search box, the bell and quick add (2026‑12‑30)

- **`Layout` imports all three itself; they left the `@chrome` seam**, being the same in both
  editions. The desktop half drew nothing for them, from before the window mounted the state layer:
  the Search button did nothing, notices were filed unseen, and Alt+N opened nothing.
- **Subscription is not in its menus**: `CHROME_HAS_HOSTED_PAGES`, like the other hosted pages.
- **Search reads an amount as it is printed**, with pence and commas, and shows each payment in its
  own account's currency, closed accounts included. The register and the reconcile list ask
  `matchesFindText`, Find's own rule; a search of payments elsewhere must too.

### Words that fit a desktop window (2027‑01‑02)

- **`CHROME_LEDGER_IS_A_FILE` is what words about "where your data is" ask.** A window has no login and no browser: the
  restore dialog offered to "erase everything in this device", and meant this ledger.
- **A window shows no downloads.** `saveFiles` sends `FILES_SAVED_EVENT` and `desktop/FilesSavedNotice` says to look in
  Downloads. Any new way of saving a file goes through `saveFiles`, or it is silent there.
- A payment in the search box is its day, account, amount and category: 304 visits to one shop had read the same.
- "Failed login attempts" and "Last login" are gone from Security: nothing counted the first, and the second was the time of
  the last key press. Clerk does both properly.

### Spending reports in order (2027‑01‑02)

- **Spending by category is grouped by `groupCategoryOf`, the monthly report's rule** (`utils/spendingByGroup`), so a group has one
  figure on both. Nothing is dropped: a category refunds outweighed is listed below zero, and the rows come to the total.
- **`components/reports/ReportSort`** is how a report's table is put in order: pressable headings, and a list where they are
  hidden. The order is a view choice and follows the account.
- **In the transactions behind a figure, colour is which way the money went**, not which side of the report it is on. A credit
  among spending is green, says "(credit)" and has no brackets: brackets mean money out.
- ⚠️ **A name with no spaces cannot wrap, and widens its table**: one long category took the last digits of every amount off a
  phone. The cell that holds a report row's name takes `NAME_WRAPS` (`components/reports/narrowColumns`), and `BreakableName`
  lets a name break after a slash. Look at a report over a YEAR: a month had no long name in it, and passed.

### Long names, and the Portfolio tab on a phone (2027‑01‑02)

- **Every screen was measured with the demo's names joined into one word each.** Names now wrap on the Dashboard's account
  cards, in Find and in the window behind every figure; a chart's axis shortens them (`utils/chartAxisName`).
- **The Portfolio tab had its price, value and gain off the edge of every phone**, whatever the names. Two columns there, the
  rest in `NarrowLine`.
- ⚠️ **A page fades in, so a measurement that skips what is invisible skips the whole page** and passes. Count what was
  measured, and plant a fault to see it caught.

### Another ledger, and no sample data (2027‑01‑02)

- **`desktop/SwitchLedger` closes the open file and goes back to the chooser**, from the ledger's own screen and from Settings
  (`LedgerFilePanel`, the device's own member of `@service`). ⚠️ It reloads the window, always: `@data` is bound to one file when
  the app loads, so swapping files under a mounted page would write one ledger's rows into another.
- ⚠️ **A store that `startsEmpty` is given nothing from the window.** A new ledger used to take the last one's settings: its tags,
  typed exchange rates, watchlist and muted budgets.
- **"Load Test Data" is gone** (owner): it put sample accounts into a real ledger, and the demo does that job.

### Shortcuts on a Mac, and the first day of a window (2026‑12‑30)

- ⚠️ **A shortcut with Alt asks `shortcutKey(event)`, never `event.key`.** Option changes what a Mac key
  types, so none of them had ever worked there. In a text box only a key that typed the letter counts:
  Option+N there is an ñ.
- **"Rolling 12 months" and an account page's presets start at the beginning of their first day.** They
  started at this time of day and lost that day's rows. Lists compare days (`ledgerDayOf`), not moments.

### A day is the same day everywhere (2026‑12‑30)

- **A ledger day is held where `ledgerDate` (`utils/dayKey`) holds it**: UTC midnight from London
  eastwards, UTC midday west of it. West of the UK, UTC midnight is the evening before, so 1 March was
  shown, and counted, as 28 February. Nothing moved for anybody in the UK.
- ⚠️ **Never `new Date(day)` on a bare YYYY-MM-DD.** A picked day is `ledgerDate(day)`, a stored value that
  may be a day or a moment is `dateFrom(value)`, and a row's date in any shape is `asLedgerDate(value)`.
- `utils/ledgerDaysAnywhere.test.ts` holds it in eleven zones. A test that builds a row with
  `new Date('2026-03-01')` skips the boundary, and passes only because the machine is in the UK.

### A read that failed is never "nothing there" (2026‑12‑31)

- ⚠️ **`autoSyncService.checkCloudData` throws when it cannot tell.** "The account is empty" is what sends
  the browser's own ledger up into it at sign-in, and a failed read used to answer exactly that.
- **`getClosedAccounts` throws too.** The hooks that only name or total still fall back to the open accounts;
  the two pages about accounts say it could not be loaded, with Try again.
- **The transaction form saves nothing while a split's lines are unread** (`splitsUnread`), and never shows the
  last payment's lines in the meantime: unticking Split over an empty editor would have deleted them.
- `?action=add` opens the form on `/budget`, as it does on `/accounts`.
- **The bank list has a flag, not a rejection** (`bankConnectionService.areConnectionsKnown()`): it is re-read after
  every sync, and a sync that worked must not be reported as failed. Before saying "no banks", ask it.
  "Delete all my data" does, and says when it could not disconnect them: one left connected brings its accounts back.
- **`BootSnapshot.unread` names a list the boot could not read** (budgets, custom reports), `unreadAtBoot` in the
  app. The boot still never rejects. Before offering to make the first one, ask it.
- **A regular payment in a closed account has stopped** (`RecurringCommitmentsReport`): no yearly total, no next date.
- ⚠️ **`getAccounts` and `getTransactions` throw.** They used to answer a failed read with the browser's own copy,
  usually empty for somebody signed in, so one dropped request emptied the screen. A refresh that fails keeps what
  is there and sets `refreshFailed`, never `syncError`: that one replaces the whole app, half-typed forms and all.
  `components/LedgerNotice` says it, and says when split lines were not read (`unreadAtBoot`, `'splits'`).
- **A refresh re-reads the split lines too**: a split put back from the Trash had none until the next load.
- **Joining categories answers what could not follow** (`utils/leftBehindByMerge`): import rules, saved reports.
- **A valuation whose read failed is said** by the same notice (`services/investments/valuationSignal`), on the pages
  that show one. The last good valuation stays; with none, investments are at cost.
- ⚠️ **One Supabase request answers with at most 1,000 rows and does not say it stopped.** Prices grow by one a share a
  night, and in date order the newest are the ones cut off. Trades and prices go through `services/api/everyPage`;
  a new read of a table that grows must too, ordered with no ties.
- ⚠️ **Change an import rule through `importRulesService.change`.** It reads the account's rules first, answers whether
  every change was kept, and puts them back if not.
- **The Subscription page draws no plans under a check that failed**, a missing sign-in token included.

### A split is named by its lines (2026‑12‑31)

- **A split payment holds no category itself**, so any list reading `row.category` calls it uncategorised.
  `createCategoryLabeller` takes the split lines and answers "Split: Food > Groceries, …" (plain "Split" when they
  are unread). `hooks/useCategoryLabel` is how a list of whole rows asks; the reconcile list and the narrow cards
  are handed its answer.
- **`classifyWholeRow` places a whole payment** (the Calendar's day list): what its lines agree on, else 'mixed'.
  Totals still use the expanded lines and `classifyFlow`.
- ⚠️ **`ValidationService` must not ask for a UUID**: the demo's accounts are `demo-account-…`, and neither full form
  could save there. A ZodError's `message` is code: a form with one place to say it uses `describeErrors`.

### A list that grows is read in pages (2026‑12‑31)

- ⚠️ **Answers to suggestions stopped at the newest 1,000.** `suggestion_dismissals` also holds the
  payments confirmed as regular, so somebody with more than 1,000 answers lost some of those from every
  forecast, and was asked again about pairs already refused.
- `src/test/growingListsAreRead.test.ts` fails on a read of a growing table that neither pages
  (`readEveryPage`) nor is bounded. A new table that grows goes in its list; an exception needs its reason.
- The feed's three "is it already here?" reads are paged too: a row past the thousandth would be added twice.
- **`LedgerNotice` says when regular or expected payments could not be read**, and the Forecast tab never
  says "none confirmed" until both lists have been.

### Search finds a split, and the connector's filters (2026‑12‑31)

- **The top search box reads what the register reads** (`useCategoryLabel`, notes, tags): it asked for
  `row.category`, so no split was found by category, nor anything by its group.
- **Find looks in the same places**, because the box's last line opens it. A field added to one goes in both;
  every word typed must be found, in any of them.
- ⚠️ **In a PostgREST `or`, a blank is `""`, never `''`**, which is two quote marks. And `neq` drops NULL:
  `reckley_search_transactions` with review "done" left out every split. The fake port cannot show either;
  `mcp/portFilters.test.ts` reads the address that is sent.
- A category search in the connector takes splits with a line filed there, through `filed_lines`.

### Tags are kept (2026‑12‑28)

- **A tag's colour and description are an account setting** (`tags.defined.v1`,
  `utils/tagDefinitions`). They were kept nowhere before, and a made tag was gone at
  the next load. The list is those and every name a transaction carries, so a tag's
  id is its name, and an unused one is still listed.
- **A rename or a delete is a run over the transactions**, one by one, and the
  definition moves only when all of them have. Import rules and saved reports follow
  a rename. "Delete all my data" takes the definitions, though other settings stay.

### One rule for budget warnings (2026‑12‑28)

- **`utils/budgetAlerts`**: the band a budget is in, and the muted ones
  (`mutedBudgetAlerts`, an account setting). The bell, the panel at the foot of the
  Budget page and the phone all read it, with the one threshold from Settings.
- ⚠️ **The panel is handed the cards' figures** and works out none. Its own sum set
  a calendar month's spending against a weekly allowance. `notificationService` had
  a second set of budget rules, so the bell said everything twice; they are gone.
- **A merged category takes import rules and saved reports with it.** The rules must
  be `hydrate()`d first, or only this browser's copy moves. Deleting an empty
  category says which rules and reports still use it.

### The bell: one list, one rule for arrivals (2026‑12‑28)

- **`utils/arrivalNotices` decides what is said about rows that arrive**, however
  they got there. The Settings amount used to be asked only by the full add form,
  beside a second rule fixed at £500. `notificationService` and
  `useTransactionNotifications` are gone.
- **A large payment that came in while the app was shut is said on the next visit**:
  the ids (never the money) of the last 31 days' payments are kept per person, in the
  browser. None kept means a first visit, and nothing is said.
- More than three at once is one line. An amount is drawn in its account's currency.
- ⚠️ **`hooks/useActivityTracking` is one list per page.** Each bell and badge held its
  own and saved over the others', so read notices came back unread.
- ⚠️ **The boot copy of the transactions is not encrypted** (`services/transactionCache`
  says why) and nothing opens offline. The privacy page claimed both until this day.
- **Signing out clears names, balances and notices** (`services/personalCopies`, called
  by the signed-out boot in `editions/cloud/session`, so every way out reaches it).
  ⚠️ The bell's list is kept ONLY in the browser, so a sign-out ends it, the
  timed ones included. Settings stay. A new copy of a name or a figure in
  `localStorage` must be added there.

### Excel files are written by the library's small build (2027‑01‑01)

- **Import `xlsx/dist/xlsx.mini.min.js`, never `xlsx`**: 77 KB gzipped less, by leaving out old formats nothing here reads or
  writes. Web JS total 1,588.4 to 1,511.4 KB. `lib/spreadsheetWriter.test.ts` holds the two to the same workbook, part by part.
- ⚠️ A test that mocks the writer must name that path; a mock of `xlsx` does nothing. Reading .xls would need the full library.

### Cashflow is about accounts, not categories (2027‑01‑01)

- **The owner's question: "did my real cash go up or down, and why?"** `utils/cashflow` answers it. Money that crosses the
  edge of the cash accounts is cash in or out, a transfer included; money between two of them is nothing; a card counts when
  it is paid. So it never agrees with income and expenditure, and is not meant to.
- **Cash is a current or savings account with no parent** (`isCashAccount`), closed ones included. The person can add or leave
  out accounts; only those two differences are kept (`reportsCashflowAlso`, `reportsCashflowNot`), so a new account joins in.
- ⚠️ **The closing figure is walked from the accounts' rows and the lines are built apart from it.** What they do not agree on
  is `unexplained`, and the report says it. Do not "fix" it by working one out from the other.
- It reads the opening balance and the rows, never `account.balance`.
- **What counts is the person's to choose** (`hooks/useCashflowChoice`, owner, the same day): a kind (money, cards, transfers) or one
  account or category group, whose own answer beats its kind's. `countCashflow` adds up what is left. ⚠️ What is left out stays on
  the page and in the sum at the top; the closing figure never moves. A card payment is spending, so it is not a transfer here.

### Claude can read what is coming (2027‑01‑01)

- **Three read tools** (`api/_lib/mcp/forecastTools`), for Ask and the connector: an account's forecast, expected payments,
  confirmed recurring payments. They run the screens' own functions and work nothing out for themselves.
- **`api/_lib/forecast-ledger` is the one reader** of what a forecast is built from on the server; the phone's warning uses it
  too. Null means it was not read whole, and nothing is forecast from it.
- ⚠️ A forecast holds no everyday spending. The tools and Ask's instructions both say so; keep it said.
- ⚠️ **A model must never add figures up.** Asked what was due, Ask added the transfers on itself and got two totals wrong. Any
  total a question is likely to want is worked out in the tool, and Ask's instructions forbid the rest.

### Claude can read investments (2027‑01‑01)

- **Two read tools** (`api/_lib/mcp/holdingsTools`), for Ask and the connector: what is held and what it is worth, today or on
  a past day, and the trades with the gain on each sale. They run `buildHoldingsAsAt`, `buildInvestmentValuation` and
  `buildSecurityRegister`, so a figure is the Holdings report's or the Investments page's. `api/_lib/investment-ledger` is the
  one reader; null means not read whole, and nothing is given.
- **Net worth from Claude is the Dashboard's** (`api/_lib/mcp/investmentWorth`): each register plus what the prices have added,
  then converted. Over time it is the Net Worth report's line, each point at its own day's rate. With a rate missing there is
  no total and the currency is named; with the investments not read whole they count at cost, and it says so.
- ⚠️ **An investment account has two figures**, its register (`balance`, holdings at cost) and its `worth`. A tool that quotes
  one for an investment account gives both.
- `reckley_spending_by_category` lists income by category too: it is how dividends, interest and rent are asked about.
- `services/investments` now loads on the server: `.js` on imports, days compared with `compareDays`, and anything in the
  reader's own alphabet (`holdingOrder`) kept apart. `buildHoldingsAsAt` answers in no order; whoever draws it sorts.

### Plan's Actuals are the reports' figures (2027‑01‑01)

- **What is income and what is spending is `computeIncomeExpense`'s answer, on every page.** Plan summed for itself, by size:
  money back was ADDED to spending and a split went in whole, so it disagreed with the income and expenses report.
- ⚠️ **Never `.abs()` a row before adding it up.** The side decides the sign: income as stored, spending negated.
- A payment with no category is in neither total on Plan, as on the reports; it is listed beneath them.
- The Calendar's week by category had the same fault, and now opens on the rows its figure comes to.

### Custom reports show their figures (2026‑12‑28)

- **`generateReportData` is handed the splits** and expands them itself. Until this
  day it alone among the reports did not, "Budget vs Actual" printed no amounts, and
  the period comparison was asked for rows already cut to the current period.
- **`services/reports/reportPeriods`**: the period before is LIKE FOR LIKE (a year at
  3 January is set beside 1 to 3 January), and a budget is its share of the report's
  period, or blank where there is none (weekly budgets, ranges chosen by hand).
- Days are compared with `dayOf`, never as moments: a chosen range lost its last day
  in summer.
- **The Financial Summaries page is gone** (owner, the same day): nothing linked to it,
  its history crashed, and it counted income by direction, not by category. `/summaries`
  goes to `/reports`. `personalCopies` still clears what it left in browsers.

### View choices follow the account (2026‑12‑28)

- **`utils/viewChoices` lists them, `hooks/useViewChoice` reads and saves them**: holdings
  sort and grouping, net of secured loans, closed portfolios, the Watchlist's sort and
  layout, the phone's account buttons, the Calendar's daily net worth. A new one goes
  there and in `PORTABLE_PREFERENCE_KEYS`. `useLocalStorage` is gone.
- The account's answer wins. A browser's old copy is given to the account once, and
  deleted only when `flush()` says the save landed. ⚠️ A copy that says the default is
  never given: it would count as an answer and beat a real choice from another device.
- **Dismissed page tips follow the account too** (29 Dec, `hooks/useDismissedTips`). A
  browser's own are ADDED to the account's; one made before the account's settings are
  read waits in the browser, or it would replace the whole list.
- **Still per browser, on purpose**: column widths, whether the first-run dialog was seen.

### A custom report's settings all do something (2026‑12‑28)

- **`services/reports/componentSettings` is the one list**: the builder draws it
  (`components/reports/ReportComponentSettings`), the generator and the viewer obey it.
  The builder used to draw a box for whatever was stored, and most were read by nothing.
  ⚠️ A setting goes there only with the code that obeys it.
- Reports saved before still carry the dead settings. They are kept and ignored; the old
  chart names (`both`, `monthly-expenses`) read as what they always drew.
- A list's "largest" is by size, whichever way the money went. It used to sort the signed
  figure, so the largest payments out came last.
- **`ReportFilterPicker`**: nothing ticked means everything. Ticking a category stands for
  all beneath it, so theirs are shown ticked and greyed and only the parent is stored.

### The phone's search box is parked under the bar (2026‑12‑31)

- ⚠️ **The page's flow starts at the top of the window, behind the fixed bar.** The narrow search row was in
  it, so it opened unseen on every phone and narrow window. Anything the bar opens is `fixed` at
  `STICKY_UNDER_APP_BAR`, at `z-[35]`: over the toolbars pages park there (30), under the bar's own lists (40).

### On a phone: typing, windows and taps (2026‑12‑31)

- ⚠️ **An effect that opens a window depends on `isOpen` ALONE.** The Add form's phone sheet listed its
  handler and its snap points too, both new on every render, so each letter typed opened it again and moved
  the cursor to the close button. `MobileBottomSheet` reads them through a ref, as `common/Modal` does. Test a
  form by typing several letters, one at a time: pasting or filling a whole value cannot show this.
- **The bottom bar is `z-[45]`**: over the app bars (40), under every window (50). At 50, drawn last, it
  covered the foot of each window a page draws in place. Anything pinned to the foot of the window sits at
  `ABOVE_BOTTOM_NAV` (`layout/chromeOffsets`); the "You're offline" message had been underneath the bar.
- **A phone row opens on a click**, not on the swipe hook's tap, which is touch only and only under 200ms.
- **Leaving the page answers an open question no** (`declineOnLeaving`); a message from `tellUser` stays.

### What a phone's own keyboard and pickers do (2026‑12‑31)

- **An iPhone's number pad has no minus key.** A field that takes a minus is `MoneyInput allowNegative`, which
  shows a +/− button while it is typed in on a touch screen. Its width goes on `boxClassName`. A signed amount in
  a plain `inputMode="decimal"` box cannot be typed on a phone at all.
- **`utils/keepFieldInView` brings up a field the keyboard covers.** iOS does not when the field selects its own
  text as it opens, as every amount does, so Edit Transaction's amount was typed unseen.
- ⚠️ **`accept` with a type iOS does not know (.ofx, .qfx, .qif, .mny) goes through `utils/fileAccept`.** Beside
  .csv they were greyed out; alone, iOS offered the camera.
- **The app's `Info.plist` must say why it uses the camera** ("Take Photo" in Attach) **and adds to Photos** ("Save
  Image" in the share sheet). iOS closes an app that opens the camera without it, and hides Save Image. Both need
  a build after 16. The simulator's camera asks nobody, so it cannot prove the first.

### A report's figure stays on a phone's screen (2026‑12‑31)

- **A report's money is its last column, so a table that scrolls sideways hides it.** Eight reports did. Below
  `md` (four columns or fewer) or `lg` (more), the extra columns are hidden with `COLUMN_FROM`
  (`components/reports/narrowColumns`) and said in a `NarrowLine` under the name or the figure they describe.
- Income and spending over time keeps all four columns, with narrower spacing: all four are the report. Monthly
  income and expenses is a grid of months and is still swiped.
- ⚠️ Both forms are in the page at once, so a test that reads a cell's text reads the small line too.

### A list that stacks on a phone places every cell (2027‑01‑01)

- **A cell as wide as the row, drawn before the amount, pushes the amount onto a line of its own.** It did in the
  one window behind every budget, report and Dashboard figure (`IncomeExpenseBreakdownModal`). Give each cell a
  `row-start`, or the wide one `order-last`. `src/test/listsFitAPhone.test.ts` holds the windows that stack.
- **A name that cannot wrap widens its table** and takes the figures off the edge: `sm:truncate`, never `truncate`,
  in a table cell with no width of its own.
- Find draws date, account and category on a small line under the description on a phone.

### On a phone, Accounts shows accounts first (2027‑01‑01)

- **Only ways of arranging the list are behind "More"**: grouping, sorting, the row buttons' switch, the two display
  choices. ⚠️ **What needs attention never is**: Review or Reconcile, a broken feed's button and Refresh feeds sit under
  the search, so the drawer starts shut. Until this day it opened itself over them, which was nearly always.
- **The row buttons are hidden on a phone** (`ACCOUNT_ROW_BUTTONS_ON_PHONE`, its own answer; a tablet keeps the old
  one). Each account's "⋯" opens its own, and an account whose bank needs reconnecting keeps them showing.
- `NetWorthSummary` puts net worth over its two halves on a phone, on every page that draws it.
- `window.matchMedia` in tests is a plain function: as a `vi.fn`, `restoreAllMocks()` emptied it.

### On a phone, the Dashboard opens with net worth (2027‑01‑01)

- **The period sits under net worth there**, above the figures it governs; net worth is today's whatever the period. The
  two display choices are behind More, as on Accounts. From `sm` up the page is as it was.
- **"Needs Your Attention" comes straight after net worth on a phone** (owner), and stays last on anything wider.
- **`PeriodPicker` is a list on a phone**, so Reports and Export have it too. Seven buttons took three rows.
- Income and expenses are a line each, at the size the owner asked for twice: never shrink them to sit side by side.
- A budget's name wraps on a phone. Cut short, two budgets in one group read the same.

### On a phone, the Budget page opens with the totals (2027‑01‑01)

- **One table of three figures a rhythm, then the order of the list, then the budgets.** From `sm` up the page is as it was.
- Behind More: how longer budgets are read, the display choices, and Set up budgets (on the row itself when there are
  too few budgets to order). A card's Active, Edit and Delete open from its dots, one card at a time.
- `components/MoreDots` is the one drawing of those dots, here and on Accounts.

### On a phone, reviewing and reconciling are screens of their own (2027‑01‑01)

- **The two screens the owner uses most**, review first and then reconcile. Both switch at `md` (`useIsMobileViewport`).
- **To Review is the payments waiting.** Balances, filters, expected items and the add bar come back with Show all.
  A payment opens on its description and category; "Date, notes" brings the other two boxes, keeping what was typed.
- ⚠️ **The reconcile box is fixed over the list, so nothing is added to it.** It holds the closing balance and the
  Difference; the rest is under All balances. The list scrolls with the page: a scroller inside one hid the rows.
- "Nothing left to review" is not decided while rows are still loading (`isLoading`): it dropped the filter.

### A link to one payment works on a phone (2027‑01‑01)

- ⚠️ **The register is two lists, and a `?txn=` link has to move both.** Only the table was told where to scroll; the
  cards opened at the top, usually with the payment not loaded. `arriveAt` loads as far as the row and centres it once.
- **The card list starts again only for a different list**, not because a row was saved: both hand over a new array.
- The cards show up to `lg`, the phone screens switch at `md`. Ask `cardsOnScreen` about the cards, or a tap does nothing
  on a tablet or a phone on its side.

### Recurring Payments and Investments on a phone (2027‑01‑01)

- **A recurring payment is its name, yearly cost, next date and price change**; its history and Undo open from its dots, one
  at a time. ⚠️ One not answered yet shows Confirm and Not recurring without being opened: it is the one thing that asks.
- ⚠️ **A row of words beside figures must not wrap from `md` up** (`flex-nowrap`): with wrapping on, a long history pushed
  the amounts to the left, on some rows and not others.
- **`detectionRow` is a function, not a component.** A component made inside another is new on every render, so each press
  rebuilt every row and the pressed button lost its focus.
- Investments puts its period above the figures on a phone, because all four figures follow it.

### On a phone, Plan opens with the answer (2027‑01‑01)

- **Income, expenditure and what is left come first** on the Actuals tab; the statement says them again at its foot, four
  screens down. What the figures leave out is said after the statement there, and before it on anything wider.
- `categoryLine` and `sectionList` are functions, not components, for the reason `detectionRow` is one.
- The Forecast tab is unchanged: it already fitted.

### The Calendar on a phone, and names cut short (2027‑01‑01)

- **The month comes before what is due.** Its amounts are rounded (`utils/dayCellFigure`) and the page says so. A day is one
  button: it opens Day view in place, because coming back from Find starts the Calendar at this month again.
- ⚠️ **Never `truncate` an element that is also `touch-target-small`.** iOS then measures it about half a pixel narrower than
  its own words and cuts the name with room to spare ("Cash ..."). Clip a span inside it. Mac Safari and Chrome do not show it,
  and a page made for testing can miss it: measure the real page in the iPhone simulator.
- date-fns's `format` and `formatDistanceToNow` are gone from the bell, the exports and the bank screens: use
  `utils/dateFormatter` and `formatTimeSince`.

### The iPhone app can lock instead of signing out (2027‑01‑01)

- **"Lock when I leave the app"** is a third kind of Session Timeout, offered only by a build that carries it
  (`appLockAvailable`). The session stays; Face ID, a fingerprint or the passcode is asked for on opening. Signing out each time
  took the widgets' key away and emptied the bell's list, and a tapped notification lost its page.
- **The app does it, not the page** (`apps/mobile/ios/App/App/ReckleyAppLock.swift`, `services/appLock`): the page arrives
  after there would be something to hide. Whether it is on is asked of the phone, never read from this browser.
- ⚠️ **Covered is not only out of sight.** VoiceOver read the balances from under the cover until the window beneath was hidden
  from it. Check a change with the simulator's `inspect`, not a screenshot.
- It covers only a signed-in app (`tellAppLockSignedIn`), and closing Apple's own sheet must not ask again (`hasAsked`).
- The Session Timeout box is a panel of `@service`. The desktop edition drew it over a session it does not have.
- **Needs iPhone build 18 or later** (uploaded 1 Jan 2027, and working on the owner's phone the same day).

### Categorise and Payees on a phone (2027‑01‑01)

- **Categorise is its three figures, a line each, then three short cards.** A card's `brief` is what a phone says instead of
  its paragraph. A suggested category has its row to itself, and its two buttons share the one beneath.
- ⚠️ **A button is a flex row on a touch screen** (`index.css`), so two spans inside one run together. Put them in one box.
- **Payee cleanup has one column below `md`**, and "Order by" stands in for the headings. ⚠️ A list over 100 rows draws each at
  exactly `PHONE_ROW_HEIGHT`: a line added to the row raises it, or rows lie over each other.

### Settings, Trash and files on a phone (2027‑01‑01)

- ⚠️ **Words beside buttons shrink to nothing**, because the words can and the buttons cannot: the Trash spelled a name one
  letter to a line, and only for SHORT names, so look with a short one. One side takes the whole row below `sm`
  (`basis-full sm:basis-0` or `w-full sm:w-auto`). `listsFitAPhone.test.ts` names the lists held to it.
- The demo's Trash and Past imports start empty and Documents needs an account, so they pass any walk. Put rows in first.

### Duplicates and bank connections on a phone (2027‑01‑01)

- **Find duplicates opens with the payments there**; what the lists mean and the choices wait behind More. ⚠️ Nothing that
  says what a delete does is hidden: the review window still says all of it.
- **The bank window's buttons carry words on a phone**, and a bank that needs reconnecting shows only Reconnect and Disconnect.
- To look at the bank window without an account, write its HTML out from a test with made-up banks and lay it over the demo.

### An iPad held upright (2027‑01‑01)

- **It is 744 to 834px wide: past `md`, short of `lg`.** A row whose columns add up to more than about 700px belongs at `lg`.
  The reconcile list began its columns at `md` and wrapped the Difference under the wrong heading.
- ⚠️ **Two copies of one figure change over at the SAME width.** The account balance left the name at `sm` and reached its
  column at `lg`, so no account on an iPad showed a balance from August to January. `listsFitAPhone.test.ts` holds it.
- ⚠️ **A wrapping row asks for its unwrapped width**, and takes it from the name beside it. Give it a `max-w`.
- A `select`'s room for its arrow is in `index.css` and outweighs `px-3`; only a `pr-` of its own changes it.
- To see it: a 768px pane, with the `(pointer: coarse)` rules switched on by setting their `mediaText` to `all`.

### The register in a window barely wide enough (2027‑01‑02)

- **Between 1024 and 1280px** (an iPad on its side, a narrow laptop window) `utils/registerNarrowColumns` sets the columns: money
  is as wide as the account's own longest figure, Category takes a share, and Tags is left out while no payment in the account
  has one (the View menu says so). Description gets the rest: 234px at 1024 and about 320 at 1133, where it had 180.
- ⚠️ The widths come from the WHOLE account, never the filtered rows, or the columns shift with every search. A width somebody
  dragged is used as it is.

### An opening balance moves the balance (2027‑01‑01)

- **A balance is the opening balance plus the rows.** Account Settings wrote the opening balance alone, so a correction left the
  balance out by its own size. `set_opening_balance` (migration `20270101200000`) moves both in one statement; the browser's
  store does it in `balanceMovedBy`; the desktop always had.
- ⚠️ **A function, never a trigger.** The bank feed's first import moves the opening balance alone on purpose.
- ⚠️ **Apply the migration BEFORE the code.** A changed opening balance saves through it and nothing else.
- It corrects nothing already stored. `scripts/repair-balance-drift.mjs --strategy=trust-ledger` is for that, on the owner's word.

### A statement file's amount (2027‑01‑01)

- **CSV, QIF and OFX read an amount through `utils/statementAmount`**: an amount, blank (a dash in the other
  column counts), or unreadable. ⚠️ It never throws: `new Decimal('abc')` used to stop a whole file after the
  preview had said the other rows would go in.
- "12,50" is 12.50, not 1,250. ⚠️ For files only: in a box being typed in, "1,25" is "1,250" after one backspace,
  so `parseMoneyInput` must not do this.
- **The CSV preview's count is what the import writes**: rows dated after today and rows already held are taken
  off it, each with its reason. The wizard's steps share one scroller, set back to the top at each step.

### Every window is the shared one (2026‑12‑31)

- **A window is `common/Modal`.** Fourteen were drawn by hand, most with no name for a screen reader and no
  Escape. `src/test/windowsAreShared.test.ts` lists the few files that cover the screen on purpose, with why.
- **One press of Escape closes one thing: what is on top** (`common/openWindows`, shared with the phone's
  sheet). It used to close every window at once. ⚠️ A list that closes itself on Escape must `preventDefault`,
  or the window round it closes too.
- A window that must not be left part way refuses in its own `onClose` and takes its close button away; one
  with typing in it is `closeOnBackdrop={false}`.
- **No double casts are left outside tests.** A `transactions` row is read by `toTransaction`, which refuses
  an answer with no id.

### A bank can send a person back signed out (2026‑12‑31)

- **A phone's banking app returns to the phone's own browser**, not to the Reckley app, and that browser has its
  own sign-in. `/auth/callback` asks for it and comes back to the same address, code and all.
- ⚠️ **Never finish a connection without the sign-in**, whatever the signed state says: the person approving at the
  bank may not be the one who started it, and their bank would land in somebody else's account.
- The code works once and the state lasts ten minutes. Going back into the app itself needs an iPhone build.

### A bank sends an app user back to the app (2026‑12‑31)

- **A bank's own app returns to the phone's browser**, never to the app it was started
  from, and that browser has its own sign-in. The rules are in
  `services/banking/appReturn`: a connection started in a build that can take the return
  carries `app.` at the front of its `state`; iOS opens the app for that state
  (`public/.well-known/apple-app-site-association`), and when it stays in the browser the
  callback page offers a button to `reckley://auth/callback`.
- **The page asks the shell whether it can** (`shellCarries('ReckleyBankReturn')`), so an
  older build and the website never get the prefix and behave as before.
- ⚠️ **The prefix is not signed and carries no authority.** Who may finish is the account
  the signed part names. Any page can open a `reckley://` address, so the shell takes only
  the query from it and always loads the app's own callback page.
- ⚠️ **It needs a new iPhone build**, and only a real bank on a real phone proves that iOS
  opens the app by itself. Under scenes iOS brings an address to `SceneDelegate`, never to
  the `AppDelegate`.

### Stripe: a go‑live, not a rename (2026‑10‑12)

**LIVE since 26 Dec 2026, and proven with real money.** That night the owner
paid for Pro on a fresh account on the live site: Checkout, two webhook
deliveries both `processed`, the plan on screen. Then the subscription was
cancelled at once with the payment refunded in full, and
`customer.subscription.deleted` put the account back to free. The sandbox had
proven the same loop on 15 Dec, with an upgrade and a cancel at period end.
The sandbox proved the other two on 27 Dec: a
downgrade (Pro kept to the period's end, then Premium) and a failed payment
(`past_due` with the plan kept, active again once paid, free and read-only once
the subscription is cancelled). **Not waited for: Stripe's own retry schedule**;
that cancel was made by hand.

- **A booked change is asked of Stripe, not stored** (`api/_lib/scheduled-change`):
  only the Subscription page sends `?upcoming=true`. Null is "none booked";
  absent is "not known", and then the page never says "Renews".
- **A failed payment is said on every screen** (`PaymentFailedBanner`), in the
  strip the plan-ended banner uses. Ended first, then failed, then feedback.

Six things worth knowing before touching it:

- **Secrets go from Stripe into Vercel by the owner's hand**, type Secret,
  Production only. A changed value does nothing until a redeploy.
- **The build refused the first attempt**, because the webhook secret saved was
  not a `whsec_`. The live site kept serving, as step 5 below says it would.
- **Complimentary Pro is offered nothing to buy**, so the owner's own account
  cannot prove a payment. Nor can an account made on a preview: that is Clerk's
  development instance. Use a fresh sign-up on the live site.
- **A refund does not end a subscription.** Stripe's "Cancel subscription" box
  does both at once.
- ⚠️ **Stripe's customer-facing details form fills in the account holder's own
  address as the support address, and saves it.** Empty those boxes before
  saving anything else on that form.
- **Pause is off in the live Customer Portal** (Stripe turns it on by default);
  Reckley was never tested with it. Downgrades and cancels take effect at the
  end of the paid period (owner, 14 Dec), and a subscription whose retries run
  out is cancelled (owner, 4 Dec).

The sandbox keeps its products and prices, and Preview its variables, but its
webhook and the `stripe-proof` branch were deleted on 26 Dec: another sandbox
run needs a new webhook and a new `STRIPE_WEBHOOK_SECRET` in Preview.

What was measured on the way, not assumed:

- **The production bundle carries no Stripe publishable key, and needs none.**
  The one `pk_live_…` in the served JS is **Clerk's** (what follows the prefix
  is base64 of `clerk.`; a Stripe key continues `pk_live_51`). All 183 chunks
  were grepped. `services/stripeService.ts` reads `import.meta.env` as a whole
  object and the production build inlines `{}` for it, so
  `VITE_STRIPE_PUBLISHABLE_KEY` could not reach the browser even if it were
  set. Nothing ever called `getStripe()`, and it and Stripe's two browser
  packages were removed on 26 Dec. Checkout is
  `window.location.href = session.url` to Stripe‑hosted Checkout, and the
  billing portal has the same shape. **The three `VITE_STRIPE_*` variables are
  dead wherever they exist** (`.env.example` and the startup env check stopped asking for one on 29 Oct).
- **The live integration is six server variables**:
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PREMIUM_MONTHLY`,
  `STRIPE_PRICE_PRO_MONTHLY`, and since 29 Nov `STRIPE_PRICE_PREMIUM_YEARLY`
  and `STRIPE_PRICE_PRO_YEARLY`. The code is mode‑agnostic. Going live was
  configuration, not a change to the repo.
- **The build judges them as a set (14 Oct), with the allow‑list below.**
  `scripts/verify-server-env.mjs`: no `STRIPE_SECRET_KEY` builds anywhere with
  one warning. A `STRIPE_SECRET_KEY` in a **production** build
  fails it unless the webhook secret (`whsec_`), all four price ids (`price_` — a
  pasted `prod_` is the mistake this catches) and a well‑formed allow‑list are
  all there, test key or live. Elsewhere the same findings only warn, plus one
  for a live key in a preview. Values are never printed. It also refuses any
  `VITE_` variable holding a Stripe secret, under any name.
  `src/test/serverEnvPreflight.test.ts` runs the script as Vercel does. (From
  12 to 14 Oct this line said the build already "refused" without the four; it
  only ever warned.)
- **A fifth variable it cannot go live without.** `BANKING_ALLOWED_ORIGINS`
  is the allow‑list `isRedirectUrlAllowed` holds Checkout's and the portal's
  return URLs to, and it was **absent in
  Production** until 14 Oct — the only origin trusted was `VERCEL_URL`, the
  deployment's own hash host, so the first live Checkout would have answered
  `400 Invalid redirect URLs` (`api/subscriptions/create-checkout.ts`).
  Created that day with both `www` hosts. `cors.ts` compares each entry to the
  browser's `Origin` header exactly, so the guard requires each to be a bare
  `https` origin — a trailing slash, a path or a capital never matches.
- **A sandbox is a copy, not a view.** Settings are snapshotted into it at
  creation and nothing edited inside it reaches the live account — the business
  name changed on 10 Oct renamed the sandbox. Leave it (account picker, top
  left) before touching anything that matters.

**The sequence, all six steps done 26 Dec** and kept for the next time. The
webhook URL and the redirect‑origin allow‑list in `api/_lib/cors.ts` both
depend on the host:

1. **Live account, outside the sandbox.** Business name Reckley, support email
   and URL at the new domain, statement descriptor `RECKLEY` (Settings →
   Business details; 5–22 Latin characters, shortened prefix 2–10, must reflect
   the trading name). Activation complete — payout bank account, identity —
   which takes days, so it starts first.
2. **Live product catalogue.** Two products, each with a recurring GBP monthly
   AND yearly price matching the catalogue in `services/stripeService.ts`:
   **Reckley Premium £5 / £50**, **Reckley Pro £8 / £80** (owner, 29 Nov 2026:
   Pro adds bank feeds and the Claude connector). The thirty-day trial is the
   app's own (a `subscriptions` row written at sign-up, migration
   `20261129160000`); Stripe is given no trial to run. The app's plan names and prices come from
   that file; Stripe's product name appears only on hosted Checkout, receipts
   and invoices, and the Customer Portal. Copy the four `price_…` IDs.
3. **Live Customer Portal configuration** (Settings → Billing → Customer
   portal), saved once. `api/billing/portal.ts` creates portal sessions with no
   explicit configuration, which fails until a live default exists.
4. **Live webhook** at `https://www.reckley.co.uk/api/stripe/webhook`, with
   exactly the five events `api/stripe/webhook.ts` handles:
   `checkout.session.completed`, `customer.subscription.created`, `.updated`,
   `.deleted`, `invoice.payment_failed`. Copy the signing secret.
5. **Vercel, Production scope only.** The six variables above → live values,
   then redeploy. A production build holding the key without the rest now
   fails, naming each gap, so a half‑finished step 5 stops at the build and
   the deployment already live keeps serving. Never a `VITE_` prefix on any of
   them (the build refuses that too).
6. **First transaction — sandbox before live.** Preview held no Stripe
   variable until 14 Dec, so this started by putting the sandbox's test key, webhook
   secret and price ids into the **Preview** scope. Preview has no
   `BANKING_ALLOWED_ORIGINS` either, so open the preview at its own deployment
   URL (the host `VERCEL_URL` names), not the branch alias — only that host is
   a trusted return URL there. No deployment protection is on, so the
   sandbox's webhook can reach it. One full loop
   with a test card: Checkout → webhook received (every delivery is
   a `subscription_logs` row, inserted before handling and marked `processed`
   after, so there is a row to look at, not a feeling) → the subscription row →
   the app shows Premium. Then the first live charge is the owner's own card,
   refunded straight after.

### Supabase org transfer: DONE (2026‑10‑08)

Production (`nqbacrjjgdjabygqtcah`, eu‑west‑2 London) now lives in the
Supabase‑managed **Reckley** org (Pro), transferred out of the
Vercel‑Marketplace‑managed org — ref, URL, keys, data and migration history all
unchanged, no downtime. `wealthtracker-scratch` (a July rehearsal copy in
Frankfurt, idle since 23 Jul, no migration history, nothing referenced it) was
deleted rather than moved; the old Vercel org is empty. Compute went Nano → Small
at the same time (+$5.15/mo net of the Pro credit; Nano was billed at Micro's
rate, so the "upgrade" was mostly paying for what we already had). Two things
that follow from the move:

- **Any tool authorised against the old org is now blind.** The Supabase
  connector/MCP was granted on "Steven Green's projects" and sees nothing;
  re‑authorise it against Reckley before the next database task.
- **The marketplace link to Vercel is gone, and that is intended.** Do NOT
  install the Vercel integration on Reckley: the three env vars the app reads
  (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)
  are set by hand in Vercel and the project URL did not change.

### Clerk production instance: DONE (2026‑08‑26), and the doc trap it left

This table listed Clerk production as "the highest‑value unblocking task in the
repo" for a month after it shipped, and the stale row cost a planning day on
29 Aug and misled again on 16 Sep. It is **live**: `pk_live_…` in the served
production bundle (re‑verified 2026‑09‑16), all three social providers on our
own credentials, the Supabase JWT bridge on the production instance.
`docs/clerk-production-runbook.md` is now the record of what exists — read its
"traps that remain true" (dev keys still in `.env.local` on the Mac; dev→prod
users need a `clerk_id` repoint; `AUTHORIZED_PARTIES`) before touching auth.

### The design pass is closed

Six batches plus batch 7, three rulings on cause, and the mobile audit all
shipped between 2026‑08‑12 and 08‑13, in conversation with an external design
reviewer. The rulings themselves are recorded where the code they govern lives,
not in a document — grep a component's header comment before re-litigating its
colour, its chrome or its focus ring. Four principles carry the rest:

- **A total is earned by a question**, not by the availability of numbers.
- **Colour marks what needs attention.** A zero, a count and a settled row need
  none. Motion is the same demand as colour and answers to the same rule.
- **One focus ring, app-wide.** Components declare none; the global
  `*:focus-visible` outline is it. Overriding `--focus-ring-color` in scope is
  how a control asks for a different colour.
- **Say the consequence, then the remedy** — and a filtered-empty state is not
  an empty one. Naming the hidden count and the filter responsible is what stops
  an app faking "your money is gone".

Guards exist for the things that failed silently: `semantic-contrast.test.ts`
(measures, never remembers), `tokenOpacity.test.ts` (a token that stops emitting
CSS), `oneFocusRing.test.tsx`. All three were proven non-vacuous by breaking
what they watch.

Everything else (lint/type safety/tests/build) is green.

---

## 4. Reference Commands

```bash
# Quality gates
npm run lint
npm run typecheck:strict
npm run test:smoke
npm run test:realtime
npm run test:coverage
node scripts/verify-coverage-threshold.mjs coverage/coverage-final.json --statements=75 --branches=80

# Supabase smoke (requires real creds)
RUN_SUPABASE_REAL_TESTS=true npm run test:supabase-smoke

# Deploy parity
npm run build

# The local edition (Node 22+)
cargo build --manifest-path crates/Cargo.toml --features cli --release
cargo test  --manifest-path crates/Cargo.toml --all-features
npm run test:local-contract
npm run test:local-admission
npm run desktop:verify

# …and the two that need the throwaway Postgres
bash scripts/local-db/up.sh
npm run test:local-sqlite
npm run test:local-verbs
bash scripts/local-db/down.sh
```

---

## 5. Useful Paths

- `scripts/realtime-tests.json` – manifest for deterministic suites.
- `scripts/run-realtime-suite.mjs` – Vitest runner (reads manifest).
- `logs/supabase-smoke/` – timestamped nightly smoke logs.
- `docs/development-workflow.md` – environment setup & guardrails.
- `docs/regression-audit-*.md` – latest dashboard/import regression runs.
- `docs/edition-gating.md` – how one source tree makes two editions, and which gate runs where.
- `scripts/local-db/` – the throwaway Postgres the differential lanes need (`up`/`test`/`down`, `pgbin.sh`).
- `scripts/local-sqlite/README.md` – the three differential lanes and every declared divergence.
- `apps/desktop/README.md` – the shell, what is verified in it and what needs a GUI session.

Update this file whenever guardrails, workflows, or focus areas change.
