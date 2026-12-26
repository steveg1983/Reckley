import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AuthError, requireAuth } from '../_lib/auth.js';
import { setCorsHeaders } from '../_lib/cors.js';
import { FEEDBACK_AGENT_MAX, parseFeedback } from '../_lib/feedback.js';
import { feedbackNote, feedbackOwnerId } from '../_lib/feedback-inbox.js';
import { notifyUser, pushDeps } from '../_lib/push.js';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { applyRateLimit } from '../_lib/rate-limit.js';
import { withSentry } from '../_lib/sentry.js';

/**
 * POST /api/feedback/submit: one message from a person to the owner.
 *
 * OPEN TO SOMEBODY WHO IS NOT SIGNED IN, on purpose (owner, 1 Dec 2026): the
 * public demo and the public pages offer it. That makes it the one endpoint a
 * stranger can write through, so:
 *
 *  - it is rate limited by address before anything else is read;
 *  - what it accepts is bounded in `_lib/feedback.ts`, and again by the
 *    table's own constraints;
 *  - it writes one row to one table that only the owner's inbox reads back
 *    (`inbox.ts`, one account, checked on the server), so a message can never
 *    be shown to another visitor;
 *  - it stores no IP address.
 *
 * A SIGN-IN IS USED WHEN THERE IS ONE, AND NEVER REQUIRED. A token that
 * verifies ties the message to its account, so the owner can see whose ledger
 * a fault report is about. A token that does not verify is not a reason to
 * refuse a message: it is filed as nobody's.
 *
 * THE OWNER'S PHONE IS TOLD (owner, 1 Dec 2026), once the message is saved.
 * The push says that a message arrived and carries none of it. It is waited
 * for, because a function that has answered may be stopped before the push
 * leaves; and it can never fail the message, which is already in the table
 * and is counted on the inbox page whether or not a phone heard about it.
 */

/** Push "new feedback" to the owner's phones. Never throws. */
const tellTheOwner = async (senderId: string | null): Promise<void> => {
  try {
    const owner = feedbackOwnerId();
    // No owner configured, or the owner writing to himself.
    if (owner === null || senderId === owner) return;
    const push = pushDeps(getServiceRoleSupabase());
    if (!push) return;
    await notifyUser(push, owner, feedbackNote());
  } catch (error) {
    console.error('[feedback] The owner could not be told', {
      message: error instanceof Error ? error.message : String(error)
    });
  }
};

async function handler(req: VercelRequest, res: VercelResponse) {
  if (setCorsHeaders(req, res)) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed', code: 'method_not_allowed' });
  }

  if (await applyRateLimit(req, res, { name: 'feedback', limit: 5, windowMs: 600_000 })) {
    return;
  }

  const parsed = parseFeedback(req.body);
  // Compared, not negated: Vercel checks api/ without strict, where `!parsed.ok`
  // does not narrow the union.
  if (parsed.ok === false) {
    return res.status(400).json({ error: parsed.error, code: parsed.code });
  }

  try {
    let userId: string | null = null;
    if (req.headers.authorization) {
      try {
        userId = (await requireAuth(req)).userId;
      } catch (error) {
        if (!(error instanceof AuthError)) throw error;
      }
    }

    const agent = req.headers['user-agent'];
    const { error } = await getServiceRoleSupabase()
      .from('feedback')
      .insert({
        user_id: userId,
        message: parsed.draft.message,
        page: parsed.draft.page,
        contact: parsed.draft.contact,
        app_version: parsed.draft.appVersion,
        user_agent: typeof agent === 'string' ? agent.slice(0, FEEDBACK_AGENT_MAX) : null
      });

    if (error) {
      console.error('[feedback] Insert failed', { code: error.code, message: error.message });
      return res.status(500).json({ error: 'Your message could not be saved. Try again in a moment.', code: 'internal_error' });
    }

    await tellTheOwner(userId);
    return res.status(201).json({ success: true });
  } catch (error) {
    console.error('[feedback] Failed', error);
    return res.status(500).json({ error: 'Your message could not be saved. Try again in a moment.', code: 'internal_error' });
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
