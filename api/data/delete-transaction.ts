import type { VercelRequest, VercelResponse } from '@vercel/node';
import { AuthError, requireAuth } from '../_lib/auth.js';
import { requirePlan } from '../_lib/plan.js';
import { setCorsHeaders } from '../_lib/cors.js';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { withSentry } from '../_lib/sentry.js';

interface ErrorResponse {
  error: string;
  code: string;
}

interface DeleteTransactionRequest {
  transactionId?: string;
  /** The app taking back a row it could not finish writing: no Trash entry. */
  forGood?: unknown;
}

interface DeleteTransactionResponse {
  success: true;
}

const createErrorResponse = (
  res: VercelResponse,
  status: number,
  error: string,
  code: string
) => {
  const payload: ErrorResponse = { error, code };
  return res.status(status).json(payload);
};

async function handler(req: VercelRequest, res: VercelResponse) {
  if (setCorsHeaders(req, res)) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return createErrorResponse(res, 405, 'Method not allowed', 'method_not_allowed');
  }

  try {
    const auth = await requireAuth(req);

    // READ-ONLY WITHOUT A PLAN (owner, 30 Nov 2026). This route writes with
    // the service role, which the database's own refusal does not see.
    await requirePlan(getServiceRoleSupabase(), auth.userId);
    const supabase = getServiceRoleSupabase();
    const body = (req.body ?? {}) as DeleteTransactionRequest;
    const transactionId = typeof body.transactionId === 'string' ? body.transactionId.trim() : '';
    if (!transactionId) {
      return createErrorResponse(res, 400, 'transactionId is required', 'invalid_request');
    }

    // Atomic RPC: deletes the transaction AND reverses the account balance in
    // a single database transaction — no partial-failure states, SQL numeric
    // math only. p_user_id scopes the delete to the Clerk-verified user
    // (required because the service role bypasses RLS).
    //
    // A delete by hand goes to the Trash for thirty days (the function does
    // that itself since 20261204090000). `forGood` is the app taking back a
    // row it wrote a moment ago and could not finish: no Trash entry. A
    // database that has not had that migration has no such function, and no
    // Trash either, so the ordinary delete there IS for good.
    const forGood = body.forGood === true;
    let { error } = forGood
      ? await supabase.rpc('delete_transaction_for_good', { p_id: transactionId, p_user_id: auth.userId })
      : await supabase.rpc('delete_transaction_atomic', { p_id: transactionId, p_user_id: auth.userId });
    if (forGood && error?.code === 'PGRST202') {
      ({ error } = await supabase.rpc('delete_transaction_atomic', {
        p_id: transactionId,
        p_user_id: auth.userId
      }));
    }

    if (error) {
      if (error.message?.includes('transaction_not_found')) {
        return createErrorResponse(res, 404, 'Transaction not found', 'not_found');
      }
      // Log internals server-side; never leak raw database errors to clients.
      console.error('[delete-transaction] RPC failed', {
        code: error.code,
        message: error.message
      });
      return createErrorResponse(res, 500, 'Failed to delete transaction', 'internal_error');
    }

    const response: DeleteTransactionResponse = { success: true };
    return res.status(200).json(response);
  } catch (error) {
    if (error instanceof AuthError) {
      return createErrorResponse(res, error.status, error.message, error.code);
    }
    console.error('[delete-transaction] Unexpected error', error);
    return createErrorResponse(res, 500, 'Unexpected error', 'internal_error');
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
