import { describe, it, expect, vi } from 'vitest';
import {
  forecastNote,
  pushForecastWarnings,
  type ForecastLedger,
  type ForecastPushDeps,
  type ForecastWatchedAccount,
} from '../../../api/_lib/forecast-push';
import { ledgerRowFrom } from '../../../api/_lib/forecast-ledger';
import { BANK_AUTO_SYNC_PREFS_KEY } from '../../../api/_lib/reminder-push';
import { DEVICE_TIME_ZONE_KEY, PHONE_NOTIFICATION_PREFS_KEY } from '../../../src/services/push/prefs';
import { forecastWarningDay } from '../../../src/utils/forecastWarning';
import { compareText } from '../../../src/utils/localeFormat';
import type { ExpectedSourceTransaction } from '../../../src/utils/expectedItems';
import type { ExpectedPlanItem } from '../../../src/types';
import type { PushNote } from '../../../api/_lib/push';

/**
 * "AN ACCOUNT IS FORECAST TO GO PAST THE LINE YOU SET": once per predicted
 * crossing, a day and never an amount, only for people who asked and are in
 * cloud mode, and by the Dashboard's own rule. Every figure invented.
 */

// 09:30 in London on 2 Dec 2026.
const NOW = new Date('2026-12-02T09:30:00Z');
const TODAY = '2026-12-02';

type Account = Omit<ForecastWatchedAccount, 'userId'>;

interface UserSetup {
  lowBalances?: boolean;
  feedMode?: string;
  timeZone?: string;
  accounts?: Account[];
  /** null: the ledger could not be read whole. */
  ledger?: Partial<ForecastLedger> | null;
}

const current = (over: Partial<Account> = {}): Account => ({
  id: 'acc-current',
  name: 'Synthetic Current',
  type: 'current',
  openingBalance: 1000,
  lowBalanceAlertEnabled: true,
  lowBalanceThreshold: 500,
  ...over,
});

const bill = (id: string, firstDate: string, pounds: number, accountId = 'acc-current'): ExpectedPlanItem => ({
  id, accountId, counterpartAccountId: null, description: `Bill ${id}`, amountMinor: pounds * 100,
  direction: 'out', categoryId: null, firstDate, repeats: 'none', endsOn: null,
});

const spend = (id: string, date: string, amount: number, accountId = 'acc-current'): ExpectedSourceTransaction => ({
  id, accountId, description: `Shop ${id}`, amount, date, type: 'expense',
});

function harness(users: Record<string, UserSetup>, initialMarks: string[] = []) {
  const marks = new Set(initialMarks);
  const markedDays = new Map<string, string>();
  const pushed: Array<{ userId: string; note: PushNote }> = [];
  const deps: ForecastPushDeps = {
    now: () => NOW,
    usersWithDevices: vi.fn(async () => Object.keys(users)),
    loadPreferences: vi.fn(async (ids: readonly string[]) => {
      const map = new Map<string, Record<string, string>>();
      for (const id of ids) {
        map.set(id, {
          [PHONE_NOTIFICATION_PREFS_KEY]: JSON.stringify({ lowBalances: users[id].lowBalances ?? true }),
          [BANK_AUTO_SYNC_PREFS_KEY]: JSON.stringify({ mode: users[id].feedMode ?? 'cloud', dailyTime: '08:00' }),
          ...(users[id].timeZone ? { [DEVICE_TIME_ZONE_KEY]: users[id].timeZone } : {}),
        });
      }
      return map;
    }),
    loadWatchedAccounts: vi.fn(async (ids: readonly string[]) =>
      ids.flatMap(userId => (users[userId].accounts ?? []).map(account => ({ ...account, userId })))
    ),
    loadLedger: vi.fn(async (userId: string) => {
      const ledger = users[userId].ledger;
      if (ledger === null) return null;
      return {
        transactions: [], confirmedKeys: new Set<string>(), handMade: [], says: [], pendingTotals: new Map<string, number>(),
        ...ledger,
      };
    }),
    loadMarks: vi.fn(async () => new Set(marks)),
    mark: vi.fn(async (account: ForecastWatchedAccount, crossingDay: string) => {
      marks.add(account.id);
      markedDays.set(account.id, crossingDay);
    }),
    unmark: vi.fn(async (ids: readonly string[]) => {
      for (const id of ids) marks.delete(id);
    }),
    notify: vi.fn(async (userId: string, note: PushNote) => {
      pushed.push({ userId, note });
      return { devices: 1, sent: 1, retired: 0, failed: 0 };
    }),
  };
  return { deps, pushed, marks, markedDays };
}

