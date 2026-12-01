#!/usr/bin/env node

/**
 * THE FEEDBACK DESK. What people have told the owner about the app.
 *
 * (or: npm run feedback:desk)
 *
 * Opens http://127.0.0.1:8379: every message sent through the feedback form
 * (/feedback on the site), newest first, with who sent it when they were
 * signed in, the address they left if they left one, and the page they came
 * from. Three things the owner may do to one: mark it read, mark it done, or
 * delete it. Asked for by the owner on 1 Dec 2026, who chose a table read from
 * a desk over an email: a table needs no mail service, and a message cannot be
 * lost because one failed to send. It is the plans desk's sibling
 * (`plans-desk.mjs`), and is built the same way for the same reasons.
 *
 * ── A LOCAL PROGRAM, AND SINCE THE SAME EVENING A SPARE ─────────────────────
 *
 * The table is closed to every browser role: the site can write a message
 * through one endpoint, which is what stops one visitor's words being shown
 * to another. Reading them takes the service role. Here the key is read from
 * this checkout's `.env.local`, used in this process, and never sent to the
 * page, printed or logged. The page is served from 127.0.0.1 and the server
 * refuses any Host that is not localhost's own.
 *
 * This header first argued that a page in the app should never do the same,
 * because it would put every message one check away from the public website.
 * The owner overruled that within hours, for a plain reason: a desk that has
 * to be started on one Mac tells him nothing until he remembers to look. The
 * app now has /feedback-inbox (`api/feedback/inbox.ts`), open to the one
 * account FEEDBACK_OWNER_USER_ID names and to nobody when it names nobody,
 * and his phone is told when a message arrives. That one check is the price,
 * and `src/test/api-lib/feedbackInbox.test.ts` is where it is held. This desk
 * stays for the day the app cannot be reached, and needs no owner configured.
 *
 * ── A MESSAGE IS A STRANGER'S TEXT ──────────────────────────────────────────
 *
 * Anybody can send one, signed in or not, so every field is treated as text
 * and nothing else: it goes through esc() before it reaches the page, and
 * nothing in a message is ever followed, fetched or run. A link somebody
 * pasted is shown as the characters they typed.
 *
 * ── DELETING ────────────────────────────────────────────────────────────────
 *
 * The privacy policy says a message sent without an account is removed if the
 * person asks. Delete is how. It asks first, and it cannot be undone.
 */

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { FEEDBACK_STATUSES, statusChange, summarise } from './feedback-core.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.WEALTHTRACKER_FEEDBACK_DESK_PORT ?? 8379);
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
    'feedback-desk: VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both needed, in the environment or in .env.local at the top of this checkout. Nothing was started.\n'
  );
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const COLUMNS = 'id, created_at, user_id, message, page, contact, app_version, user_agent, status, status_at';

/** The newest five hundred messages, each with its sender's email when it has a sender. */
async function listMessages() {
  const rows = await db.from('feedback').select(COLUMNS).order('created_at', { ascending: false }).limit(500);
  if (rows.error) {
    // The table arrives with migration 20261201120000. Before it is applied the
    // desk should say so, not show an empty list that reads as "no feedback".
    if (rows.error.code === '42P01' || rows.error.code === 'PGRST205') {
      throw new Error('the feedback table does not exist yet. Apply the migrations with `npm run db:migrate`, then reload.');
    }
    throw new Error(`the messages could not be read: ${rows.error.message}`);
  }

  const senders = [...new Set((rows.data ?? []).map(row => row.user_id).filter(Boolean))];
  const emails = new Map();
  if (senders.length > 0) {
    const users = await db.from('users').select('id, email').in('id', senders);
    if (users.error) throw new Error(`the senders could not be read: ${users.error.message}`);
    for (const user of users.data ?? []) emails.set(user.id, user.email ?? '');
  }

  const messages = (rows.data ?? []).map(row => ({
    id: row.id,
    sent: row.created_at,
    account: row.user_id ? (emails.get(row.user_id) || '(an account with no email)') : '',
    contact: row.contact ?? '',
    page: row.page ?? '',
    appVersion: row.app_version ?? '',
    browser: row.user_agent ?? '',
    status: row.status,
    message: row.message,
  }));
  return { messages, summary: summarise(messages) };
}

