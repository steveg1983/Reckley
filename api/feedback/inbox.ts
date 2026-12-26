import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AuthError, requireAuth } from '../_lib/auth.js';
import { setCorsHeaders } from '../_lib/cors.js';
import {
  actOnInbox,
  countNew,
  inboxAccess,
  listInbox,
  NoSuchMessage,
  parseInboxAction
} from '../_lib/feedback-inbox.js';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { applyRateLimit } from '../_lib/rate-limit.js';
import { withSentry } from '../_lib/sentry.js';

/**
 * /api/feedback/inbox: the owner's reading of what people have sent.
 *
 *   GET            the messages, newest first, and a count by status.
 *   GET ?count=1   how many are new: what the Settings link shows.
 *   POST           { id, action }: mark one new, read or done, or delete it.
 *
 * ONE ACCOUNT MAY USE IT, the one FEEDBACK_OWNER_USER_ID names, checked here
 * against a verified session (`_lib/feedback-inbox.ts`). Every other account
 * is refused with 403 and is told nothing about the messages. The one thing
 * any signed-in account may learn is that it is not the owner: `?count=1`
 * answers `{ owner: false }` with a 200, so that the Settings page of an
 * ordinary account does not log a failed request each time it is opened.
 */
async function handler(req: VercelRequest, res: VercelResponse) {
  if (setCorsHeaders(req, res)) {
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed', code: 'method_not_allowed' });
  }

  if (await applyRateLimit(req, res, { name: 'feedback-inbox', limit: 120, windowMs: 60_000 })) {
    return;
  }

  try {
    const auth = await requireAuth(req);
    const countOnly = req.method === 'GET' && req.query.count === '1';
    const access = inboxAccess(auth.userId, countOnly);

    if (access === 'told-not-owner') {
      return res.status(200).json({ owner: false });
    }
    if (access !== 'allowed') {
      return res.status(403).json({ error: 'This page is not part of your account.', code: 'not_owner' });
    }

    const supabase = getServiceRoleSupabase();
    // What the owner reads here is other people's words and addresses.
    res.setHeader('Cache-Control', 'no-store');

    if (countOnly) {
      return res.status(200).json({ owner: true, new: await countNew(supabase) });
    }

    if (req.method === 'GET') {
      return res.status(200).json(await listInbox(supabase));
    }

    const parsed = parseInboxAction(req.body);
    // Compared, not negated: Vercel checks api/ without strict, where `!parsed.ok`
    // does not narrow the union.
    if (parsed.ok === false) {
      return res.status(400).json({ error: parsed.error, code: 'invalid_action' });
    }
    await actOnInbox(supabase, parsed.action, new Date());
    return res.status(200).json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    if (error instanceof NoSuchMessage) {
      return res.status(404).json({ error: error.message, code: 'no_such_message' });
    }
    console.error('[feedback-inbox] Failed', error);
    return res.status(500).json({ error: 'The inbox could not be read. Try again in a moment.', code: 'internal_error' });
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