describe('pushForecastWarnings', () => {
  it('announces a forecast that crosses the line, names the day, and marks the account', async () => {
    const { deps, pushed, marks, markedDays } = harness({
      u1: { accounts: [current()], ledger: { handMade: [bill('a', '2026-12-14', 600)] } },
    });
    const summary = await pushForecastWarnings(deps);

    expect(summary).toMatchObject({ users: 1, crossing: 1, pushed: 1, sent: 1, rearmed: 0 });
    expect(pushed).toEqual([{
      userId: 'u1',
      note: {
        title: 'Forecast to go below your warning',
        body: 'Synthetic Current is forecast to go below the level you set on 14 December.',
        url: '/forecast?tab=forecast&account=acc-current',
        collapseId: 'forecast-warning-acc-current',
        threadId: 'forecast-warning',
      },
    }]);
    expect(marks.has('acc-current')).toBe(true);
    expect(markedDays.get('acc-current')).toBe('2026-12-14');
  });

  it('names the day the Dashboard names: the same rule, whatever order labels are put in', async () => {
    const ledger = {
      transactions: [spend('t1', '2026-11-20', -200)],
      handMade: [bill('b', '2026-12-09', 150), bill('a', '2026-12-09', 100), bill('c', '2026-12-21', 100)],
    };
    const account = current();
    const { deps, markedDays } = harness({ u1: { accounts: [account], ledger } });
    await pushForecastWarnings(deps);

    const dashboard = forecastWarningDay({
      account, transactions: ledger.transactions, confirmedKeys: new Set(), handMade: ledger.handMade, says: [],
      pendingTotal: null, today: TODAY, compareLabels: compareText,
    });
    expect(dashboard).toBe('2026-12-21');
    expect(markedDays.get('acc-current')).toBe(dashboard);
  });

  it('says it ONCE: a crossing already announced is not announced again, even when its day moves', async () => {
    const { deps, pushed, marks } = harness(
      { u1: { accounts: [current()], ledger: { handMade: [bill('a', '2026-12-10', 600)] } } },
      ['acc-current']
    );
    const summary = await pushForecastWarnings(deps);
    expect(summary).toMatchObject({ crossing: 1, pushed: 0, rearmed: 0 });
    expect(pushed).toEqual([]);
    expect(marks.has('acc-current')).toBe(true);
  });

  it('re-arms when the forecast no longer crosses, so the next prediction is announced', async () => {
    const users: Record<string, UserSetup> = { u1: { accounts: [current()], ledger: { handMade: [] } } };
    const { deps, pushed, marks } = harness(users, ['acc-current']);
    expect(await pushForecastWarnings(deps)).toMatchObject({ crossing: 0, pushed: 0, rearmed: 1 });
    expect(marks.size).toBe(0);

    users.u1.ledger = { handMade: [bill('a', '2026-12-14', 600)] };
    expect(await pushForecastWarnings(deps)).toMatchObject({ crossing: 1, pushed: 1 });
    expect(pushed).toHaveLength(1);
  });

  it('leaves an account that is past its line for real to the low-balance push, and re-arms', async () => {
    const { deps, pushed, marks } = harness({
      u1: {
        accounts: [current()],
        ledger: { transactions: [spend('t1', '2026-11-30', -600)], handMade: [bill('a', '2026-12-14', 100)] },
      },
    }, ['acc-current']);
    const summary = await pushForecastWarnings(deps);
    expect(summary).toMatchObject({ crossing: 0, pushed: 0, rearmed: 1 });
    expect(pushed).toEqual([]);
    expect(marks.size).toBe(0);
  });

  it('a forecast landing exactly ON the line is not past it', async () => {
    const { deps, pushed } = harness({
      u1: { accounts: [current()], ledger: { handMade: [bill('a', '2026-12-14', 500)] } },
    });
    expect(await pushForecastWarnings(deps)).toMatchObject({ crossing: 0, pushed: 0 });
    expect(pushed).toEqual([]);
  });

  it('counts the bank\'s pending items, and says "today" for a crossing on today', async () => {
    const { deps, pushed } = harness({
      u1: {
        accounts: [current()],
        ledger: { handMade: [bill('a', '2026-12-20', 10)], pendingTotals: new Map([['acc-current', -600]]) },
      },
    });
    await pushForecastWarnings(deps);
    expect(pushed[0].note.body).toBe('Synthetic Current is forecast to go below the level you set today.');
  });

  it('words a card as spending going past the level', async () => {
    const card = current({ id: 'acc-card', name: 'Synthetic Card', type: 'credit', openingBalance: 0, lowBalanceThreshold: 500 });
    const { deps, pushed } = harness({
      u1: { accounts: [card], ledger: { handMade: [bill('a', '2026-12-14', 600, 'acc-card')] } },
    });
    await pushForecastWarnings(deps);
    expect(pushed[0].note).toMatchObject({
      title: 'Card forecast to go past your warning',
      body: 'Spending on Synthetic Card is forecast to go past the level you set on 14 December.',
    });
  });

  it('never carries an amount', async () => {
    const { deps, pushed } = harness({
      u1: { accounts: [current()], ledger: { handMade: [bill('a', '2026-12-14', 600)] } },
    });
    await pushForecastWarnings(deps);
    const words = `${pushed[0].note.title} ${pushed[0].note.body}`;
    expect(words).not.toMatch(/£|\$|€|\d{3,}/);
  });

  it('is only for people who switched Low balances on', async () => {
    const { deps, pushed } = harness({
      u1: { lowBalances: false, accounts: [current()], ledger: { handMade: [bill('a', '2026-12-14', 600)] } },
    });
    expect(await pushForecastWarnings(deps)).toMatchObject({ users: 0, pushed: 0 });
    expect(pushed).toEqual([]);
    expect(deps.loadLedger).not.toHaveBeenCalled();
  });

  it('is only for cloud mode, and counts who was passed over', async () => {
    const { deps, pushed } = harness({
      u1: { feedMode: 'daily', accounts: [current()], ledger: { handMade: [bill('a', '2026-12-14', 600)] } },
    });
    expect(await pushForecastWarnings(deps)).toMatchObject({ users: 0, notCloud: 1, pushed: 0 });
    expect(pushed).toEqual([]);
  });

  it('never forecasts from a ledger that could not be read whole, and keeps that person\'s marks', async () => {
    const { deps, pushed, marks } = harness({ u1: { accounts: [current()], ledger: null } }, ['acc-current']);
    expect(await pushForecastWarnings(deps)).toMatchObject({ unread: 1, crossing: 0, pushed: 0, rearmed: 0 });
    expect(pushed).toEqual([]);
    expect(marks.has('acc-current')).toBe(true);
  });

  it('reads no ledger for a person with no warning line set', async () => {
    const { deps } = harness({ u1: { accounts: [] } });
    await pushForecastWarnings(deps);
    expect(deps.loadLedger).not.toHaveBeenCalled();
  });

  it('stands on the person\'s own day, from the zone their phone registered', async () => {
    // 09:30 UTC on 2 Dec is already 3 Dec in Kiritimati (UTC+14) at 23:30.
    const { deps, pushed } = harness({
      u1: {
        timeZone: 'Pacific/Kiritimati',
        accounts: [current()],
        ledger: { handMade: [bill('a', '2026-12-03', 10)], pendingTotals: new Map([['acc-current', -600]]) },
      },
    });
    await pushForecastWarnings(deps);
    // Pending items take it past the line on the person's today: not "on 2 December".
    expect(pushed[0].note.body).toMatch(/set today\.$/);
  });

  it('does nothing when nobody has a phone listening', async () => {
    const { deps } = harness({});
    expect(await pushForecastWarnings(deps)).toMatchObject({ users: 0, pushed: 0 });
    expect(deps.loadPreferences).not.toHaveBeenCalled();
  });
});

