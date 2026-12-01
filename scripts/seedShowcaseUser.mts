/**
 * THE SHOWCASE LEDGER — ten invented years of a comfortable financial life,
 * generated for landing-page screenshots (owner's spec, 29 Aug 2026).
 *
 * The story, as specified:
 *  - A house bought before the window opens: worth £450k at the start with a
 *    £195k mortgage; the mortgage amortises to ~£50k over the ten years while
 *    the house revalues to ~£690k (the owner's third cut — the first said
 *    £600k → £1m, which helped compound the whole ledger past its target).
 *  - A personal pension opening at £110k: £2,000/month transferred in from
 *    the current account, each followed by a £400 government top-up recorded
 *    as an Account Adjustment, the whole pot growing at ~6.5%/yr TWR.
 *  - A Hargreaves Lansdown Stocks & Shares ISA opening at £83k:
 *    the FULL ISA allowance in each tax year (owner's correction of 29 Aug,
 *    after the first cut fed it £3k/month — £36k/yr against a £20k limit):
 *    £15,240/yr to April 2017, £20,000/yr since, monthly. Deployed in
 *    quarterly purchases — index funds tracking the FTSE 100 and S&P 500
 *    carrying most of it, with smaller single-stock positions (Apple,
 *    Alphabet, Microsoft, Rolls-Royce, Shell, Rio Tinto).
 *  - Instant-access savings from £50k to ~£100k (calibrated below).
 *  - Net salary rising fairly linearly from £144k/yr to £240k/yr (the
 *    owner's second cut; the first said £180k → £300k).
 *  - A leased car whose payment steps every three years: £500 → £850 →
 *    £1,150 → £1,500 a month.
 *  - Two credit cards carrying the day-to-day (fuel, dining, coffee, shops),
 *    paid in full every month, always.
 *  - THE COMMITMENTS A VISITOR RECOGNISES (his note of 29 Aug, after the
 *    recurring report showed car finance and a coffee shop): Netflix, Sky,
 *    Amazon Prime, Disney+, Paramount+, Spotify, iCloud, the council, the
 *    water, the TV licence, the mobile, the gym, two insurers and a monthly
 *    charity donation — each holding its price to the penny and stepping on a
 *    plausible date, because that is both how a subscription behaves and what
 *    the detector reads. See SUBSCRIPTIONS.
 *  - Lifestyle spending is the RESIDUAL: whatever the salary leaves after the
 *    commitments above, spent on running a life — his instruction was to
 *    work it out and see where the total lands.
 *
 * EVERY figure, payee, price and institution below is invented or a public
 * market approximation: this repo is public and this data exists to be
 * photographed.
 *
 * DETERMINISTIC by construction — a seeded PRNG and a fixed "today", so two
 * runs produce byte-identical ledgers and a tweak re-runs in seconds.
 *
 * KEEPING IT CURRENT (owner, 13 Nov 2026, about to show the account to an
 * accountant friend): seeded on 29 Aug, by November every monthly budget read
 * "nothing spent" and the ledger looked abandoned. `TODAY` is now the ONE date
 * to move. The window still opens in September 2016 and runs to the month
 * TODAY falls in; the unfinished edges (uncleared, unreconciled, to review)
 * are placed relative to it; and nothing dated after it is written, so the
 * current month is a month in progress — salary not yet in, half the shopping
 * done — and never a row from the future. Move TODAY, dry-run, reseed.
 *
 * Usage:
 *   npx tsx scripts/seedShowcaseUser.mts --dry-run
 *     → prints the year-by-year story and final balances; touches nothing.
 *   npx tsx scripts/seedShowcaseUser.mts --email demo@example.com --password 'S3cret!' [--env .env.local]
 *     → creates/reuses the Clerk user and seeds the lot. REFUSES to run on a
 *       user that already has categories, accounts or transactions.
 *   … --email demo@example.com --user-id <users.id uuid> [--replace]
 *     → seeds an EXISTING users row directly, no Clerk call at all. This is
 *       the mode for accounts whose Clerk identity lives on a different
 *       instance from the env file's key — the trap that bit on 29 Aug, when
 *       a dev-instance CLERK_SECRET_KEY resolved a production account to a
 *       ghost and nearly minted a second users row. The email must match the
 *       row: an id is easy to mistype, and a wrong one must not seed.
 *       --replace lifts the refuse-to-reseed guard by DELETING the user's
 *       financial data first, table by table with counts — for the
 *       re-photograph loop, where the ledger is regenerated whole.
 *
 * Same safety construction as scripts/seedDemoUser.mts, which this extends in
 * spirit: every write scoped to one user id; re-running cannot duplicate
 * (without --replace, which says exactly what it removed); pointing it at a
 * lived-in account cannot touch the data unless --replace says so twice over
 * (the flag AND a matching email).
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { DEFAULT_CATEGORY_TREE } from '../src/data/defaultCategoryTree';
import { buildShowcaseLedger } from '../src/demo/showcaseLedger';

// ── CLI ──────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const DRY_RUN = args.includes('--dry-run');
const fail = (msg: string): never => { console.error(`ABORT: ${msg}`); process.exit(1); };

// ── The ledger ──────────────────────────────────────────────────────────────
// Built by src/demo/showcaseLedger, which the public demo shares. `TODAY` is
// fixed, for determinism — the ONE date to move.
const TODAY = '2026-12-01';
const {
  months: MONTHS, accounts: ACCOUNTS, transactions: txns, transferPairs,
  isaHoldings, pensionHoldings, priceAt, monthDate, daysFromToday, pounds, rand,
  yearly, monthlyNetWorth, saverTopUp: SAVER_TOPUP,
  clearedUpTo: CLEARED_UP_TO, reconciledUpTo: RECONCILED_UP_TO, leftOut,
} = buildShowcaseLedger({ today: TODAY, newId: randomUUID });
console.log(`\nnot yet happened on ${TODAY}: ${leftOut} rows left out of the current month`);

// ── Dry-run report ───────────────────────────────────────────────────────────

const fmt = (n: number): string => `£${Math.round(n).toLocaleString('en-GB')}`;
// One line that changes if a single row does: every transaction bar its id
// (ids are random by design), in order. Refactors are checked against it.
console.log(`ledger fingerprint: ${createHash('sha256').update(JSON.stringify(
  txns.map(t => [t.account, t.date, t.description, t.amount, t.type, t.category, t.needsReview ?? false, t.uncleared ?? false]),
)).digest('hex').slice(0, 16)}`);
console.log(`\nTHE SHOWCASE LEDGER — ${txns.length.toLocaleString()} transactions over ten years`);
console.log(`saver standing order calibrated to £${SAVER_TOPUP}/mo\n`);
console.log('year   house      mortgage   pension    ISA        saver     current    NET WORTH');
for (const r of yearly) {
  console.log(
    `${r.year}   ${fmt(r.house).padEnd(10)} ${fmt(r.mortgage).padEnd(10)} ${fmt(r.pension).padEnd(10)} ${fmt(r.isa).padEnd(10)} ${fmt(r.saver).padEnd(9)} ${fmt(r.current).padEnd(10)} ${fmt(r.netWorth)}`
  );
}
const last = yearly[yearly.length - 1];
const netWorth = last.house + last.mortgage + last.pension + last.isa + last.saver + last.current;
// The owner's question of 30 Aug, answered in the report rather than by
// squinting at a chart: where does the line actually go DOWN, and how far?
{
  const dips: Array<{ from: string; to: string; drop: number; pct: number }> = [];
  let peak = monthlyNetWorth[0];
  let trough = monthlyNetWorth[0];
  for (const point of monthlyNetWorth) {
    if (point.value >= peak.value) {
      if (trough.value < peak.value) {
        dips.push({
          from: peak.date, to: trough.date,
          drop: pounds(peak.value - trough.value),
          pct: (peak.value - trough.value) / peak.value,
        });
      }
      peak = point; trough = point;
    } else if (point.value < trough.value) {
      trough = point;
    }
  }
  const worst = dips.sort((a, b) => b.drop - a.drop).slice(0, 5);
  console.log('\nthe line goes DOWN here — deepest falls in monthly net worth:');
  for (const d of worst) {
    console.log(`  ${d.from.slice(0, 7)} → ${d.to.slice(0, 7)}   −${fmt(d.drop)}  (${(d.pct * 100).toFixed(1)}%)`);
  }
}

console.log(`\nNET WORTH at the END of the current month, as the engine runs it: ${fmt(netWorth)}`);
console.log("  (the owner's band of 29 Aug was £1.72m–£1.75m for a ledger ending that month; later months sit above it)");
console.log(`\nregister balances on ${TODAY} — what the accounts will show:`);
for (const a of ACCOUNTS) {
  const pence = txns.filter(t => t.account === a.key).reduce((s, t) => s + Math.round(t.amount * 100), 0);
  console.log(`  ${a.name.padEnd(30)} ${fmt((Math.round(a.initial * 100) + pence) / 100)}`);
}
{
  const month = TODAY.slice(0, 7);
  const spent = new Map<string, number>();
  for (const t of txns) {
    if (!t.date.startsWith(month) || t.type !== 'expense' || t.category === null) continue;
    spent.set(t.category, (spent.get(t.category) ?? 0) + Math.round(-t.amount * 100));
  }
  console.log(`\nspent so far in ${month}, the budgeted categories:`);
  for (const name of ['Food Shopping', 'Dining Out', 'Fuel Costs', 'Coffee Shops']) {
    console.log(`  ${name.padEnd(16)} ${fmt((spent.get(`CAT:${name}`) ?? 0) / 100)}`);
  }
}
console.log('\nISA holdings today:');
for (const h of isaHoldings) {
  const price = priceAt(h, MONTHS - 1);
  console.log(`  ${h.inst.symbol.padEnd(8)} ${h.inst.name.padEnd(32)} qty ${h.qty.toFixed(2).padStart(12)}  value ${fmt(h.qty * price)}`);
}
console.log('Pension holdings today:');
for (const h of pensionHoldings) {
  const price = priceAt(h, MONTHS - 1);
  console.log(`  ${h.inst.symbol.padEnd(8)} ${h.inst.name.padEnd(32)} qty ${h.qty.toFixed(2).padStart(12)}  value ${fmt(h.qty * price)}`);
}

if (DRY_RUN) {
  console.log('\nDRY RUN — nothing written.');
  process.exit(0);
}

// ── Insert mode ──────────────────────────────────────────────────────────────

const EMAIL = flag('email') ?? fail('--email is required (or use --dry-run)');
const USER_ID = flag('user-id');
const REPLACE = args.includes('--replace');
const PASSWORD = USER_ID ? undefined : (flag('password') ?? fail('--password is required (unless --user-id)'));
const envPath = flag('env') ?? '.env.local';
if (!existsSync(envPath)) fail(`env file not found: ${envPath}`);
const env = Object.fromEntries(readFileSync(envPath, 'utf8').split('\n')
  .filter(l => l.includes('=') && !l.trim().startsWith('#'))
  .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const { createClient } = await import('@supabase/supabase-js');
const url = env.VITE_SUPABASE_URL ?? fail('VITE_SUPABASE_URL missing');
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? fail('SUPABASE_SERVICE_ROLE_KEY missing');
const clerkKey = env.CLERK_SECRET_KEY ?? fail('CLERK_SECRET_KEY missing');
const sb = createClient(url, serviceKey, { auth: { persistSession: false } });

async function clerkFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`https://api.clerk.com/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${clerkKey}`, 'Content-Type': 'application/json', ...init?.headers },
  });
}
async function findOrCreateClerkUser(): Promise<string> {
  const lookup = await clerkFetch(`/users?email_address=${encodeURIComponent(EMAIL)}`);
  if (!lookup.ok) fail(`Clerk lookup failed: HTTP ${lookup.status}`);
  const existing = (await lookup.json()) as Array<{ id: string }>;
  if (existing.length > 0) { console.log(`Clerk user exists (${existing[0].id}) — reusing.`); return existing[0].id; }
  const created = await clerkFetch('/users', {
    method: 'POST',
    body: JSON.stringify({
      email_address: [EMAIL], password: PASSWORD,
      first_name: 'Alex', last_name: 'Showcase', skip_password_checks: true,
    }),
  });
  if (!created.ok) fail(`Clerk create failed: HTTP ${created.status} ${await created.text()}`);
  const user = (await created.json()) as { id: string };
  console.log(`Clerk user created: ${user.id}`);
  return user.id;
}
async function findOrCreateDbUser(clerkId: string): Promise<string> {
  const { data: found, error: readErr } = await sb.from('users').select('id').eq('clerk_id', clerkId).maybeSingle();
  if (readErr) fail(`users read: ${readErr.message}`);
  if (found) { console.log(`users row exists (${found.id}) — reusing.`); return found.id; }
  const { data: inserted, error: insErr } = await sb.from('users').insert({
    clerk_id: clerkId, email: EMAIL, first_name: 'Alex', last_name: 'Showcase',
    subscription_tier: 'pro', subscription_status: 'active',
  }).select('id').single();
  if (insErr || !inserted) fail(`users insert: ${insErr?.message}`);
  console.log(`users row created: ${inserted.id}`);
  return inserted.id;
}

let USER: string;
if (USER_ID) {
  const { data, error } = await sb.from('users').select('id, email').eq('id', USER_ID).maybeSingle();
  if (error) fail(`users read: ${error.message}`);
  if (!data) fail(`no users row with id ${USER_ID}`);
  if ((data.email ?? '').toLowerCase() !== EMAIL.toLowerCase()) {
    fail(`users row ${USER_ID} has email ${data.email}, not ${EMAIL} — refusing (the email is the second key)`);
  }
  console.log(`seeding existing user ${USER_ID} (${data.email}) — Clerk untouched`);
  USER = data.id;
} else {
  const clerkId = await findOrCreateClerkUser();
  USER = await findOrCreateDbUser(clerkId);
}

if (REPLACE) {
  // The re-photograph loop: remove this user's financial data, in
  // FK-dependency order, saying exactly what went. The users row, its
  // preferences and its layouts stay — identity and taste are not ledger.
  const WIPE_ORDER = [
    'deleted_feed_transactions', 'suggestion_dismissals', 'import_rules',
    'recurring_transactions', 'transactions',
    'investment_transactions', 'investment_prices', 'investments',
    'budgets', 'bank_connections', 'accounts', 'categories',
  ] as const;
  for (const table of WIPE_ORDER) {
    const { count, error } = await sb.from(table)
      .delete({ count: 'exact' }).eq('user_id', USER);
    if (error) fail(`--replace wipe of ${table}: ${error.message}`);
    if ((count ?? 0) > 0) console.log(`  wiped ${table}: ${count}`);
  }
}

for (const table of ['categories', 'accounts', 'transactions'] as const) {
  const { count, error } = await sb.from(table).select('id', { count: 'exact', head: true }).eq('user_id', USER);
  if (error) fail(`${table} count: ${error.message}`);
  if ((count ?? 0) > 0) fail(`user ${USER} already has ${count} ${table} — refusing to seed twice (--replace overrides)`);
}

// Categories: the SHIPPING starter tree (so screenshots match what a new user
// gets) plus the system set, plus the handful of extra leaves this life needs.
interface CatRow { id: string; name: string; type: string; level: string; parent?: string; isSystem?: boolean; isTransfer?: boolean; isRevaluation?: boolean }
const catRows: CatRow[] = [
  { id: randomUUID(), name: 'Income', type: 'income', level: 'type', isSystem: true },
  { id: randomUUID(), name: 'Expense', type: 'expense', level: 'type', isSystem: true },
  { id: randomUUID(), name: 'Transfer', type: 'both', level: 'type', isSystem: true, isTransfer: true },
  { id: randomUUID(), name: 'Transfer In', type: 'both', level: 'detail', parent: 'Transfer', isSystem: true, isTransfer: true },
  { id: randomUUID(), name: 'Transfer Out', type: 'both', level: 'detail', parent: 'Transfer', isSystem: true, isTransfer: true },
  { id: randomUUID(), name: 'Revaluation', type: 'both', level: 'type', isSystem: true, isRevaluation: true },
  { id: randomUUID(), name: 'Market Value Change', type: 'both', level: 'detail', parent: 'Revaluation', isSystem: true, isRevaluation: true },
  { id: randomUUID(), name: 'Account Adjustment', type: 'both', level: 'detail', parent: 'Revaluation', isSystem: true, isRevaluation: true },
];
for (const group of DEFAULT_CATEGORY_TREE) {
  const parentType = group.type === 'income' ? 'Income' : 'Expense';
  catRows.push({ id: randomUUID(), name: group.name, type: group.type, level: 'sub', parent: parentType });
  const leaves = group.children.length > 0 ? group.children : [group.name];
  for (const leaf of leaves) {
    catRows.push({ id: randomUUID(), name: leaf, type: group.type, level: 'detail', parent: group.name });
  }
}

// The generator speaks a few names the tree holds twice (Insurance,
// Other/Misc) — disambiguated here by group. 'Insurance-V' means Vehicles'.
const DISAMBIG: Record<string, [string, string]> = {
  'Insurance': ['Household', 'Insurance'],
  'Insurance-V': ['Vehicles', 'Insurance'],
  'Other/Misc-H': ['Household', 'Other/Misc'],
  'Other/Misc-P': ['Personal', 'Other/Misc'],
};
const catIdByName = new Map<string, string>();
const catIdByPair = new Map<string, string>();
for (const c of catRows) {
  if (!catIdByName.has(c.name)) catIdByName.set(c.name, c.id);
  if (c.parent) catIdByPair.set(`${c.parent}:${c.name}`, c.id);
}
function resolveCat(ref: string | null): string | null {
  if (ref === null) return null;
  const name = ref.replace(/^CAT:/, '');
  const dis = DISAMBIG[name];
  if (dis) return catIdByPair.get(`${dis[0]}:${dis[1]}`) ?? fail(`unknown category pair ${dis.join(':')}`);
  return catIdByName.get(name) ?? fail(`unknown category ${name}`);
}

{
  const rows = catRows.map(c => ({
    id: c.id, user_id: USER, name: c.name, type: c.type, level: c.level,
    parent_id: c.parent ? (catIdByName.get(c.parent) ?? fail(`unknown parent ${c.parent}`)) : null,
    is_system: c.isSystem ?? false,
    is_transfer_category: c.isTransfer ?? false,
    is_revaluation_category: c.isRevaluation ?? false,
    is_active: true,
  }));
  const { error } = await sb.from('categories').insert(rows);
  if (error) fail(`categories insert: ${error.message}`);
  console.log(`categories: ${rows.length}`);
}

// Accounts.
const acctId = new Map<string, string>(ACCOUNTS.map(a => [a.key, randomUUID()]));
const acct = (key: string): string => acctId.get(key) ?? fail(`unknown account ${key}`);
{
  const { error } = await sb.from('accounts').insert(ACCOUNTS.map(a => ({
    id: acct(a.key), user_id: USER, name: a.name, type: a.type, currency: 'GBP',
    balance: a.initial, initial_balance: a.initial, institution: a.institution, is_active: true,
  })));
  if (error) fail(`accounts insert: ${error.message}`);
  console.log(`accounts: ${ACCOUNTS.length}`);
}

// Transactions.
{
  const rows = txns.map(t => ({
    id: t.id, user_id: USER, account_id: acct(t.account), date: t.date,
    description: t.description, amount: t.amount, type: t.type,
    category: resolveCat(t.category),
    is_cleared: !t.uncleared && t.date <= CLEARED_UP_TO,
    is_reconciled: !t.uncleared && t.date <= RECONCILED_UP_TO,
    needs_review: t.needsReview ?? false,
  }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from('transactions').insert(rows.slice(i, i + 200));
    if (error) fail(`transactions insert (batch ${i}): ${error.message}`);
  }
  console.log(`transactions: ${rows.length}`);
}
for (const { out, into } of transferPairs) {
  for (const [leg, other] of [[out, into], [into, out]] as const) {
    const { error } = await sb.from('transactions')
      .update({ transfer_account_id: acct(other.account), linked_transfer_id: other.id })
      .eq('id', leg.id).eq('user_id', USER);
    if (error) fail(`transfer link (${leg.description} ${leg.date}): ${error.message}`);
  }
}
console.log(`transfers: ${transferPairs.length} pairs linked`);

// Balances from the register — the identity, not a guess.
for (const a of ACCOUNTS) {
  const sum = txns.filter(t => t.account === a.key).reduce((s, t) => s + Math.round(t.amount * 100), 0);
  const balance = (Math.round(a.initial * 100) + sum) / 100;
  const linked = a.linked
    ? { bank_balance: balance, bank_balance_date: TODAY }
    : {};
  const { error } = await sb.from('accounts').update({ balance, ...linked }).eq('id', acct(a.key)).eq('user_id', USER);
  if (error) fail(`balance (${a.name}): ${error.message}`);
  console.log(`  ${a.name}: £${balance.toFixed(2)}`);
}

// Holdings + trade history + quarterly price series.
{
  const invRows: object[] = [];
  const tradeRows: object[] = [];
  const eventRows: object[] = [];
  const priceRows: object[] = [];
  for (const [key, holdings] of [['isa', isaHoldings], ['pension', pensionHoldings]] as const) {
    for (const h of holdings) {
      const invId = randomUUID();
      const price = priceAt(h, MONTHS - 1);
      invRows.push({
        id: invId, user_id: USER, account_id: acct(key),
        symbol: h.inst.symbol, name: h.inst.name,
        quantity: h.qty, cost_basis: pounds(h.cost),
        current_price: price, market_value: pounds(h.qty * price),
        asset_type: h.inst.assetType, currency: 'GBP',
        purchase_date: h.buys[0]?.date ?? monthDate(0, 1),
        purchase_price: h.buys[0]?.price ?? h.inst.startPrice,
        last_updated: new Date(`${TODAY}T08:00:00Z`).toISOString(),
      });
      for (const b of h.buys) {
        tradeRows.push({
          id: randomUUID(), investment_id: invId, user_id: USER,
          transaction_type: 'buy', quantity: b.qty, price: b.price,
          total_amount: b.total, date: b.date,
        });
        // The same purchase as an EVENT — what the valuation walks to know
        // what was held when. Without these the early years of the net-worth
        // curve would value today's whole position from its first purchase.
        eventRows.push({
          id: randomUUID(), user_id: USER, account_id: acct(key),
          symbol: h.inst.symbol, security_name: h.inst.name,
          event_date: b.date, kind: 'buy',
          quantity: b.qty, price: b.price, fees: 0, amount: b.total,
          currency: 'GBP', source: 'import',
        });
      }
      for (let q = 0; q < MONTHS; q += 3) {
        priceRows.push({
          user_id: USER, symbol: h.inst.symbol, price_date: monthDate(q, 27),
          price: priceAt(h, q), currency: 'GBP', source: 'manual',
        });
      }
      priceRows.push({
        user_id: USER, symbol: h.inst.symbol, price_date: TODAY,
        price, currency: 'GBP', source: 'manual',
      });
    }
  }
  for (const [table, rows] of [['investments', invRows], ['investment_transactions', tradeRows], ['investment_events', eventRows], ['investment_prices', priceRows]] as const) {
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await sb.from(table).insert(rows.slice(i, i + 200));
      if (error) fail(`${table} insert: ${error.message}`);
    }
    console.log(`${table}: ${rows.length}`);
  }
}

// Budgets — the screenshot's subjects, sized to the ledger's own spending.
{
  const budgets: Array<[string, string, number, string]> = [
    ['Food shopping', 'Food Shopping', 1600, 'monthly'],
    ['Dining out', 'Dining Out', 900, 'monthly'],
    ['Fuel', 'Fuel Costs', 260, 'monthly'],
    ['Coffee', 'Coffee Shops', 90, 'monthly'],
    // The two yearly ones were 15,000 and 1,200, about half what this household
    // spends on each in any recent year, so both read as overspent from the
    // spring onwards (measured 1 Dec 2026: holidays 22,000 to 38,000 a year
    // since 2021, gifts 2,700 to 4,300). A budget nobody could keep is not a
    // plan. These are ones the household mostly keeps and sometimes does not.
    ['Holidays', 'Family Holidays', 30000, 'yearly'],
    ['Gifts', 'Gifts', 4000, 'yearly'],
  ];
  const rows = budgets.map(([name, catName, amount, period]) => ({
    user_id: USER, name, amount, period,
    category: resolveCat(`CAT:${catName}`),
    category_id: resolveCat(`CAT:${catName}`),
    start_date: '2026-01-01', is_active: true, alert_threshold: 80,
  }));
  const { error } = await sb.from('budgets').insert(rows);
  if (error) fail(`budgets insert: ${error.message}`);
  console.log(`budgets: ${rows.length}`);
}

// Bank feeds: three healthy connections, their linked accounts and a recent
// sync trail — enough for the Bank Feeds page to photograph. The tokens are
// the string below; nothing here can call a bank.
{
  const connections = [
    { key: 'current', institution_id: 'demo-hsbc', name: 'HSBC' },
    { key: 'amex', institution_id: 'demo-amex', name: 'American Express' },
    { key: 'visa', institution_id: 'demo-barclaycard', name: 'Barclaycard' },
  ];
  for (const c of connections) {
    const connId = randomUUID();
    const { error } = await sb.from('bank_connections').insert({
      id: connId, user_id: USER, provider: 'truelayer',
      institution_id: c.institution_id, institution_name: c.name,
      access_token_encrypted: 'demo-showcase-not-a-token',
      status: 'connected',
      last_sync: new Date(`${TODAY}T06:30:00Z`).toISOString(),
      expires_at: new Date(`${daysFromToday(83)}T00:00:00Z`).toISOString(),
    });
    if (error) fail(`bank_connections (${c.name}): ${error.message}`);
    const { error: linkErr } = await sb.from('linked_accounts').insert({
      connection_id: connId, account_id: acct(c.key),
      external_account_id: `demo-${c.key}`, external_account_mask: '4471',
      external_account_name: ACCOUNTS.find(a => a.key === c.key)?.name,
    });
    if (linkErr) fail(`linked_accounts (${c.name}): ${linkErr.message}`);
    for (let d = 6; d >= 0; d -= 1) {
      const when = new Date(`${TODAY}T06:30:00Z`);
      when.setDate(when.getDate() - d);
      const { error: shErr } = await sb.from('sync_history').insert({
        connection_id: connId, sync_type: 'transactions', status: 'success',
        records_synced: d === 0 ? 6 : Math.floor(rand() * 4),
        created_at: when.toISOString(),
      });
      if (shErr) fail(`sync_history (${c.name}): ${shErr.message}`);
    }
  }
  console.log('bank feeds: 3 connections, linked, 7 days of sync history each');
}

console.log('\nDONE — sign in and photograph.');
