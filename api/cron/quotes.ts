import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { getRequiredEnv } from '../_lib/env.js';
import { captureServerError, withSentry } from '../_lib/sentry.js';
import { timingSafeStringEqual } from '../_lib/timing-safe.js';
import { lastKnownFundPrices } from '../_lib/fundPrice.js';
import { dedupeSymbols, fetchQuotes, isQuoteFailure } from '../_lib/quotes.js';

/**
 * Nightly close prices for every holding, from Microsoft Money's playbook:
 * one price a day, plus a manual "Update quotes" button for anyone who cannot
 * wait. No streaming, no websocket, no per-minute polling — a portfolio page
 * that re-priced every 30 seconds was never what the numbers deserved, and it
 * is not what the exchange publishes.
 *
 * Scheduled via vercel.json crons; protected by CRON_SECRET exactly like
 * api/cron/retention.ts.
 *
 * ── WHY IT USES THE SERVICE ROLE ────────────────────────────────────────────
 * There is no signed-in user at 04:20 UTC, so RLS has no identity to work with.
 * The write is nonetheless safe to run across every user's rows because a price
 * is PUBLIC MARKET DATA, identical for everyone holding the symbol: this
 * handler sets current_price/last_updated by SYMBOL, files the same price under
 * its day in investment_prices, and touches nothing else. It cannot move a
 * balance, a quantity, or a cost basis.
 *
 * ── A PRICE SET BY HAND STANDS ──────────────────────────────────────────────
 * Nobody pressed a button for this run, so it never replaces a person's own
 * price for the same day, nor puts an older price over a newer one.
 *
 * ── THE LATER RUNS (`?missed=1`) ────────────────────────────────────────────
 * Two later runs, still before Europe opens, ask again for whatever has no
 * price from yesterday or since. They catch a passing fault. They are no
 * remedy for Yahoo's refusals, which on 30 Dec 2026 met both runs in full.
 *
 * ── THE NORMALISATION IS THE SAME CODE ──────────────────────────────────────
 * It imports api/_lib/quotes.js, the module /api/quotes uses. Two copies of the
 * GBp→GBP rule is one copy too many: the day they disagree, half the prices in
 * the table are 100x out and nothing on screen says which half.
 */

/**
 * Symbols we will re-price in one run. Sized to finish inside the 60s
 * maxDuration this function is given in vercel.json (a Yahoo pass plus one
 * UPDATE per symbol), because a run that times out writes NOTHING for its tail
 * and reports nothing at all. Above the ceiling the run prices the first
 * MAX_SYMBOLS_PER_RUN and says `truncated: true` rather than pretending.
 */
const MAX_SYMBOLS_PER_RUN = 150;

/**
 * Holding rows read in one pass.
 *
 * Stated explicitly because PostgREST applies a default ceiling of its own
 * (1000) and applying it SILENTLY is how a symbol stops being priced without
 * anyone finding out. Naming the limit here means we can also detect hitting
 * it: a full page back is reported, so the ceiling becomes visible in the run's
 * output instead of being discovered by a stale price months later.
 */
const MAX_ROWS_PER_RUN = 5000;

/** Symbols per Yahoo pass, with a pause between passes — a polite crawl. */
const CHUNK_SIZE = 25;
const CHUNK_PAUSE_MS = 250;

/** One holding row as this job reads it. */
interface HeldRow {
  symbol: string;
  last_updated: string | null;
}

const isHeldRow = (row: { symbol?: unknown; last_updated?: unknown }): row is HeldRow =>
  typeof row.symbol === 'string' && (row.last_updated === null || typeof row.last_updated === 'string');

/** Holdings with no price from yesterday or since, in UTC as prices are stamped. */
const missedOnly = (rows: readonly HeldRow[], now: Date): HeldRow[] => {
  const yesterday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1);
  return rows.filter((row) => row.last_updated === null || Date.parse(row.last_updated) < yesterday);
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface QuotesCronResult {
  /** Distinct symbols this run attempted. */
  symbols: number;
  priced: number;
  failed: number;
  rowsUpdated: number;
  /** Prices filed under their day, one per person holding the symbol. */
  filed: number;
  /** True when there were more distinct symbols than MAX_SYMBOLS_PER_RUN. */
  truncated: boolean;
  /** True when the holdings read filled its page — there may be more rows. */
  rowsCapped: boolean;
}

