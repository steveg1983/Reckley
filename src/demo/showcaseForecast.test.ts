import { describe, it, expect } from 'vitest';
import { buildShowcaseLedger } from './showcaseLedger';
import { detectRecurring } from '../utils/recurringDetection';
import { recurringAnswerKey } from '../utils/suggestionDismissals';
import { addDays, selectExpectedItems, type ExpectedSourceTransaction } from '../utils/expectedItems';
import { compareText } from '../utils/localeFormat';

/**
 * THE DEMO'S FORECAST HAS ALL THREE KINDS OF REGULAR MONEY (owner, 2 Dec
 * 2026). With every pattern on Recurring Payments confirmed, the current
 * account's ninety days must hold the salary coming in, bills going out, and
 * the standing orders and card payments moving to the user's other accounts:
 * a line that only ever falls is the bug this guards.
 */

const TODAY = '2026-12-02';

const showcaseRows = (): ExpectedSourceTransaction[] => {
  let next = 0;
  const ledger = buildShowcaseLedger({ today: TODAY, newId: () => `id-${next++}` });
  const otherLeg = new Map<string, string>();
  for (const { out, into } of ledger.transferPairs) {
    otherLeg.set(out.id, into.id);
    otherLeg.set(into.id, out.id);
  }
  return ledger.transactions.map(t => ({
    id: t.id,
    accountId: t.account,
    description: t.description,
    amount: t.amount,
    date: t.date,
    type: t.type,
    category: t.category ?? undefined,
    linkedTransferId: otherLeg.get(t.id) ?? null,
  }));
};

describe('the showcase ledger, everything confirmed', () => {
  const rows = showcaseRows();
  const everyPattern = new Set(
    detectRecurring(rows, new Date(2026, 11, 2)).map(d => recurringAnswerKey(d.accountId, d.direction, d.payeeKey))
  );
  const { expected } = selectExpectedItems({
    transactions: rows, confirmedKeys: everyPattern, today: TODAY, until: addDays(TODAY, 90), accountId: 'current',
    compareLabels: compareText,
  });

  it('expects income, bills and transfers on the current account over ninety days', () => {
    const kinds = new Set(expected.map(item => `${item.kind}:${item.direction}`));
    expect(kinds).toEqual(new Set(['payment:in', 'payment:out', 'transfer:out']));
  });

  it('the transfers include fixed standing orders and card payments read "about" a median', () => {
    const transfers = expected.filter(item => item.kind === 'transfer');
    expect(transfers.some(item => !item.about)).toBe(true);
    expect(transfers.some(item => item.about)).toBe(true);
  });

  it('the salary arrives every month of the ninety days', () => {
    const income = expected.filter(item => item.kind === 'payment' && item.direction === 'in');
    const months = new Set(income.map(item => item.date.slice(0, 7)));
    expect(months.size).toBeGreaterThanOrEqual(3);
  });
});