/** Move one message to another status. */
async function mark(id, status) {
  const found = await db.from('feedback').select('id, status').eq('id', id).maybeSingle();
  if (found.error) throw new Error(`the message could not be read: ${found.error.message}`);
  if (!found.data) throw new Error('there is no such message. It may already have been deleted.');
  const change = statusChange(found.data.status, status, new Date());
  const written = await db.from('feedback').update(change).eq('id', id);
  if (written.error) throw new Error(`the message could not be updated: ${written.error.message}`);
  return { id, status: change.status };
}

/** Delete one message, for good. */
async function remove(id) {
  const gone = await db.from('feedback').delete().eq('id', id).select('id');
  if (gone.error) throw new Error(`the message could not be deleted: ${gone.error.message}`);
  if ((gone.data ?? []).length === 0) throw new Error('there is no such message. It may already have been deleted.');
  return { id, deleted: true };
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    } else if (request.method === 'GET' && request.url === '/messages') {
      answer(response, 200, await listMessages());
    } else if (request.method === 'POST' && request.url === '/act') {
      // A page in another tab can POST here but only as a "simple" request:
      // requiring JSON forces a preflight this server never answers, so the
      // write cannot be made from anywhere but this desk's own page.
      if (!String(request.headers['content-type'] ?? '').startsWith('application/json')) {
        answer(response, 415, { error: 'the desk only takes its own page’s requests.' });
        return;
      }
      const { action, id } = JSON.parse(await body(request));
      if (typeof id !== 'string' || !UUID.test(id)) throw new Error('that is not a message this desk knows.');
      if (action === 'delete') {
        answer(response, 200, await remove(id));
      } else if (FEEDBACK_STATUSES.includes(action)) {
        answer(response, 200, await mark(id, action));
      } else {
        throw new Error('the desk does not know how to do that.');
      }
    } else {
      answer(response, 404, { error: 'the desk has no such page.' });
    }
  } catch (refused) {
    answer(response, 400, { error: refused instanceof Error ? refused.message : String(refused) });
  }
});

server.on('error', failure => {
  if (failure.code === 'EADDRINUSE') {
    say(`The feedback desk is already running: open ${URL_SHOWN}`);
    open();
    process.exit(0);
  }
  throw failure;
});

