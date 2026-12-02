import { describe, expect, it } from 'vitest';
import { handleSupabaseError } from '../supabaseClient';
import { FUTURE_DATE_MESSAGE } from '../../../utils/futureDate';

/**
 * What a person reads when the database refuses a write by name.
 *
 * `date_after_today` is the backstop of 20261202120000: a transaction dated
 * after tomorrow (UK time). The app refuses such a date at the field first, so
 * this is the path where it did not, and the person is told the field's own
 * sentence rather than the database's wording (owner, 1 to 2 Dec 2026).
 */
describe('handleSupabaseError', () => {
  it('turns the database’s date_after_today refusal into the app’s sentence', () => {
    const refusal = {
      code: 'P0001',
      message: 'date_after_today: that date is after today, and a transaction records money that has moved. Nothing was saved.',
      details: 'Dated 2026-12-05; today in the UK is 2026-12-02.',
      hint: 'Choose today or an earlier day.',
    };
    expect(handleSupabaseError(refusal)).toBe(FUTURE_DATE_MESSAGE);
  });

  it('leaves every other message as the database wrote it', () => {
    const plan = 'plan_required: this account holds no plan, so its ledger can be read and exported but not changed. Nothing has been deleted.';
    expect(handleSupabaseError({ message: plan })).toBe(plan);
    expect(handleSupabaseError({ message: 'duplicate key value violates unique constraint' }))
      .toBe('duplicate key value violates unique constraint');
  });

  it('does not mistake a message that merely mentions the name for the refusal', () => {
    const mention = 'Could not save: the server said date_after_today';
    expect(handleSupabaseError({ message: mention })).toBe(mention);
  });
});
