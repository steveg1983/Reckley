import type { SupabaseClient } from '@supabase/supabase-js';
import Decimal from 'decimal.js';
import { describeSupabaseFailure } from './supabase-failure.js';
import { DEVICE_TIME_ZONE_KEY, parsePhoneNotificationPrefs, PHONE_NOTIFICATION_PREFS_KEY } from '../../src/services/push/prefs.js';
import { isCardAccountTypeValue } from '../../src/utils/accountNumberInput.js';
import { forecastWarningDay } from '../../src/utils/forecastWarning.js';
import { isPastWarningLine } from '../../src/utils/warningLine.js';
import type { ExpectedSourceTransaction } from '../../src/utils/expectedItems.js';
import { localDay } from './budget-status.js';
import { loadForecastLedger, num, text, type ForecastLedger, type Row } from './forecast-ledger.js';
import { loadPreferenceValues, notifyUser, pushDeps, usersWithEnabledDevices, type NotifyOutcome, type PushNote } from './push.js';
import { BANK_AUTO_SYNC_PREFS_KEY, isCloudMode } from './reminder-push.js';
import { usableTimeZone, wallClockIn } from './widget-budgets.js';

/**
 * "An account is forecast to go past the line you set", on the lock screen
 * (owner, 3 Dec 2026: "go").
 *
 * The Dashboard's "Needs Your Attention" has said this since #704; this is
 * the phone's half. Once an hour (api/cron/forecast-warnings.ts), for every
 * person who switched "Low balances" on, each open account with a warning
 * line is asked the Dashboard's own question by the Dashboard's own code:
 * `forecastWarningDay` (utils/forecastWarning), over the same selector, the
 * same ninety-day forecast and the same thirty-day horizon. The server holds
 * no second copy of the rule, so the phone and the page cannot name different
 * days from the same ledger.
 *
 * WHAT IT READS, per person: every row of each watched account and every
 * linked row elsewhere (the other legs a transfer pattern is recognised by),
 * the confirmed patterns' stored answers, the items made by hand and the says
 * about single occurrences, and what the bank reports as pending. "Today" is
 * the person's own day, from the time zone their phone registered.
 *
 * ONCE PER PREDICTED CROSSING. forecast_warning_marks holds a row for each
 * account already announced. While a crossing stays forecast nothing more is
 * sent, even when its day moves; when the forecast no longer crosses in the
 * next thirty days, or the account goes past the line for real (the
 * low-balance push's business from then on), the row goes and the next
 * prediction is announced again. The mark is written BEFORE the push: a run
 * that dies mid-send must not announce twice.
 *
 * A LEDGER THAT COULD NOT BE READ WHOLE IS NEVER FORECAST. A forecast from
 * part of the rows starts from the wrong balance; that person is skipped for
 * the hour, their marks untouched.
 *
 * NO AMOUNTS (owner, 11 Nov 2026: every lock-screen surface is figure-free).
 * The note names the account and the day.
 */

export interface ForecastWatchedAccount {
  id: string;
  userId: string;
  name: string;
  type: unknown;
  openingBalance: number;
  lowBalanceAlertEnabled: boolean;
  lowBalanceThreshold: number | null;
}

export interface ForecastPushDeps {
  now: () => Date;
  usersWithDevices: () => Promise<string[]>;
  loadPreferences: (userIds: readonly string[]) => Promise<Map<string, Record<string, string>>>;
  /** Open accounts with a warning switched on, for these users. */
  loadWatchedAccounts: (userIds: readonly string[]) => Promise<ForecastWatchedAccount[]>;
  /** What the forecast reads for these accounts, or null when it could not be read whole. */
  loadLedger: (userId: string, accountIds: readonly string[]) => Promise<ForecastLedger | null>;
  /** Account ids already announced, for these users. */
  loadMarks: (userIds: readonly string[]) => Promise<Set<string>>;
  mark: (account: ForecastWatchedAccount, crossingDay: string) => Promise<void>;
  unmark: (accountIds: readonly string[]) => Promise<void>;
  notify: (userId: string, note: PushNote) => Promise<NotifyOutcome>;
}

