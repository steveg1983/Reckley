#!/usr/bin/env node

/**
 * THE PLANS DESK. Who holds which plan, and the owner's hand on it.
 *
 *   node scripts/plans-desk.mjs        (or: npm run plans:desk)
 *
 * Opens http://127.0.0.1:8378: every account with the plan it holds, and three
 * things the owner may do to one: give it a complimentary Pro plan, set it a
 * trial of a chosen number of days, or remove a plan the desk gave. Asked for
 * by the owner on 29 Nov 2026 as "a little program just like the licence
 * program", and it is the licence desk's twin (`licence-desk.mjs`).
 *
 * ── WHY A LOCAL PROGRAM AND NOT A PAGE IN THE APP ───────────────────────────
 *
 * Giving a plan away is writing `public.subscriptions`, which only the
 * service role may do. A page in the app would need an endpoint that does it
 * for an "owner", and then the power to hand out free plans exists on the
 * public website, guarded by one check. Here it exists on one machine: the
 * service-role key is read from this checkout's `.env.local`, used in this
 * process, and never sent to the page, printed or logged. The page is served
 * from 127.0.0.1 and the server refuses any Host that is not localhost's own,
 * for the rebinding reason argued in `licence-desk.mjs`.
 *
 * ── WHAT IT WILL NOT DO ─────────────────────────────────────────────────────
 *
 * Touch a plan that is being paid for. A row with a Stripe subscription
 * belongs to Stripe and its webhook; every action refuses one, in words
 * (`plans-core.mjs` holds each decision, and `src/test/plansCore.test.ts`
 * states them).
 *
 * ── THE RECORD, AND WHY NOT IN THE REPOSITORY ───────────────────────────────
 *
 * `~/Documents/WealthTracker-signing/plans-ledger.jsonl`, beside the licence
 * record: one line per action, with the email it was done to. Real people's
 * addresses, and the repository is PUBLIC. The database says what an account
 * holds NOW; the record is the owner's memory of what he did and when.
 */

import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { SIGNING_DIR } from './licence-core.mjs';
import { changeFor, describePlan, labelFor } from './plans-core.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = path.join(SIGNING_DIR, 'plans-ledger.jsonl');
const PORT = Number(process.env.WEALTHTRACKER_PLANS_DESK_PORT ?? 8378);
const URL_SHOWN = `http://127.0.0.1:${PORT}`;

const say = line => process.stdout.write(`${line}\n`);

// ── the database ─────────────────────────────────────────────────────────────

/**
 * One named value: the environment first, then this checkout's `.env.local`.
 * The value is returned to the caller and goes nowhere else: no log line in
 * this file ever carries it.
 */
function setting(name) {
  if (process.env[name]) return process.env[name];
  const file = path.join(REPO, '.env.local');
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith(`${name}=`)) {
      return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return undefined;
}

