import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { getRequiredEnv } from '../_lib/env.js';
import { captureServerError, withSentry } from '../_lib/sentry.js';
import { timingSafeStringEqual } from '../_lib/timing-safe.js';
import { attachmentSweepDeps, sweepAttachments } from '../_lib/attachment-sweep.js';

/**
 * Hourly: remove from storage the file of every attachment that was deleted,
 * and clear uploads that were started and never finished. See
 * api/_lib/attachment-sweep.ts for why only the server does this.
 *
 * A failed run is loud (500, Sentry) and loses nothing: what it did not
 * reach is still queued for the next hour.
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
    const swept = await sweepAttachments(attachmentSweepDeps(getServiceRoleSupabase()));
    console.log('[attachment-sweep] swept', swept);
    return res.status(200).json({ swept });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    console.error('[attachment-sweep] sweep failed', { message });
    await captureServerError(error, { cron: 'attachment-sweep' });
    return res.status(500).json({ error: 'The attachment sweep failed', code: 'internal_error' });
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
