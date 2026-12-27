import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dataPort } from '@data';
import PageWrapper from '../../components/PageWrapper';
import EmptyState from '../../components/EmptyState';
import DatePicker from '../../components/common/DatePicker';
import { useApp } from '../../contexts/AppContextSupabase';
import { useHistoricalAccounts } from '../../hooks/useHistoricalAccounts';
import type { LedgerHistoryAction, LedgerHistoryEntry, LedgerHistoryKind, LedgerHistoryQuery } from '../../types/ledgerHistory';
import { buildCategoryNameLookup } from '../../utils/categoryNames';
import { formatDate, formatTime } from '../../utils/dateFormatter';
import { dayOf } from '../../utils/dayKey';
import { describeHistoryEntry, type HistoryNames } from '../../utils/ledgerHistoryWords';

const PAGE = 50;
/** How long typing must pause before the record is searched. */
const TYPING_PAUSE_MS = 350;

const KINDS: ReadonlyArray<{ value: LedgerHistoryKind; label: string }> = [
  { value: 'transaction', label: 'Transactions' },
  { value: 'account', label: 'Accounts' },
  { value: 'category', label: 'Categories' }
];
const ACTIONS: ReadonlyArray<{ value: LedgerHistoryAction; label: string }> = [
  { value: 'create', label: 'Added' },
  { value: 'update', label: 'Changed' },
  { value: 'delete', label: 'Deleted' }
];

interface Filters {
  search: string;
  kind: LedgerHistoryKind | '';
  action: LedgerHistoryAction | '';
  from: string;
  to: string;
}
const NO_FILTERS: Filters = { search: '', kind: '', action: '', from: '', to: '' };

/** The start of a day where the person is; `later` days after it. */
const startOfDay = (day: string, later = 0): Date => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date + later);
};

const queryOf = (filters: Filters): LedgerHistoryQuery => ({
  limit: PAGE,
  ...(filters.kind ? { kind: filters.kind } : {}),
  ...(filters.action ? { action: filters.action } : {}),
  ...(filters.from ? { from: startOfDay(filters.from) } : {}),
  ...(filters.to ? { until: startOfDay(filters.to, 1) } : {}),
  ...(filters.search.trim() ? { search: filters.search.trim() } : {})
});

/**
 * Audit Logs: the ledger's own record of what was changed, before and after.
 *
 * Until 27 Dec 2026 this page read a list kept in the browser, which only the
 * security settings ever wrote to, under a heading that promised everything.
 * The real record was kept all along, by the database inside each change
 * (types/ledgerHistory); this page now reads that.
 *
 * It does not say WHO made a change, because the record cannot tell a person's
 * deletion from the bank feed's work. It is read only, and offers no way to
 * remove an entry.
 */