async function handler(req: VercelRequest, res: VercelResponse) {
  const authHeader = Array.isArray(req.headers.authorization)
    ? req.headers.authorization[0]
    : req.headers.authorization ?? '';
  // getRequiredEnv throws when CRON_SECRET is unset, so an unconfigured deploy
  // rejects every request rather than accepting an empty secret.
  const cronSecret = getRequiredEnv('CRON_SECRET');
  if (!timingSafeStringEqual(authHeader, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
  }

  const supabase = getServiceRoleSupabase();

  const { data, error } = await supabase
    .from('investments')
    .select('symbol, last_updated, current_price')
    .limit(MAX_ROWS_PER_RUN);
  if (error) {
    console.error('[quotes-cron] Could not read holdings', { code: error.code, message: error.message });
    await captureServerError(new Error(`quotes cron read failed: ${error.message}`), {
      cron: 'quotes',
      code: error.code
    });
    return res.status(500).json({ error: 'Failed to read holdings', code: 'internal_error' });
  }

  const rows = data ?? [];
  const rowsCapped = rows.length >= MAX_ROWS_PER_RUN;
  if (rowsCapped) {
    console.warn('[quotes-cron] holdings read hit its row ceiling', { limit: MAX_ROWS_PER_RUN });
  }

  // ONE fetch per distinct symbol, not one per row: a fund held by fifty people
  // is fifty rows and exactly one quote.
  const held = rows.filter(isHeldRow);
  const wanted = req.query.missed === '1' ? missedOnly(held, new Date()) : held;
  const allSymbols = dedupeSymbols(wanted.map((row) => row.symbol));
  const lastKnown = lastKnownFundPrices(rows);
  const truncated = allSymbols.length > MAX_SYMBOLS_PER_RUN;
  const symbols = truncated ? allSymbols.slice(0, MAX_SYMBOLS_PER_RUN) : allSymbols;

  let priced = 0;
  let failed = 0;
  let rowsUpdated = 0;
  let filed = 0;

  for (let i = 0; i < symbols.length; i += CHUNK_SIZE) {
    const chunk = symbols.slice(i, i + CHUNK_SIZE);
    const results = await fetchQuotes(chunk, undefined, lastKnown);
    const history: Array<Record<string, string>> = [];

    for (const result of results) {
      if (isQuoteFailure(result)) {
        failed += 1;
        // Not an alert: a delisted ticker in someone's history fails every
        // night and is not a fault in this job. The count is the signal.
        console.warn('[quotes-cron] symbol failed', { symbol: result.symbol, error: result.error });
        continue;
      }
      priced += 1;
      const day = result.asOf.slice(0, 10);

      const { data: byHand, error: byHandError } = await supabase
        .from('investment_prices')
        .select('user_id')
        .eq('symbol', result.symbol)
        .eq('price_date', day)
        .eq('source', 'manual');
      if (byHandError) {
        // Not knowing is no licence to overwrite; the next run asks again.
        failed += 1;
        console.error('[quotes-cron] could not check for hand-set prices', {
          symbol: result.symbol,
          code: byHandError.code,
          message: byHandError.message
        });
        continue;
      }
      const setByHand = (byHand ?? []).map((row) => String(row.user_id));

      // Price and stamp only. A row's quantity, cost basis and account are the
      // user's data and are never touched here. `.select('id')` makes the
      // affected-row count observable — without it a run that matched nothing
      // (a renamed symbol, a mis-cased ticker) reports success.
      const update = supabase
        .from('investments')
        .update({
          current_price: result.price,
          last_updated: result.asOf,
          updated_at: new Date().toISOString()
        })
        .eq('symbol', result.symbol)
        .or(`last_updated.is.null,last_updated.lte."${result.asOf}"`);
      const { data: updated, error: updateError } = await (
        setByHand.length > 0 ? update.not('user_id', 'in', `(${setByHand.join(',')})`) : update
      ).select('id, user_id, currency');

      if (updateError) {
        failed += 1;
        console.error('[quotes-cron] price write failed', {
          symbol: result.symbol,
          code: updateError.code,
          message: updateError.message
        });
        continue;
      }
      rowsUpdated += updated?.length ?? 0;

      // One price per person per day, however many accounts hold the share. The
      // currency is the holding's own, as "Update quotes" files it.
      const people = new Map((updated ?? []).map((row) => [String(row.user_id), row.currency]));
      for (const [userId, currency] of people) {
        history.push({
          user_id: userId,
          symbol: result.symbol,
          price_date: day,
          price: result.price,
          currency: typeof currency === 'string' && currency.trim() !== '' ? currency : 'GBP',
          source: 'quote'
        });
      }
    }

    if (history.length > 0) {
      const { error: historyError } = await supabase
        .from('investment_prices')
        .upsert(history, { onConflict: 'user_id,symbol,price_date' });
      if (historyError) {
        // The holdings have their price, so nothing on screen looks wrong and
        // only this report says the day is missing from the history.
        console.error('[quotes-cron] price history write failed', {
          code: historyError.code,
          message: historyError.message
        });
        await captureServerError(new Error(`quotes cron history write failed: ${historyError.message}`), {
          cron: 'quotes',
          code: historyError.code
        });
      } else {
        filed += history.length;
      }
    }

    if (i + CHUNK_SIZE < symbols.length) {
      await sleep(CHUNK_PAUSE_MS);
    }
  }

  // A run where EVERY symbol failed is an outage (Yahoo down, shape changed),
  // not a data quirk, and is the one case worth waking someone for.
  if (symbols.length > 0 && priced === 0) {
    await captureServerError(
      new Error(`quotes cron priced 0 of ${symbols.length} symbols`),
      { cron: 'quotes', symbols: symbols.length }
    );
  }

  const result: QuotesCronResult = {
    symbols: symbols.length,
    priced,
    failed,
    rowsUpdated,
    filed,
    truncated,
    rowsCapped
  };
  console.log('[quotes-cron] Complete', result);
  return res.status(200).json(result);
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
