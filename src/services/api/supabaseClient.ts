import { createClient } from '@supabase/supabase-js';
import { createScopedLogger } from '../../loggers/scopedLogger';
import { getSupabaseAccessToken } from '../../lib/supabaseToken';
import { FUTURE_DATE_MESSAGE } from '../../utils/futureDate';

// Minimal schema typing. Tables stay loosely typed (full generated types are a
// future improvement) but the atomic RPCs are declared so calls type-check.
type LooseTable = {
  Row: Record<string, unknown>;
  Insert: Record<string, unknown>;
  Update: Record<string, unknown>;
  Relationships: [];
};

type Database = {
  public: {
    Tables: Record<string, LooseTable>;
    Views: Record<string, never>;
    Functions: {
      create_transaction_atomic: {
        Args: { p: Record<string, unknown> };
        Returns: Record<string, unknown>;
      };
      // p_user_id is REQUIRED on every RPC below that takes one, even where the
      // SQL gives it a NULL default. NULL there does not mean "me": it means
      // the statement names no owner at all and falls back to RLS alone, so the
      // defence-in-depth IDOR guard quietly disappears and a mis-routed id gets
      // one fewer chance to fail closed. Requiring it here means no call site
      // can drop it by accident. (archive_transactions_before and
      // unarchive_account already require it in SQL — only the type was loose.)
      update_transaction_atomic: {
        Args: { p_id: string; p: Record<string, unknown>; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      delete_transaction_atomic: {
        Args: { p_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // The app taking back a row it could not finish writing: no Trash entry
      // (20261204090000_trash_and_import_runs.sql).
      // An opening balance and the balance that holds it, moved together.
      set_opening_balance: {
        Args: { p_account_id: string; p_opening: number; p_user_id?: string };
        Returns: Record<string, unknown>;
      };
      delete_transaction_for_good: {
        Args: { p_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // Put one Trash entry back exactly as it was; the row as it now stands.
      restore_deleted_transaction: {
        Args: { p_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // Remove the chosen rows of one import into the Trash; how many went.
      undo_import_run: {
        Args: { p_run_id: string; p_user_id: string; p_ids: string[] };
        Returns: number;
      };
      set_transactions_cleared: {
        Args: { p_ids: string[]; p_cleared: boolean; p_user_id: string };
        Returns: number;
      };
      // Finish a reconciliation: commit this account's marked rows and record
      // the day and the ending balance they were settled against
      // (20260810200000_marking_is_not_reconciling.sql). p_ending_balance is a
      // RECORD of a figure a person confirmed, never an amount added to
      // anything — the function moves no money. Balance-neutral by
      // construction, which is why it is not one of the atomic-balance RPCs.
      finalize_reconciliation: {
        Args: {
          p_user_id: string;
          p_account_id: string;
          p_ending_balance: number;
          p_reconciled_on: string;
        };
        Returns: Record<string, unknown>;
      };
      apply_category_to_uncategorized: {
        Args: { p_ids: string[]; p_category: string; p_user_id: string };
        Returns: number;
      };
      // The fan-out's own verb (20260911100000): the same fill-blanks spread
      // written as a GUESS — category_confirmed false, needs_review true — so
      // rows the app extrapolated onto stay in To Review until their owner
      // answers for each one.
      suggest_category_to_uncategorized: {
        Args: { p_ids: string[]; p_category: string; p_user_id: string };
        Returns: number;
      };
      // Agree with the app's suggested category. Takes no category on purpose:
      // it only flips category_confirmed (and clears needs_review, because
      // answering the question a row was asking IS reviewing that row), so it
      // cannot move a category or a balance however it is called
      // (20260808100000_category_provenance.sql, widened by
      // 20260810090000_imported_rows_arrive_new.sql).
      confirm_transaction_categories: {
        Args: { p_ids: string[]; p_user_id: string };
        Returns: number;
      };
      set_transaction_splits: {
        Args: {
          p_transaction_id: string;
          p_splits: { category: string; amount: number; memo?: string }[];
          p_expected_amount: number | null;
          p_user_id: string;
        };
        Returns: Record<string, unknown>;
      };
      // The split writer that understands TRANSFER LEGS. Two fields the plain
      // set_transaction_splits payload has no use for: `id` names the stored
      // line an element replaces (so lines are matched, not wholesale
      // replaced), and `transfer_account_id` makes a line one leg of a
      // transfer — spelled the database's way, because that is how it reads
      // back out of the audit log.
      set_transaction_splits_with_legs: {
        Args: {
          p_transaction_id: string;
          p_splits: {
            category: string;
            amount: number;
            memo?: string;
            id?: string;
            transfer_account_id?: string;
          }[];
          p_expected_amount: number | null;
          p_user_id: string;
        };
        Returns: Record<string, unknown>;
      };
      link_transfer_pair: {
        Args: { p_id_a: string; p_id_b: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // The split-line counterpart of link_transfer_pair: pairs an existing
      // split LINE with an existing transaction (amounts opposite between the
      // LINE and the row, never the parent). Declared here because the
      // database has it; the transfer-matching sweep is its caller.
      link_split_line_transfer: {
        Args: { p_split_id: string; p_transaction_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      create_transfer_counterpart: {
        Args: { p_id: string; p_target_account_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // Point an existing linked transfer at a different account (20260810140000).
      // p_disposition is the fate of the counterpart being displaced —
      // 'move' | 'release' | 'delete'; the function refuses anything else by
      // name rather than defaulting, because guessing here moves money.
      repoint_transfer: {
        Args: {
          p_id: string;
          p_target_account_id: string;
          p_disposition: string;
          p_user_id: string;
        };
        Returns: Record<string, unknown>;
      };
      clear_transfer_links: {
        Args: { p_ids: string[]; p_user_id: string };
        Returns: number;
      };
      set_transactions_archived: {
        Args: { p_ids: string[]; p_archived: boolean; p_user_id: string };
        Returns: number;
      };
      repair_claimed_transfer: {
        Args: {
          p_stranded_id: string;
          p_counterpart_id: string;
          p_partner_id: string;
          p_adjustment_category_id: string;
          p_user_id: string;
        };
        Returns: Record<string, unknown>;
      };
      delete_unused_categories: {
        Args: { p_ids: string[]; p_user_id: string };
        Returns: number;
      };
      merge_categories: {
        Args: { p_source_id: string; p_target_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      merge_category_group: {
        Args: { p_source_id: string; p_target_id: string; p_plan: Record<string, unknown>; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      migrate_categories_atomic: {
        Args: { p_user_id: string; p_categories: Record<string, unknown>[] };
        Returns: Record<string, unknown>[];
      };
      archive_transactions_before: {
        Args: { p_account_id: string; p_cutoff: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      unarchive_account: {
        Args: { p_account_id: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // No arguments by design: the function reads the caller's identity from
      // the JWT. numeric/bigint columns can arrive as strings, so the rows stay
      // loosely typed and are narrowed at the call site.
      account_balances: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>[];
      };
      // ── Backup and restore (20260807083000) ──────────────────────────────
      // p_rows is deliberately Record<string, unknown>[]: the restore takes
      // WHOLE database rows and hands them to jsonb_populate_recordset against
      // the table's own rowtype. Naming columns here would be a promise to keep
      // a hand-written list correct forever, and a backup that silently drops a
      // column is worse than one that fails.
      user_financial_data_is_empty: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      wipe_user_financial_data: {
        Args: { p_confirm: string; p_user_id: string };
        Returns: Record<string, unknown>;
      };
      // RETURNS bigint. PostgREST sends that as a JSON number, but the call
      // site narrows a string too rather than trusting the wire format on the
      // one operation whose row counts are the only receipt the user gets.
      // Marks the caller's attachment as uploaded once its file is in storage
      // (20261203180000_attachments.sql). Returns the moment it was confirmed.
      confirm_attachment: {
        Args: { p_id: string };
        Returns: string;
      };
      restore_user_chunk: {
        Args: { p_entity: string; p_rows: Record<string, unknown>[]; p_user_id: string };
        Returns: number | string;
      };
      finalize_user_restore: {
        Args: { p_links: Record<string, unknown>; p_user_id: string };
        Returns: Record<string, unknown>;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

// Get environment variables
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabaseLogger = createScopedLogger('SupabaseClient');

if (!supabaseUrl || !supabaseAnonKey) {
  supabaseLogger.warn?.('Supabase credentials not configured. Using localStorage fallback.');
}

// Clerk is the auth provider (Supabase third-party auth). Every request carries
// the Clerk session JWT via accessToken so RLS policies can identify the user.
// With accessToken set, supabase.auth.* methods must NOT be called.
export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      accessToken: getSupabaseAccessToken,
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

// Check if Supabase is configured
export const isSupabaseConfigured = (): boolean => {
  return supabase !== null;
};

/**
 * Refusals the database raises by name, and what a person is told instead of
 * the database's own wording.
 *
 * `date_after_today` is the backstop trigger of 20261202120000: the app has
 * already refused the date at the field, so reaching it means a path the app's
 * rule did not cover, and the person is told the same sentence the field would
 * have said (owner, 1 to 2 Dec 2026). `plan_required` needs no entry: its
 * message is already written for a person.
 */
const NAMED_DATABASE_REFUSALS: ReadonlyMap<string, string> = new Map([
  ['date_after_today', FUTURE_DATE_MESSAGE],
]);

// Helper to handle Supabase errors
export const handleSupabaseError = (error: unknown): string => {
  const err = error as { message?: string; details?: string; hint?: string };
  if (typeof err?.message === 'string') {
    // A named refusal reads `name: sentence`; the name is everything before
    // the first colon.
    const name = err.message.split(':', 1)[0].trim();
    return NAMED_DATABASE_REFUSALS.get(name) ?? err.message;
  }
  if (typeof err?.details === 'string') {
    return err.details;
  }
  if (typeof err?.hint === 'string') {
    return err.hint;
  }
  return 'An unexpected error occurred';
};