export default function AuditLogs(): React.JSX.Element {
  const { accounts, categories } = useApp();
  const allAccounts = useHistoricalAccounts(accounts);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  /** The filters the list on screen was read with: typing settles first. */
  const [asked, setAsked] = useState<Filters>(NO_FILTERS);
  const [entries, setEntries] = useState<LedgerHistoryEntry[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(true);
  const [reading, setReading] = useState<'first' | 'older' | null>('first');
  const [problem, setProblem] = useState<string | null>(null);
  /** Which read is the latest. An answer to an older question is dropped. */
  const question = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setAsked(filters), filters.search === asked.search ? 0 : TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [filters, asked.search]);

  const read = useCallback(async (from: Filters, after: string | null): Promise<void> => {
    const mine = ++question.current;
    setReading(after === null ? 'first' : 'older');
    setProblem(null);
    try {
      const page = await dataPort.listLedgerHistory({ ...queryOf(from), ...(after === null ? {} : { after }) });
      if (mine !== question.current) return;
      setRecorded(page.recorded);
      setEntries(current => (after === null ? page.entries : [...current, ...page.entries]));
      setNext(page.next);
    } catch (error) {
      if (mine !== question.current) return;
      // A list read for other filters must not stand under these ones.
      if (after === null) {
        setEntries([]);
        setNext(null);
      }
      setProblem(error instanceof Error && error.message ? error.message : 'The record of changes could not be read.');
    } finally {
      if (mine === question.current) setReading(null);
    }
  }, []);

  useEffect(() => {
    void read(asked, null);
  }, [asked, read]);

  // A read still on its way when the page is left has nobody to answer.
  useEffect(
    () => () => {
      question.current += 1;
    },
    []
  );

  const names = useMemo<HistoryNames>(() => {
    const accountsById = new Map(allAccounts.map(account => [account.id, account]));
    const known = new Set(categories.map(category => category.id));
    const categoryName = buildCategoryNameLookup(categories);
    return {
      account: id => accountsById.get(id),
      category: id => (known.has(id) ? categoryName(id) : undefined)
    };
  }, [allAccounts, categories]);

  const days = useMemo(() => {
    const grouped: Array<{ day: string; at: Date; entries: LedgerHistoryEntry[] }> = [];
    for (const entry of entries) {
      const day = dayOf(entry.at);
      const last = grouped.at(-1);
      if (last?.day === day) last.entries.push(entry);
      else grouped.push({ day, at: entry.at, entries: [entry] });
    }
    return grouped;
  }, [entries]);

  const set = (change: Partial<Filters>): void => setFilters(current => ({ ...current, ...change }));
  const filtered = Object.values(asked).some(value => value !== '');

  const field =
    'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white';
  const label = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
  const quiet =
    'px-3 py-2 text-sm font-medium rounded-lg text-gray-800 dark:text-gray-200 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50';

  if (!recorded) {
    return (
      <PageWrapper title="Audit Logs">
        <EmptyState
          title="No record of changes is kept here"
          description="Reckley records each change to a transaction, an account or a category in your account. This ledger is held in the browser, which keeps no such record, so there is nothing to show."
        />
      </PageWrapper>
    );
  }

  return (
    <PageWrapper title="Audit Logs">
      <div className="space-y-4">
        <p className="text-sm text-gray-700 dark:text-gray-300 max-w-2xl">
          Changes to your transactions, accounts and categories, newest first, with what each was before and after. That
          includes changes made by your bank feed and by files you import. Nothing here can be edited.
        </p>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
          <div className="col-span-2 lg:col-span-1">
            <label htmlFor="history-search" className={label}>Search</label>
            <input
              id="history-search"
              type="search"
              value={filters.search}
              onChange={event => set({ search: event.target.value })}
              placeholder="Any words"
              spellCheck={false}
              autoCapitalize="none"
              className={field}
            />
          </div>
          <div>
            <label htmlFor="history-kind" className={label}>What</label>
            <select
              id="history-kind"
              value={filters.kind}
              onChange={event => set({ kind: KINDS.find(kind => kind.value === event.target.value)?.value ?? '' })}
              className={field}
            >
              <option value="">Everything</option>
              {KINDS.map(kind => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="history-action" className={label}>What happened</label>
            <select
              id="history-action"
              value={filters.action}
              onChange={event => set({ action: ACTIONS.find(action => action.value === event.target.value)?.value ?? '' })}
              className={field}
            >
              <option value="">Anything</option>
              {ACTIONS.map(action => <option key={action.value} value={action.value}>{action.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="history-from" className={label}>From</label>
            <DatePicker id="history-from" value={filters.from} onChange={from => set({ from })} className={field} aria-label="Changes from" />
          </div>
          <div>
            <label htmlFor="history-to" className={label}>To</label>
            <DatePicker id="history-to" value={filters.to} onChange={to => set({ to })} className={field} aria-label="Changes to" />
          </div>
        </div>

        {problem && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-red-700 dark:text-red-400">{problem}</p>
            <button type="button" className={quiet} onClick={() => void read(asked, entries.length > 0 ? next : null)}>
              Try again
            </button>
          </div>
        )}

        {reading === 'first' && <p role="status" className="text-sm text-gray-700 dark:text-gray-300">Reading the record…</p>}

        {reading !== 'first' && !problem && entries.length === 0 && (
          filtered ? (
            <EmptyState
              title="No changes match these filters"
              description="Other changes may be recorded. Clear the filters to see them."
              action={{ label: 'Clear filters', onClick: () => setFilters(NO_FILTERS) }}
            />
          ) : (
            <EmptyState
              title="No changes have been recorded yet"
              description="Each one is written here as it is made. There is nothing to set up."
            />
          )
        )}

        {reading !== 'first' && days.map(group => (
          <section key={group.day} aria-label={formatDate(group.at)}>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">{formatDate(group.at)}</h2>
            <ul className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl divide-y divide-gray-200 dark:divide-gray-700">
              {group.entries.map(entry => {
                const said = describeHistoryEntry(entry, names);
                return (
                  <li key={entry.id} className="p-3 sm:flex sm:gap-4">
                    <p className="text-xs text-gray-600 dark:text-gray-400 sm:w-40 shrink-0 sm:pt-0.5">
                      <span className="tabular-nums">{formatTime(entry.at)}</span> · {said.what}
                    </p>
                    <div className="min-w-0 flex-1 text-sm">
                      {said.title && <p className="font-medium text-gray-900 dark:text-white break-words">{said.title}</p>}
                      {said.facts.length > 0 && (
                        <p className="text-xs text-gray-600 dark:text-gray-400 break-words">{said.facts.join(' · ')}</p>
                      )}
                      {said.changes.length > 0 && (
                        <dl className="mt-1 space-y-0.5">
                          {said.changes.map(change => (
                            <div key={change.label} className="sm:flex sm:gap-2">
                              <dt className="text-gray-600 dark:text-gray-400 shrink-0">{change.label}</dt>
                              <dd className="min-w-0 break-words text-gray-900 dark:text-white">
                                <span className="text-gray-600 dark:text-gray-400">{change.before}</span>
                                <span aria-hidden="true"> → </span>
                                <span className="sr-only"> became </span>
                                {change.after}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {said.note && <p className="mt-1 text-gray-600 dark:text-gray-400">{said.note}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {reading !== 'first' && next !== null && (
          <button type="button" className={quiet} disabled={reading === 'older'} onClick={() => void read(asked, next)}>
            {reading === 'older' ? 'Reading…' : 'Show older changes'}
          </button>
        )}
      </div>
    </PageWrapper>
  );
}