export interface ForecastPushSummary {
  /** Asked for low-balance pushes, in cloud mode. */
  users: number;
  /** Asked, but their feeds are not refreshed in the cloud. */
  notCloud: number;
  /** Skipped this hour because their ledger could not be read whole. */
  unread: number;
  /** Accounts whose forecast crosses the line in the next thirty days. */
  crossing: number;
  /** Of those, announced on this run. */
  pushed: number;
  /** Marks cleared because the forecast no longer crosses, or the account is past the line for real. */
  rearmed: number;
  sent: number;
  retired: number;
  failed: number;
}

/** "14 December", in the app's UK English. The day is a calendar day, so it is read in UTC. */
const dayInWords = (day: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

/** The lock-screen words for one account. A day, never an amount. */
export const forecastNote = (
  account: Pick<ForecastWatchedAccount, 'id' | 'name' | 'type'>,
  crossingDay: string,
  today: string
): PushNote => {
  const when = crossingDay === today ? 'today' : `on ${dayInWords(crossingDay)}`;
  const shared = {
    url: `/forecast?tab=forecast&account=${account.id}`,
    collapseId: `forecast-warning-${account.id}`,
    threadId: 'forecast-warning',
  };
  return isCardAccountTypeValue(account.type)
    ? {
        title: 'Card forecast to go past your warning',
        body: `Spending on ${account.name} is forecast to go past the level you set ${when}.`,
        ...shared,
      }
    : {
        title: 'Forecast to go below your warning',
        body: `${account.name} is forecast to go below the level you set ${when}.`,
        ...shared,
      };
};

/** The balance every other screen shows: the opening balance and every row, whatever its date. */
const realBalance = (account: ForecastWatchedAccount, transactions: readonly ExpectedSourceTransaction[]): number => {
  let total = new Decimal(account.openingBalance);
  for (const row of transactions) {
    if (row.accountId === account.id) total = total.plus(row.amount);
  }
  return total.toNumber();
};

/** The server lists nothing, so any stable order of two labels will do. */
const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const pushForecastWarnings = async (deps: ForecastPushDeps): Promise<ForecastPushSummary> => {
  const summary: ForecastPushSummary = {
    users: 0, notCloud: 0, unread: 0, crossing: 0, pushed: 0, rearmed: 0, sent: 0, retired: 0, failed: 0,
  };
  const withDevices = await deps.usersWithDevices();
  if (withDevices.length === 0) return summary;

  const preferences = await deps.loadPreferences(withDevices);
  const instant = deps.now();
  const listening: Array<{ userId: string; today: string }> = [];
  for (const userId of withDevices) {
    const values = preferences.get(userId);
    if (!values || !parsePhoneNotificationPrefs(values[PHONE_NOTIFICATION_PREFS_KEY]).lowBalances) continue;
    // The owner's ruling (11 Sep): phone alerts are what a CLOUD user opts into.
    if (!isCloudMode(values[BANK_AUTO_SYNC_PREFS_KEY])) {
      summary.notCloud += 1;
      continue;
    }
    listening.push({ userId, today: localDay(wallClockIn(usableTimeZone(values[DEVICE_TIME_ZONE_KEY]), instant)) });
  }
  summary.users = listening.length;
  if (listening.length === 0) return summary;

  const userIds = listening.map(person => person.userId);
  const [accounts, marks] = await Promise.all([deps.loadWatchedAccounts(userIds), deps.loadMarks(userIds)]);
  const byUser = new Map<string, ForecastWatchedAccount[]>();
  for (const account of accounts) {
    const list = byUser.get(account.userId) ?? [];
    list.push(account);
    byUser.set(account.userId, list);
  }

  // The marks that must stay: a crossing still forecast, or a ledger not read.
  const keep = new Set<string>();
  for (const { userId, today } of listening) {
    const watched = byUser.get(userId) ?? [];
    if (watched.length === 0) continue;
    const ledger = await deps.loadLedger(userId, watched.map(account => account.id));
    if (ledger === null) {
      summary.unread += 1;
      for (const account of watched) keep.add(account.id);
      continue;
    }

    for (const account of watched) {
      // Past the line already: the low-balance push's business, not a forecast.
      if (isPastWarningLine(account, realBalance(account, ledger.transactions))) continue;
      const crossingDay = forecastWarningDay({
        account,
        transactions: ledger.transactions,
        confirmedKeys: ledger.confirmedKeys,
        handMade: ledger.handMade,
        says: ledger.says,
        pendingTotal: ledger.pendingTotals.get(account.id) ?? null,
        today,
        compareLabels: byCodePoint,
      });
      if (crossingDay === null) continue;
      keep.add(account.id);
      summary.crossing += 1;
      if (marks.has(account.id)) continue;

      await deps.mark(account, crossingDay);
      const outcome = await deps.notify(userId, forecastNote(account, crossingDay, today));
      summary.pushed += 1;
      summary.sent += outcome.sent;
      summary.retired += outcome.retired;
      summary.failed += outcome.failed;
    }
  }

  const rearm = [...marks].filter(id => !keep.has(id));
  if (rearm.length > 0) {
    await deps.unmark(rearm);
    summary.rearmed = rearm.length;
  }
  return summary;
};

/** The verbs bound to Supabase and Apple, or null when APNs is not configured. */
export const forecastPushDeps = (supabase: SupabaseClient): ForecastPushDeps | null => {
  const push = pushDeps(supabase);
  if (!push) return null;

  const failed = (what: string, error: { message: string }, status?: number): Error =>
    new Error(`Failed to load ${what}: ${describeSupabaseFailure(error, status)}`);

  return {
    now: () => new Date(),
    usersWithDevices: () => usersWithEnabledDevices(supabase),
    loadPreferences: (userIds) => loadPreferenceValues(supabase, userIds),
    loadWatchedAccounts: async (userIds) => {
      const { data, error, status } = await supabase
        .from('accounts')
        .select('id, user_id, name, type, initial_balance, low_balance_alert_enabled, low_balance_threshold, is_active')
        .in('user_id', [...userIds])
        .eq('low_balance_alert_enabled', true);
      if (error) throw failed('watched accounts', error, status);
      return ((data ?? []) as Row[])
        .filter(row => row.is_active !== false)
        .flatMap(row => {
          const id = text(row.id);
          const userId = text(row.user_id);
          if (!id || !userId) return [];
          return [{
            id,
            userId,
            name: text(row.name) ?? 'An account',
            type: row.type,
            openingBalance: num(row.initial_balance) ?? 0,
            lowBalanceAlertEnabled: row.low_balance_alert_enabled === true,
            lowBalanceThreshold: num(row.low_balance_threshold),
          }];
        });
    },
    loadLedger: (userId, accountIds) => loadForecastLedger(supabase, userId, accountIds),
    loadMarks: async (userIds) => {
      const { data, error, status } = await supabase
        .from('forecast_warning_marks')
        .select('account_id')
        .in('user_id', [...userIds]);
      if (error) throw failed('forecast-warning marks', error, status);
      return new Set(((data ?? []) as Array<{ account_id: string }>).map(row => row.account_id));
    },
    mark: async (account, crossingDay) => {
      const { error, status } = await supabase
        .from('forecast_warning_marks')
        .upsert(
          { account_id: account.id, user_id: account.userId, crossing_day: crossingDay, notified_at: new Date().toISOString() },
          { onConflict: 'account_id' }
        );
      if (error) throw new Error(`Failed to record the forecast-warning push: ${describeSupabaseFailure(error, status)}`);
    },
    unmark: async (accountIds) => {
      const { error, status } = await supabase.from('forecast_warning_marks').delete().in('account_id', [...accountIds]);
      if (error) throw new Error(`Failed to re-arm forecast-warning pushes: ${describeSupabaseFailure(error, status)}`);
    },
    notify: (userId, note) => notifyUser(push, userId, note),
  };
};