const url = setting('VITE_SUPABASE_URL');
const key = setting('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !key) {
  process.stderr.write(
    'plans-desk: VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both needed, in the environment or in .env.local at the top of this checkout. Nothing was started.\n'
  );
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const PLAN_COLUMNS = 'user_id, tier, status, stripe_subscription_id, trial_end, updated_at';

/** Every account, newest first, with the plan record it has (or null). */
async function listAccounts() {
  const users = await db.from('users').select('id, email, clerk_id, created_at').order('created_at', { ascending: false }).limit(1000);
  if (users.error) throw new Error(`the accounts could not be read: ${users.error.message}`);
  const plans = await db.from('subscriptions').select(PLAN_COLUMNS).limit(2000);
  if (plans.error) throw new Error(`the plans could not be read: ${plans.error.message}`);

  const byUser = new Map();
  for (const plan of plans.data ?? []) {
    const held = byUser.get(plan.user_id);
    // One row per account by constraint; if history ever leaves two, the
    // newest is the one every reader in the app uses.
    if (!held || String(plan.updated_at) > String(held.updated_at)) byUser.set(plan.user_id, plan);
  }

  const now = Date.now();
  return (users.data ?? []).map(user => {
    const description = describePlan(byUser.get(user.id) ?? null, now);
    return {
      userId: user.id,
      email: user.email ?? '',
      created: user.created_at,
      kind: description.kind,
      label: labelFor(description),
    };
  });
}

/** Do one action to one account, and say what it held before and after. */
async function act(action, userId, days) {
  const found = await db.from('users').select('id, email, clerk_id').eq('id', userId).maybeSingle();
  if (found.error) throw new Error(`the account could not be read: ${found.error.message}`);
  if (!found.data) throw new Error('there is no such account.');
  const user = found.data;
  if (!user.clerk_id) throw new Error('this account has no sign-in attached, so it cannot hold a plan.');

  const current = await db.from('subscriptions').select(PLAN_COLUMNS).eq('user_id', userId).order('updated_at', { ascending: false }).limit(1).maybeSingle();
  if (current.error) throw new Error(`the plan could not be read: ${current.error.message}`);

  const now = Date.now();
  const before = describePlan(current.data ?? null, now);
  const change = changeFor(action, current.data ?? null, now, days);

  let afterRow = null;
  if (change.remove) {
    // Only ever a row with no Stripe subscription: changeFor refused the rest,
    // and the filter says it again where the delete happens.
    const gone = await db.from('subscriptions').delete().eq('user_id', userId).is('stripe_subscription_id', null);
    if (gone.error) throw new Error(`the plan could not be removed: ${gone.error.message}`);
  } else {
    // NEVER AN UPSERT ON THE SIGN-IN (30 Nov 2026). The table is unique on
    // `user_id_text`, and the first cut upserted on it. Two user records can
    // carry one sign-in (the owner's own did), so giving a plan to the empty
    // one "conflicted" with the real account's record and MOVED it: the real
    // account was left with no plan. A plan is now written to the record this
    // account already has, or inserted, and an insert that collides with
    // another account's record is refused and changes nothing.
    const values = { ...change.write, updated_at: new Date(now).toISOString() };
    const written = current.data
      ? await db.from('subscriptions').update(values).eq('user_id', userId).select(PLAN_COLUMNS).maybeSingle()
      : await db
          .from('subscriptions')
          .insert({ ...values, user_id: userId, user_id_text: user.clerk_id })
          .select(PLAN_COLUMNS)
          .maybeSingle();
    if (written.error) {
      if (written.error.code === '23505') {
        throw new Error('another account already holds the plan record for this sign-in, so nothing was changed. This account is a duplicate of that one; act on the other row.');
      }
      throw new Error(`the plan could not be written: ${written.error.message}`);
    }
    afterRow = written.data;
  }

  const after = describePlan(afterRow, Date.now());
  const entry = {
    recorded: new Date().toISOString(),
    action,
    email: user.email ?? '',
    userId,
    before: labelFor(before),
    after: labelFor(after),
  };
  record(entry);
  return entry;
}

// ── the record ───────────────────────────────────────────────────────────────

function readLedger() {
  if (!existsSync(LEDGER)) return [];
  const rows = [];
  for (const line of readFileSync(LEDGER, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      process.stderr.write(`plans-desk: skipping an unreadable line in ${LEDGER}\n`);
    }
  }
  return rows;
}

function record(entry) {
  mkdirSync(SIGNING_DIR, { recursive: true, mode: 0o700 });
  appendFileSync(LEDGER, `${JSON.stringify(entry)}\n`);
}

// ── the requests ─────────────────────────────────────────────────────────────

function body(request) {
  return new Promise((resolve, reject) => {
    let held = '';
    request.on('data', piece => {
      held += piece;
      if (held.length > 64 * 1024) {
        reject(new Error('that request is far bigger than anything this desk accepts.'));
        request.destroy();
      }
    });
    request.on('end', () => resolve(held));
    request.on('error', reject);
  });
}

const answer = (response, status, value) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
};

