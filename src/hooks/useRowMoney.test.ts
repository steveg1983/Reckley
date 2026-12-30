import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Account } from '../types';
import type { FlowFactorResolver } from '../utils/incomeExpense';
import { toDecimal } from '../utils/decimal';
import { useRowMoney, useRowWorth } from './useRowMoney';

const account = (id: string, currency: string, isActive = true): Account => ({
  id, name: id, type: 'current', balance: 0, currency, isActive, lastUpdated: new Date(2026, 0, 1),
});
const open = [account('pounds', 'GBP'), account('dollars', 'USD')];
const all = [...open, account('closed-euros', 'EUR', false)];
const rates = vi.hoisted((): { convert: FlowFactorResolver | undefined } => ({ convert: undefined }));

vi.mock('../contexts/AppContextSupabase', () => ({ useApp: () => ({ accounts: open }) }));
vi.mock('./useHistoricalAccounts', () => ({ useHistoricalAccounts: () => all }));
vi.mock('./useFlowConvert', () => ({ useFlowConvert: () => rates.convert }));
vi.mock('./useAccountNames', () => ({
  useAccountCurrencies: () => (id: string) => all.find(a => a.id === id)?.currency,
}));
vi.mock('./useCurrencyDecimal', () => ({
  useCurrencyDecimal: () => ({
    displayCurrency: 'GBP',
    formatCurrency: (amount: number, currency = 'GBP') => `${currency} ${amount}`,
  }),
}));

describe('a payment in a list', () => {
  it('is in its own account’s currency, a closed one included', () => {
    const { result } = renderHook(() => useRowMoney());
    expect(result.current(40, 'pounds')).toBe('GBP 40');
    expect(result.current(40, 'dollars')).toBe('USD 40');
    expect(result.current(40, 'closed-euros')).toBe('EUR 40');
  });
});

describe('a payment in a total', () => {
  const date = new Date(2026, 5, 1);

  it('is converted at its own day, and is itself when it is already the reader’s money', () => {
    rates.convert = row => (row.accountId === 'pounds' ? null : toDecimal(0.8));
    const { result } = renderHook(() => useRowWorth());
    expect(result.current({ accountId: 'pounds', date, amount: -10 })?.toNumber()).toBe(-10);
    expect(result.current({ accountId: 'dollars', date, amount: -10 })?.toNumber()).toBe(-8);
    expect(result.current({ accountId: 'closed-euros', date, amount: -10 })?.toNumber()).toBe(-8);
  });

  it('is nothing at all with no rate, never the figure as it stands', () => {
    rates.convert = undefined;
    const { result } = renderHook(() => useRowWorth());
    expect(result.current({ accountId: 'dollars', date, amount: -10 })).toBeNull();
    expect(result.current({ accountId: 'pounds', date, amount: -10 })?.toNumber()).toBe(-10);
  });
});
