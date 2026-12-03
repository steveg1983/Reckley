import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { getRequiredEnv } from '../_lib/env.js';
import { captureServerError, withSentry } from '../_lib/sentry.js';
import { timingSafeStringEqual } from '../_lib/timing-safe.js';
import { forecastPushDeps, pushForecastWarnings } from '../_lib/forecast-push.js';

/**
 * The hourly look at whose forecast is due to cross a warning line: the
 * cron's HTTP skin over api/_lib/forecast-push.ts, on the pattern of
 * reminders.ts.
 *
 * Its own cron and not a fourth job in the quarter-hourly one, because it
 * reads whole registers: a forecast moves when the ledger does or the day
 * turns, and the hourly bank refresh (:07) is what moves the ledger while
 * nobody is looking. This runs at :22, after it.
 */
async function handler(req: VercelRequest, res: VercelResponse) {
  const authHeader = Array.isArray(req.headers.authorization)
    ? req.headers.authorization[0]
    : req.headers.authorization ?? '';
  const cronSecret = getRequiredEnv('CRON_SECRET');
  if (!timingSafeStringEqual(authHeader, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
  }

  const deps = forecastPushDeps(getServiceRoleSupabase());
  if (!deps) {
    // Inert until the APNs key is configured, as the reminders cron is.
    console.warn('[forecast-warnings] APNs is not configured, so no forecast pushes were sent');
    return res.status(200).json({ skipped: 'apns_not_configured' });
  }

  try {
    const forecasts = await pushForecastWarnings(deps);
    console.log('[forecast-warnings] forecasts checked', forecasts);
    return res.status(200).json({ forecasts });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error('[forecast-warnings] forecast push failed', { message });
    await captureServerError(error, { cron: 'forecast-warnings' });
    return res.status(500).json({ error: 'The forecast push failed', code: 'internal_error' });
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