const server = createServer(async (request, response) => {
  const host = (request.headers.host ?? '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') {
    answer(response, 403, { error: 'this desk only answers localhost.' });
    return;
  }

  try {
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(PAGE);
    } else if (request.method === 'GET' && request.url === '/accounts') {
      answer(response, 200, await listAccounts());
    } else if (request.method === 'GET' && request.url === '/record') {
      answer(response, 200, readLedger().reverse().slice(0, 200));
    } else if (request.method === 'POST' && request.url === '/act') {
      // A page in another tab can POST here but only as a "simple" request:
      // requiring JSON forces a preflight this server never answers, so the
      // write cannot be made from anywhere but this desk's own page.
      if (!String(request.headers['content-type'] ?? '').startsWith('application/json')) {
        answer(response, 415, { error: 'the desk only takes its own page’s requests.' });
        return;
      }
      const { action, userId, days } = JSON.parse(await body(request));
      answer(response, 200, await act(String(action ?? ''), String(userId ?? ''), days));
    } else {
      answer(response, 404, { error: 'the desk has no such page.' });
    }
  } catch (refused) {
    answer(response, 400, { error: refused instanceof Error ? refused.message : String(refused) });
  }
});

server.on('error', failure => {
  if (failure.code === 'EADDRINUSE') {
    say(`The plans desk is already running: open ${URL_SHOWN}`);
    open();
    process.exit(0);
  }
  throw failure;
});

server.listen(PORT, '127.0.0.1', () => {
  say(`The plans desk is at ${URL_SHOWN}. Leave this window open while you use it.`);
  say(`The record lives in ${LEDGER}`);
  open();
});

function open() {
  if (process.platform === 'darwin' && !process.env.WEALTHTRACKER_DESK_NO_OPEN) {
    execFile('open', [URL_SHOWN], () => {});
  }
}

// ── the page ─────────────────────────────────────────────────────────────────
//
// One document, no assets, no client-side template literals (the page lives
// inside one server-side template literal). Emails come out of the database
// and the record, so everything goes through esc() before it reaches innerHTML.

