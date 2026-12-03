import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { getRequiredEnv } from '../_lib/env.js';
import { captureServerError, withSentry } from '../_lib/sentry.js';
import { timingSafeStringEqual } from '../_lib/timing-safe.js';
import { attachmentSweepDeps, sweepAttachments } from '../_lib/attachment-sweep.js';

/**
 * Daily: empty the Trash of everything older than thirty days.
 *
 * Owner's ruling, 3 Dec 2026: a transaction deleted by hand is kept for
 * thirty days and then removed for good. The rule itself is in the database
 * (`purge_expired_trash`, 20261204090000_trash_and_import_runs.sql), for
 * every account at once; this only calls it on a schedule.
 *
 * An entry's attached files go with it: their rows cascade away and their
 * names are queued, so the storage sweep is run straight afterwards and the
 * files do not wait for the next hourly one.
 *
 * A failed run is loud (500, Sentry) and loses nothing: what is past thirty
 * days today is still past thirty days tomorrow.
 */
async function handler(req: VercelRequest, res: VercelResponse) {
  const authHeader = Array.isArray(req.headers.authorization)
    ? req.headers.authorization[0]
    : req.headers.authorization ?? '';
  const cronSecret = getRequiredEnv('CRON_SECRET');
  if (!timingSafeStringEqual(authHeader, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ error: 'Unauthorized', code: 'unauthorized' });
  }

  try {
    const supabase = getServiceRoleSupabase();
    const { data, error } = await supabase.rpc('purge_expired_trash');
    if (error) {
      throw new Error(`the Trash could not be emptied: ${error.message}`);
    }
    const emptied = typeof data === 'number' ? data : 0;
    const swept = await sweepAttachments(attachmentSweepDeps(supabase));
    console.log('[trash] emptied', { emptied, swept });
    return res.status(200).json({ emptied, swept });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error('[trash] run failed', { message });
    await captureServerError(error, { cron: 'trash' });
    return res.status(500).json({ error: 'The Trash run failed', code: 'internal_error' });
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