server.listen(PORT, '127.0.0.1', () => {
  say(`The feedback desk is at ${URL_SHOWN}. Leave this window open while you use it.`);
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
// inside one server-side template literal). EVERY field of a message is a
// stranger's text, so everything goes through esc() before it reaches
// innerHTML, and the message body keeps its line breaks by CSS, not by markup.

const PAGE = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reckley feedback desk</title>
<style>
  :root { color-scheme: light dark; }
  body {
    font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    max-width: 820px; margin: 2rem auto 4rem; padding: 0 1rem;
    background: Canvas; color: CanvasText;
  }
  h1 { font-size: 1.4rem; margin-bottom: 0.2rem; }
  .quiet { opacity: 0.65; font-size: 0.9rem; }
  .bar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-top: 1rem; }
  button { font: inherit; font-size: 0.82rem; font-weight: 500; padding: 0.2rem 0.65rem;
    border: 1px solid color-mix(in srgb, CanvasText 35%, transparent);
    border-radius: 8px; background: Canvas; color: CanvasText; cursor: pointer; }
  button:hover { background: color-mix(in srgb, CanvasText 8%, Canvas); }
  button[aria-pressed="true"] { background: CanvasText; color: Canvas; }
  .error { color: #b3261e; font-weight: 600; margin-top: 0.8rem; }
  article { margin-top: 1rem; padding: 0.9rem 1rem;
    border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); border-radius: 10px; }
  article.new { border-left: 4px solid #b98a2f; }
  article.done { opacity: 0.6; }
  .meta { font-size: 0.82rem; opacity: 0.75; display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; }
  .words { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0.6rem 0; }
  .acts > * { margin-right: 0.3rem; }
</style>
</head>
<body>
<h1>Reckley feedback desk</h1>
<p class="quiet">What people have sent through the feedback form, newest first. A message is a
stranger’s text: nothing in it is followed or run. Deleting one cannot be undone.</p>

<div class="bar" id="filters"></div>
<div id="note" class="error" hidden></div>
<div id="list"><p class="quiet">Reading the messages…</p></div>

<script>
  var esc = function (text) {
    return String(text).replace(/[&<>"']/g, function (one) {
      return '&#' + one.charCodeAt(0) + ';';
    });
  };
  var moment = function (iso) {
    return new Date(iso).toLocaleString('en-GB',
      { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  var messages = [];
  var summary = { all: 0, new: 0, read: 0, done: 0 };
  var showing = 'open';
  var note = document.getElementById('note');
  var tell = function (text) { note.textContent = text; note.hidden = false; };

  var FILTERS = [
    ['open', 'To deal with'],
    ['new', 'New'],
    ['done', 'Done'],
    ['all', 'All']
  ];
  var countFor = function (which) {
    if (which === 'open') return summary.new + summary.read;
    return summary[which];
  };

  var drawFilters = function () {
    document.getElementById('filters').innerHTML = FILTERS.map(function (pair) {
      return '<button type="button" data-show="' + pair[0] + '" aria-pressed="' + (showing === pair[0]) + '">' +
        esc(pair[1]) + ' (' + countFor(pair[0]) + ')</button>';
    }).join('');
  };

  var wanted = function (message) {
    if (showing === 'all') return true;
    if (showing === 'open') return message.status !== 'done';
    return message.status === showing;
  };

  var actionsFor = function (message) {
    var id = esc(message.id);
    var out = '';
    if (message.status === 'new') out += '<button type="button" data-do="read" data-id="' + id + '">Mark read</button>';
    if (message.status !== 'done') out += '<button type="button" data-do="done" data-id="' + id + '">Done</button>';
    if (message.status === 'done') out += '<button type="button" data-do="read" data-id="' + id + '">Reopen</button>';
    out += '<button type="button" data-do="delete" data-id="' + id + '">Delete</button>';
    return out;
  };

  var draw = function () {
    drawFilters();
    var shown = messages.filter(wanted);
    var list = document.getElementById('list');
    if (shown.length === 0) {
      list.innerHTML = '<p class="quiet">' +
        (messages.length === 0
          ? 'No feedback has been sent yet.'
          : 'Nothing under this heading. ' + (messages.length - shown.length) + ' are under the others.') +
        '</p>';
      return;
    }
    list.innerHTML = shown.map(function (message) {
      var who = message.account ? 'Account: ' + message.account : 'Not signed in';
      var meta = [moment(message.sent), who];
      if (message.contact) meta.push('Reply to: ' + message.contact);
      if (message.page) meta.push('From: ' + message.page);
      if (message.appVersion) meta.push(message.appVersion);
      return '<article class="' + esc(message.status) + '">' +
        '<div class="meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>' +
        '<p class="words">' + esc(message.message) + '</p>' +
        (message.browser ? '<div class="meta"><span>' + esc(message.browser) + '</span></div>' : '') +
        '<div class="acts" style="margin-top:0.6rem">' + actionsFor(message) + '</div>' +
      '</article>';
    }).join('');
  };

  var load = function () {
    fetch('/messages').then(function (r) { return r.json(); }).then(function (answer) {
      if (answer.error) {
        tell(answer.error);
        document.getElementById('list').innerHTML = '';
        return;
      }
      note.hidden = true;
      messages = answer.messages;
      summary = answer.summary;
      draw();
    });
  };

  document.getElementById('filters').addEventListener('click', function (event) {
    var which = event.target.getAttribute && event.target.getAttribute('data-show');
    if (!which) return;
    showing = which;
    draw();
  });

  document.getElementById('list').addEventListener('click', function (event) {
    var target = event.target;
    var doing = target.getAttribute && target.getAttribute('data-do');
    if (!doing) return;
    if (doing === 'delete' && !window.confirm('Delete this message for good? It cannot be brought back.')) return;
    fetch('/act', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: doing, id: target.getAttribute('data-id') })
    }).then(function (r) { return r.json(); }).then(function (done) {
      if (done.error) { tell(done.error); return; }
      load();
    });
  });

  load();
</script>
</body>
</html>
`;