const PAGE = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reckley plans desk</title>
<style>
  :root { color-scheme: light dark; }
  body {
    font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    max-width: 920px; margin: 2rem auto 4rem; padding: 0 1rem;
    background: Canvas; color: CanvasText;
  }
  h1 { font-size: 1.4rem; margin-bottom: 0.2rem; }
  h2 { font-size: 1.05rem; margin-top: 2rem; }
  .quiet { opacity: 0.65; font-size: 0.9rem; }
  input { font: inherit; padding: 0.4rem 0.6rem; box-sizing: border-box;
    border: 1px solid color-mix(in srgb, CanvasText 30%, transparent);
    border-radius: 7px; background: Field; color: FieldText; }
  #find { width: 100%; margin-top: 1rem; }
  input.days { width: 4.2rem; padding: 0.15rem 0.4rem; font-size: 0.85rem; }
  button { font: inherit; font-size: 0.82rem; font-weight: 500; padding: 0.2rem 0.65rem;
    border: 1px solid color-mix(in srgb, CanvasText 35%, transparent);
    border-radius: 8px; background: Canvas; color: CanvasText; cursor: pointer; }
  button:hover { background: color-mix(in srgb, CanvasText 8%, Canvas); }
  .error { color: #b3261e; font-weight: 600; margin-top: 0.8rem; }
  .ok { font-weight: 600; margin-top: 0.8rem; }
  table { width: 100%; border-collapse: collapse; font-size: 0.88rem; margin-top: 0.8rem; }
  th { text-align: left; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em;
    opacity: 0.65; padding: 0.3rem 0.5rem 0.3rem 0; }
  td { padding: 0.45rem 0.5rem 0.45rem 0; vertical-align: middle;
    border-top: 1px solid color-mix(in srgb, CanvasText 15%, transparent); }
  td.actions { white-space: nowrap; }
  td.actions > * { margin-right: 0.3rem; }
  .wrap { overflow-x: auto; }
</style>
</head>
<body>
<h1>Reckley plans desk</h1>
<p class="quiet">Every account and the plan it holds. A plan paid for through Stripe is shown
but cannot be changed here. What you do is written to the record in
Documents&thinsp;/&thinsp;WealthTracker-signing.</p>

<input id="find" autocomplete="off" placeholder="Find an account by email">
<div id="note" hidden></div>

<div class="wrap"><table>
  <thead><tr><th>Email</th><th>Joined</th><th>Plan</th><th></th></tr></thead>
  <tbody id="rows"><tr><td colspan="4" class="quiet">Reading the accounts…</td></tr></tbody>
</table></div>

<h2>What this desk has done</h2>
<div class="wrap"><table>
  <thead><tr><th>When</th><th>Email</th><th>Before</th><th>After</th></tr></thead>
  <tbody id="record"><tr><td colspan="4" class="quiet">Nothing yet.</td></tr></tbody>
</table></div>

<script>
  var esc = function (text) {
    return String(text).replace(/[&<>"']/g, function (one) {
      return '&#' + one.charCodeAt(0) + ';';
    });
  };
  var day = function (iso) {
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  var moment = function (iso) {
    return new Date(iso).toLocaleString('en-GB',
      { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  var accounts = [];
  var note = document.getElementById('note');
  var tell = function (text, bad) {
    note.className = bad ? 'error' : 'ok';
    note.textContent = text;
    note.hidden = false;
  };

  var actionsFor = function (account) {
    if (account.kind === 'bought') return '<span class="quiet">Change it in Stripe</span>';
    var id = esc(account.userId);
    var out = '';
    if (account.kind !== 'complimentary') {
      out += '<button type="button" data-do="grant" data-id="' + id + '">Give complimentary Pro</button>';
    }
    out += '<input class="days" inputmode="numeric" placeholder="days" aria-label="Trial length in days" data-days="' + id + '">' +
      '<button type="button" data-do="trial" data-id="' + id + '">Set trial</button>';
    if (account.kind === 'complimentary' || account.kind === 'trial' || account.kind === 'trial_ended') {
      out += '<button type="button" data-do="remove" data-id="' + id + '">Remove plan</button>';
    }
    return out;
  };

  var draw = function () {
    var wanted = document.getElementById('find').value.trim().toLowerCase();
    var shown = accounts.filter(function (a) { return a.email.toLowerCase().indexOf(wanted) !== -1; });
    var body = document.getElementById('rows');
    if (shown.length === 0) {
      body.innerHTML = '<tr><td colspan="4" class="quiet">' +
        (accounts.length === 0 ? 'There are no accounts.' : 'No account matches that. ' + accounts.length + ' are hidden by the search.') +
        '</td></tr>';
      return;
    }
    body.innerHTML = shown.map(function (account) {
      return '<tr>' +
        '<td>' + esc(account.email || '(no email)') + '</td>' +
        '<td>' + esc(day(account.created)) + '</td>' +
        '<td>' + esc(account.label) + '</td>' +
        '<td class="actions">' + actionsFor(account) + '</td>' +
      '</tr>';
    }).join('');
  };

  var load = function () {
    fetch('/accounts').then(function (r) { return r.json(); }).then(function (rows) {
      if (rows.error) { tell(rows.error, true); return; }
      accounts = rows;
      draw();
    });
    fetch('/record').then(function (r) { return r.json(); }).then(function (rows) {
      var body = document.getElementById('record');
      if (rows.error || rows.length === 0) {
        body.innerHTML = '<tr><td colspan="4" class="quiet">Nothing yet.</td></tr>';
        return;
      }
      body.innerHTML = rows.map(function (row) {
        return '<tr><td>' + esc(moment(row.recorded)) + '</td><td>' + esc(row.email) + '</td><td>' +
          esc(row.before) + '</td><td>' + esc(row.after) + '</td></tr>';
      }).join('');
    });
  };

  document.getElementById('find').addEventListener('input', draw);

  document.getElementById('rows').addEventListener('click', function (event) {
    var target = event.target;
    var doing = target.getAttribute && target.getAttribute('data-do');
    if (!doing) return;
    var id = target.getAttribute('data-id');
    var account = accounts.filter(function (a) { return a.userId === id; })[0];
    var days;
    if (doing === 'trial') {
      var field = document.querySelector('[data-days="' + id + '"]');
      days = field ? field.value : '';
    }
    if (doing === 'remove' &&
        !window.confirm('Remove the plan from ' + (account ? account.email : 'this account') + '? It will hold no plan. Nothing in its ledger is deleted.')) {
      return;
    }
    note.hidden = true;
    fetch('/act', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: doing, userId: id, days: days })
    }).then(function (r) { return r.json(); }).then(function (done) {
      if (done.error) { tell(done.error, true); return; }
      tell(done.email + ': ' + done.before + ' → ' + done.after, false);
      load();
    });
  });

  load();
</script>
</body>
</html>
`;
