import { SPENDING_SORTS, type SpendingSort } from './spendingByGroup';
import { PAYEE_SORTS, type PayeeSort } from './spendingByPayee';

/**
 * How a person likes a page arranged, as kept with their account.
 *
 * Until 28 December 2026 these were kept in one browser each, so a list
 * sorted on a laptop was unsorted on a phone. `deviceKey` is the name each had
 * there. It is only ever read, and deleted once the account has the choice:
 * see `hooks/useViewChoice`.
 *
 * Every `key` is in PORTABLE_PREFERENCE_KEYS, so a full backup carries it.
 */
export interface ViewChoice<T extends string> {
  key: string;
  /** Null for a choice that was never kept in one browser. */
  deviceKey: string | null;
  values: readonly T[];
  fallback: T;
}

export type OnOff = 'true' | 'false';

const onOff = (key: string, deviceKey: string | null, fallback: OnOff): ViewChoice<OnOff> =>
  ({ key, deviceKey, values: ['true', 'false'], fallback });

export type HoldingsSort = 'default' | 'name' | 'name-desc' | 'value' | 'value-asc';
export type WatchlistSort = 'default' | 'name-asc' | 'name-desc' | 'value-desc' | 'value-asc';

export const HOLDINGS_SORT: ViewChoice<HoldingsSort> = {
  key: 'investments.holdingsSort.v1',
  deviceKey: 'wt_holdings_sort',
  values: ['default', 'name', 'name-desc', 'value', 'value-asc'],
  fallback: 'default',
};
export const HOLDINGS_BY_INSTITUTION = onOff('investments.holdingsByInstitution.v1', 'wt_holdings_group', 'false');
export const NET_OF_SECURED_LOANS = onOff('investments.netOfSecuredLoans.v1', 'wt_investments_net_position', 'false');
export const CLOSED_PORTFOLIOS_OPEN = onOff('investments.closedPortfoliosOpen.v1', 'wt_portfolio_show_closed', 'false');

export const WATCHLIST_SORT: ViewChoice<WatchlistSort> = {
  key: 'watchlist.sort.v1',
  deviceKey: 'wt_watchlist_sort',
  values: ['default', 'name-asc', 'name-desc', 'value-desc', 'value-asc'],
  fallback: 'default',
};
export const WATCHLIST_VIEW: ViewChoice<'grid' | 'list'> = {
  key: 'watchlist.view.v1',
  deviceKey: 'wt_watchlist_view',
  values: ['grid', 'list'],
  fallback: 'grid',
};

export const ACCOUNT_ROW_BUTTONS = onOff('accounts.rowButtons.v1', 'wt_accounts_row_actions', 'true');
/** Phones have an answer of their own: there, hidden unless asked for (owner, 1 Jan 2027). */
export const ACCOUNT_ROW_BUTTONS_ON_PHONE = onOff('accounts.rowButtonsOnPhone.v1', null, 'false');
export const CALENDAR_NET_WORTH = onOff('calendar.dailyNetWorth.v1', 'calendar-show-net-worth', 'false');

/** The order of two reports' tables. Categories open from A, as the monthly report's do. */
export const CATEGORY_REPORT_ORDER: ViewChoice<SpendingSort> = {
  key: 'reports.categoryOrder.v1', deviceKey: null, values: SPENDING_SORTS, fallback: 'name-asc',
};
export const PAYEE_REPORT_ORDER: ViewChoice<PayeeSort> = {
  key: 'reports.payeeOrder.v1', deviceKey: null, values: PAYEE_SORTS, fallback: 'total-desc',
};
export const CATEGORY_REPORT_DETAIL = onOff('reports.categoryDetail.v1', null, 'true');
