import type { VercelRequest, VercelResponse } from '@vercel/node';
import type {
  ExchangeTokenRequest,
  ExchangeTokenResponse
} from '../../src/types/banking-api.js';
import { AuthError, requireAuth } from '../_lib/auth.js';
import { requirePro } from '../_lib/plan.js';
import { setCorsHeaders } from '../_lib/cors.js';
import { createErrorResponse } from '../_lib/http-error.js';
import { applyRateLimit } from '../_lib/rate-limit.js';
import { encryptSecret } from '../_lib/encryption.js';
import { getServiceRoleSupabase } from '../_lib/supabase.js';
import { decodeStateToken } from '../_lib/state.js';
import { exchangeCodeForToken, fetchAccounts, fetchCards } from '../_lib/truelayer.js';
import type { TrueLayerAccount, TrueLayerCard } from '../_lib/truelayer.js';
import { withSentry } from '../_lib/sentry.js';

interface ProviderMetadata {
  id: string;
  name: string;
  logo?: string;
}

const getProviderMetadata = (
  sources: Array<{
    provider?: {
      provider_id: string;
      display_name: string;
      logo_uri?: string;
    };
  }>
): ProviderMetadata | null => {
  const provider = sources.find((source) => source.provider)?.provider;
  if (provider) {
    return {
      id: provider.provider_id,
      name: provider.display_name,
      logo: provider.logo_uri
    };
  }
  return null;
};

async function handler(req: VercelRequest, res: VercelResponse) {
  if (setCorsHeaders(req, res)) {
    return;
  }

  if (await applyRateLimit(req, res, { name: 'exchange-token', limit: 10, windowMs: 60_000 })) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return createErrorResponse(res, 405, 'Method not allowed', 'method_not_allowed');
  }

  try {
    const auth = await requireAuth(req);
    // BANK FEEDS ARE PRO (owner, 29 Nov 2026). Asked before any bank is
    // spoken to, so an account without Pro costs the provider nothing.
    await requirePro(getServiceRoleSupabase(), auth.userId, 'Bank feeds');
    const supabase = getServiceRoleSupabase();
    const body = req.body as ExchangeTokenRequest | undefined;
    if (!body || typeof body.code !== 'string' || typeof body.state !== 'string') {
      return createErrorResponse(res, 400, 'code and state are required', 'invalid_request');
    }

    const statePayload = decodeStateToken(body.state);
    if (!statePayload) {
      return createErrorResponse(res, 400, 'This connection took too long to finish, so the bank has to be asked again. Start again from Open Banking.', 'invalid_state');
    }

    if (statePayload.userId !== auth.userId) {
      return createErrorResponse(res, 403, 'This connection was started from a different Reckley account. Sign in with that one, or start again from Open Banking.', 'invalid_state');
    }

    const userId = auth.userId;
    const { access_token: accessToken, refresh_token: refreshToken } = await exchangeCodeForToken(body.code);

    const encryptedAccess = encryptSecret(accessToken);
    const encryptedRefresh = refreshToken ? encryptSecret(refreshToken) : null;

    let accountsCount = 0;
    let providerMetadata: ProviderMetadata = {
      id: `truelayer-${statePayload.nonce}`,
      name: 'Unknown institution'
    };

    // Cards (e.g. Amex) live on a separate TrueLayer surface, and cards-only
    // providers reject the bank-accounts endpoint entirely — so fetch each
    // surface independently and let either one identify the institution.
    let accounts: TrueLayerAccount[] = [];
    let cards: TrueLayerCard[] = [];
    try {
      accounts = await fetchAccounts(accessToken);
    } catch (accountError) {
      console.warn('Failed to fetch account details from TrueLayer', accountError);
    }
    try {
      cards = await fetchCards(accessToken);
    } catch (cardError) {
      console.warn('Failed to fetch card details from TrueLayer', cardError);
    }

    accountsCount = accounts.length + cards.length;
    providerMetadata = getProviderMetadata([...accounts, ...cards]) ?? providerMetadata;

    const nowIso = new Date().toISOString();
    const connectionPayload = {
      user_id: userId,
      provider: 'truelayer',
      institution_id: providerMetadata.id,
      institution_name: providerMetadata.name,
      institution_logo: providerMetadata.logo ?? null,
      access_token_encrypted: encryptedAccess,
      refresh_token_encrypted: encryptedRefresh,
      status: 'connected',
      last_sync: null,
      expires_at: null,
      error: null,
      created_at: nowIso,
      updated_at: nowIso,
      item_id: null,
      token_last_refreshed: nowIso,
      refresh_attempts: 0,
      needs_reauth: false
    };

    let connectionId: string | null = null;

    const insertResult = await supabase
      .from('bank_connections')
      .insert(connectionPayload)
      .select('id')
      .single();

    if (insertResult.error) {
      if (insertResult.error.code === '23505') {
        const updatePayload = {
          access_token_encrypted: encryptedAccess,
          refresh_token_encrypted: encryptedRefresh,
          institution_name: providerMetadata.name,
          institution_logo: providerMetadata.logo ?? null,
          status: 'connected',
          error: null,
          updated_at: nowIso,
          token_last_refreshed: nowIso,
          refresh_attempts: 0,
          needs_reauth: false
        };
        const updateResult = await supabase
          .from('bank_connections')
          .update(updatePayload)
          .eq('user_id', userId)
          .eq('institution_id', providerMetadata.id)
          .eq('provider', 'truelayer')
          .select('id')
          .single();
        if (updateResult.error || !updateResult.data) {
          return createErrorResponse(res, 500, 'Failed to update existing connection', 'internal_error', updateResult.error);
        }
        connectionId = updateResult.data.id;
      } else {
        return createErrorResponse(res, 500, 'Failed to store connection', 'internal_error', insertResult.error);
      }
    } else {
      connectionId = insertResult.data?.id ?? null;
    }

    if (!connectionId) {
      return createErrorResponse(res, 500, 'Unable to determine connection ID', 'internal_error');
    }

    const response: ExchangeTokenResponse = {
      success: true,
      connectionId,
      institutionId: providerMetadata.id,
      institutionName: providerMetadata.name,
      institutionLogo: providerMetadata.logo,
      accountsCount
    };

    return res.status(200).json(response);
  } catch (error) {
    if (error instanceof AuthError) {
      return createErrorResponse(res, error.status, error.message, error.code);
    }
    console.error('exchange-token error', error);
    return createErrorResponse(res, 500, 'Unexpected error', 'internal_error');
  }
}

// Safety net: report any unhandled throw to Sentry (no-op without SENTRY_DSN).
export default withSentry(handler);
