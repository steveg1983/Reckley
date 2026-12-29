/**
 * What is expected, as stored: the cloud half (owner, 2 Dec 2026).
 *
 * Two tables (20261202180000): `expected_items`, the items made by hand, and
 * `expected_item_says`, the owner's say about one occurrence. Row security
 * keeps each person to their own rows and the plan guard refuses a write from
 * an account with no plan, aloud; this file holds no second copy of either.
 *
 * Every method THROWS on failure. A say that silently failed to save would
 * show the skipped payment back in the forecast tomorrow, which is the one
 * thing a person who pressed "Skip this one" must never see.
 */

import { supabase, handleSupabaseError } from './supabaseClient';
import { createScopedLogger } from '../../loggers/scopedLogger';
import {
  expectedItemColumns,
  expectedItemFromRow,
  expectedSayColumns,
  expectedSayFromRow,
} from '../expectedPlans/rows';
import type {
  ExpectedPlanItem,
  ExpectedPlanItemDraft,
  ExpectedSay,
  ExpectedSayKind,
  ExpectedSayTarget,
} from '../../types';

/**
 * Every column the row has, not a list: `counterpart_amount_minor` arrived
 * with 20261229120000, and naming it would fail the whole read on a database
 * that has not had it applied. The one reader takes what it knows.
 */
const ITEM_COLUMNS = '*';
const SAY_COLUMNS = '*';

const NOT_CONNECTED = 'Not connected, so this could not be saved.';

export class ExpectedPlansService {
  private static logger = createScopedLogger('ExpectedPlansService');

  private static client() {
    if (!supabase) throw new Error(NOT_CONNECTED);
    return supabase;
  }

  private static fail(what: string, error: { message: string; code?: string }): never {
    this.logger.error(what, error);
    throw new Error(handleSupabaseError(error));
  }

  static async listItems(userId: string): Promise<ExpectedPlanItem[]> {
    const { data, error } = await this.client()
      .from('expected_items')
      .select(ITEM_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) this.fail('Failed to load expected items', error);
    return (data ?? []).flatMap(row => {
      const item = expectedItemFromRow(row);
      return item ? [item] : [];
    });
  }

  static async createItem(userId: string, draft: ExpectedPlanItemDraft): Promise<ExpectedPlanItem> {
    const { data, error } = await this.client()
      .from('expected_items')
      .insert({ user_id: userId, ...expectedItemColumns(draft) })
      .select(ITEM_COLUMNS)
      .single();
    if (error) this.fail('Failed to save an expected item', error);
    const item = data ? expectedItemFromRow(data) : null;
    if (!item) throw new Error('The expected item was saved but could not be read back. Reload and check.');
    return item;
  }

  static async updateItem(userId: string, id: string, changes: Partial<ExpectedPlanItemDraft>): Promise<ExpectedPlanItem> {
    const { data, error } = await this.client()
      .from('expected_items')
      .update(expectedItemColumns(changes))
      .eq('id', id)
      .eq('user_id', userId)
      .select(ITEM_COLUMNS)
      .maybeSingle();
    if (error) this.fail('Failed to change an expected item', error);
    const item = data ? expectedItemFromRow(data) : null;
    if (!item) throw new Error('Expected item not found');
    return item;
  }

  /** Its says go with it: the says' foreign key cascades. */
  static async deleteItem(userId: string, id: string): Promise<void> {
    const { error } = await this.client()
      .from('expected_items')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) this.fail('Failed to delete an expected item', error);
  }

  static async listSays(userId: string): Promise<ExpectedSay[]> {
    const { data, error } = await this.client()
      .from('expected_item_says')
      .select(SAY_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) this.fail('Failed to load says about expected items', error);
    return (data ?? []).flatMap(row => {
      const say = expectedSayFromRow(row);
      return say ? [say] : [];
    });
  }

  /**
   * An upsert on the occurrence's own unique pair, so a second say replaces
   * the first and keeps its id: (owner, item, date) for a hand-made item, (owner,
   * account, pattern, date) for a pattern.
   */
  static async setSay(
    userId: string,
    target: ExpectedSayTarget,
    say: ExpectedSayKind,
    amountMinor: number | null,
    counterpartAmountMinor?: number | null
  ): Promise<ExpectedSay> {
    const { data, error } = await this.client()
      .from('expected_item_says')
      .upsert(
        { user_id: userId, ...expectedSayColumns(target, say, amountMinor, counterpartAmountMinor) },
        {
          onConflict: target.expectedItemId !== null
            ? 'user_id,expected_item_id,occurrence_date'
            : 'user_id,account_id,pattern_subject,occurrence_date',
        }
      )
      .select(SAY_COLUMNS)
      .single();
    if (error) this.fail('Failed to save a say about an expected item', error);
    const stored = data ? expectedSayFromRow(data) : null;
    if (!stored) throw new Error('The say was saved but could not be read back. Reload and check.');
    return stored;
  }

  static async clearSay(userId: string, id: string): Promise<void> {
    const { error } = await this.client()
      .from('expected_item_says')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) this.fail('Failed to withdraw a say about an expected item', error);
  }
}