describe('forecastNote', () => {
  it('opens the Forecast tab on the account', () => {
    expect(forecastNote({ id: 'a-1', name: 'X', type: 'current' }, '2027-01-01', TODAY).url)
      .toBe('/forecast?tab=forecast&account=a-1');
  });

  it('writes the day in words, with no year', () => {
    expect(forecastNote({ id: 'a-1', name: 'X', type: 'savings' }, '2027-01-01', TODAY).body)
      .toBe('X is forecast to go below the level you set on 1 January.');
  });
});

describe('ledgerRowFrom', () => {
  it('reads a stored row as the forecast reads one', () => {
    expect(ledgerRowFrom({
      id: 't-1', account_id: 'a-1', description: 'Rent', amount: '-650.00', date: '2026-11-28', type: 'expense',
      category: 'cat-1', linked_transfer_id: null, origin: 'expected', origin_expected_item_id: 'item-1',
      origin_pattern_subject: null, origin_occurrence_date: '2026-11-27',
    })).toEqual({
      id: 't-1', accountId: 'a-1', description: 'Rent', amount: -650, date: '2026-11-28', type: 'expense',
      category: 'cat-1', linkedTransferId: null, origin: 'expected', originExpectedItemId: 'item-1',
      originPatternSubject: null, originOccurrenceDate: '2026-11-27',
    });
  });

  it('drops a row with no amount, day or account rather than guess one', () => {
    expect(ledgerRowFrom({ id: 't-1', account_id: 'a-1', amount: null, date: '2026-11-28' })).toBeNull();
    expect(ledgerRowFrom({ id: 't-1', account_id: 'a-1', amount: 5, date: null })).toBeNull();
    expect(ledgerRowFrom({ id: 't-1', account_id: null, amount: 5, date: '2026-11-28' })).toBeNull();
  });

  it('reads an origin it does not know as unknown', () => {
    expect(ledgerRowFrom({ id: 't-1', account_id: 'a-1', amount: 5, date: '2026-11-28', origin: 'guessed' })?.origin).toBeNull();
  });
});
