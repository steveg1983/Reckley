import React, {
  useState,
  useRef,
  useEffect,
  useImperativeHandle,
  forwardRef,
  useCallback,
  useMemo
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  SearchIcon,
  WalletIcon,
  CreditCardIcon,
  TargetIcon
} from './icons';
import { useGlobalSearch, type SearchResult } from '../hooks/useGlobalSearch';
import { useDebounce } from '../hooks/useDebounce';
import { formatCount } from '../utils/localeFormat';
import { isDemoModeRuntimeAllowed } from '../utils/runtimeMode';
import { buildTransactionRegisterPath } from '../utils/transactionDeepLink';
import { focusLeft } from '../utils/focusLeft';

export interface GlobalSearchHandle {
  focusInput: () => void;
}

/** The best matches the panel draws. The rest are in Find. */
const RESULTS_DRAWN = 50;

interface GlobalSearchProps {
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  onResultSelect?: () => void;
}

const getResultIcon = (type: SearchResult['type']): React.ElementType => {
  switch (type) {
    case 'account':
      return WalletIcon;
    case 'transaction':
      return CreditCardIcon;
    case 'budget':
      return TargetIcon;
    default:
      return SearchIcon;
  }
};

/**
 * Enough of a search result's payload to be a transaction. `data` is a union of
 * every kind the search returns, and `accountId` is the field only a
 * transaction carries — so this is the narrowing, done once, with no cast.
 */
const asTransaction = (data: SearchResult['data']): { id: string; accountId: string } | null => {
  if ('accountId' in data && typeof data.accountId === 'string' && data.accountId !== '') {
    return { id: data.id, accountId: data.accountId };
  }
  return null;
};

/**
 * Where a chosen result goes.
 *
 * A transaction goes to the ROW, in the register of the account that holds it —
 * Money's Find, and the whole shape of this app: work happens in the register.
 * It used to go to `/transactions?search=<id>`, which was a broken promise
 * twice over — the global list is retired, and while it existed it never read a
 * `search` parameter at all, so the link landed on an unfiltered list of
 * everything with nothing pointed at.
 *
 * A transaction with no account (nothing the app writes, but the type allows
 * it) has no register to be shown in, and falls back to the list of accounts
 * rather than to a broken address.
 *
 * No demo flag is carried here — hence the empty search string below. The
 * caller adds it once, to whichever route this returns, so every kind of result
 * gets it by the same rule and no route can get it twice.
 */
const getResultRoute = (result: SearchResult): string => {
  switch (result.type) {
    case 'account':
      return `/accounts/${result.id}`;
    case 'transaction': {
      const transaction = asTransaction(result.data);
      return transaction
        ? buildTransactionRegisterPath(transaction.accountId, transaction.id, '')
        : '/accounts';
    }
    case 'budget':
      return '/budget';
    default:
      return '/';
  }
};

/**
 * The words that matched, marked.
 *
 * Drawn as elements and never as HTML, so a payee is shown exactly as it is
 * written and there is no markup to make safe. One pattern for all the words,
 * longest first, so a match is never looked for inside another's mark.
 */
const highlightText = (text: string, matches: string[]): React.ReactNode => {
  const words = matches.filter(Boolean).sort((a, b) => b.length - a.length);
  if (words.length === 0) return text;

  const pattern = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  // Split on a captured group: every odd piece is a match.
  return text.split(new RegExp(`(${pattern})`, 'gi')).map((piece, index) =>
    index % 2 === 1
      ? <mark key={index} className="bg-yellow-200/80 dark:bg-yellow-800/70 text-inherit px-1 rounded">{piece}</mark>
      : piece
  );
};

const GlobalSearch = forwardRef<GlobalSearchHandle, GlobalSearchProps>(
  ({
    placeholder = 'Search transactions, accounts, budgets...',
    className = '',
    autoFocus = false,
    onResultSelect,
  }, ref) => {
    const [query, setQuery] = useState('');
    const [isFocused, setIsFocused] = useState(autoFocus);
    const [isHoveringResults, setIsHoveringResults] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const debouncedQuery = useDebounce(query, 250);
    const { results: everyResult, hasResults, resultCount } = useGlobalSearch(debouncedQuery);
    const results = useMemo(() => everyResult.slice(0, RESULTS_DRAWN), [everyResult]);
    const navigate = useNavigate();
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLUListElement>(null);

    const showHelperPanel = isFocused && debouncedQuery.length < 2;
    const showResultsPanel = debouncedQuery.length >= 2 && hasResults && (isFocused || isHoveringResults);
    const showNoResultsPanel = debouncedQuery.length >= 2 && !hasResults && (isFocused || isHoveringResults);
    const shouldShowPanel = showHelperPanel || showResultsPanel || showNoResultsPanel;

    useImperativeHandle(ref, () => ({
      focusInput() {
        if (inputRef.current) {
          inputRef.current.focus();
          setIsFocused(true);
        }
      }
    }), []);

    useEffect(() => {
      if (autoFocus && inputRef.current) {
        inputRef.current.focus();
        setIsFocused(true);
      }
    }, [autoFocus]);

    useEffect(() => {
      setSelectedIndex(0);
    }, [results]);

    // The list scrolls, and the arrow keys walk past what it shows.
    useEffect(() => {
      listRef.current?.children[selectedIndex]?.scrollIntoView?.({ block: 'nearest' });
    }, [selectedIndex]);

    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
          setIsFocused(false);
          setIsHoveringResults(false);
        }
      };

      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    /** Tabbing away closes the panel, as pressing elsewhere does. */
    const handleBlur = (event: React.FocusEvent<HTMLDivElement>): void => {
      if (!focusLeft(containerRef.current, event.relatedTarget)) return;
      setIsFocused(false);
      setIsHoveringResults(false);
    };

    /** Close up and hand the page back — the tail of choosing anything here. */
    const dismiss = useCallback(() => {
      setQuery('');
      setIsFocused(false);
      setIsHoveringResults(false);
      setSelectedIndex(0);
      inputRef.current?.blur();
      onResultSelect?.();
    }, [onResultSelect]);

    /** The demo flag, carried onto any route this panel navigates to. */
    const carryDemo = useCallback((route: string): string => {
      const searchParams = new URLSearchParams(window.location.search);
      const isDemoMode =
        isDemoModeRuntimeAllowed(import.meta.env) &&
        searchParams.get('demo') === 'true';
      if (!isDemoMode) return route;
      return route.includes('?') ? `${route}&demo=true` : `${route}?demo=true`;
    }, []);

    const handleResultNavigate = useCallback((result: SearchResult) => {
      navigate(carryDemo(getResultRoute(result)));
      dismiss();
    }, [navigate, carryDemo, dismiss]);

    /**
     * "See matching transactions in Find": the drop-down is a shortlist, Find is the answer.
     *
     * The panel shows what it can fit; a search that matches ninety rows has to
     * be able to go somewhere, and that somewhere is Find, carrying the words
     * already typed. This is the one route out of the header search that is not
     * a single record.
     */
    const handleSeeAll = useCallback(() => {
      navigate(carryDemo(`/find?q=${encodeURIComponent(debouncedQuery)}`));
      dismiss();
    }, [navigate, carryDemo, dismiss, debouncedQuery]);

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!results || results.length === 0) {
        if (event.key === 'Escape') {
          setIsFocused(false);
          inputRef.current?.blur();
        }
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, results.length - 1));
        setIsHoveringResults(true);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
        setIsHoveringResults(true);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const selectedResult = results[selectedIndex];
        if (selectedResult) {
          handleResultNavigate(selectedResult);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        setIsFocused(false);
        setIsHoveringResults(false);
        inputRef.current?.blur();
      }
    };

    return (
      <div ref={containerRef} onBlur={handleBlur} className={`relative ${className}`}>
        <div className="relative bg-white dark:bg-gray-700 rounded-lg shadow-sm border border-gray-300/70 dark:border-gray-600 focus-within:border-gray-400 dark:focus-within:border-gray-500 transition-colors">
          <SearchIcon
            size={20}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-300"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onFocus={() => setIsFocused(true)}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="w-full pl-10 pr-4 py-3 bg-transparent border-0 text-gray-900 dark:text-white placeholder-gray-500"
            autoComplete="off"
            // Payees, account names and amounts — the three things typed here —
            // are none of them dictionary words, so the spell-checker's only
            // possible contribution is a red underline under a correct search.
            spellCheck={false}
            autoCapitalize="none"
            role="combobox"
            aria-label="Search transactions, accounts and pages"
            aria-autocomplete="list"
            aria-expanded={shouldShowPanel}
            aria-controls="global-search-results"
            aria-haspopup="listbox"
            aria-activedescendant={showResultsPanel ? `global-search-option-${selectedIndex}` : undefined}
          />
        </div>

        {shouldShowPanel && (
          <div
            id="global-search-results"
            className="absolute right-0 w-full min-w-[18rem] mt-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl overflow-hidden z-40"
            onMouseEnter={() => setIsHoveringResults(true)}
            onMouseLeave={() => setIsHoveringResults(false)}
          >
            {showHelperPanel && (
              <div className="p-6 text-center text-gray-500 dark:text-gray-400">
                <SearchIcon size={32} className="mx-auto mb-3 opacity-60" />
                <p className="text-base font-medium">Start typing to search…</p>
                <p className="text-sm mt-1">Search across accounts, transactions and budgets</p>
              </div>
            )}

            {showNoResultsPanel && (
              <div className="p-6 text-center text-gray-500 dark:text-gray-400">
                <SearchIcon size={32} className="mx-auto mb-3 opacity-60" />
                <p className="text-base font-medium">No results found</p>
                <p className="text-sm mt-1">Try different keywords or check your spelling</p>
              </div>
            )}

            {showResultsPanel && (
              <div className="py-2">
                <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 px-4 pb-2">
                  {formatCount(resultCount)} result{resultCount !== 1 ? 's' : ''}
                  {resultCount > RESULTS_DRAWN && `, best ${RESULTS_DRAWN} shown`}
                </div>
                <ul ref={listRef} role="listbox" aria-label="Search results" className="max-h-80 overflow-y-auto">
                  {results.map((result, index) => {
                    const Icon = getResultIcon(result.type);
                    const isSelected = index === selectedIndex;
                    return (
                      <li key={`${result.type}-${result.id}`} id={`global-search-option-${index}`} role="option" aria-selected={isSelected}>
                        <button
                          type="button"
                          onClick={() => handleResultNavigate(result)}
                          className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                            isSelected
                              ? 'bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white'
                              : 'hover:bg-[#c5cfdf] dark:hover:bg-gray-700/70 text-gray-800 dark:text-gray-200'
                          }`}
                        >
                          <div className="flex-shrink-0">
                            <Icon size={18} className="opacity-80" />
                          </div>
                          <div className="flex-1">
                            <div className="font-medium text-sm">
                              {highlightText(result.title, result.matches || [])}
                            </div>
                            {result.description && (
                              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                {highlightText(result.description, result.matches || [])}
                              </div>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {/* Outside the listbox, deliberately: it is not one of the
                    options, and a screen reader walking the list with the
                    arrows must not land on it as if it were a result. */}
                <div className="border-t border-gray-200 dark:border-gray-700 mt-2 pt-2">
                  <button
                    type="button"
                    onClick={handleSeeAll}
                    // This one NAVIGATES — it hands the reader to Find — so it
                    // takes the app's own navigation ink, whose dark
                    // counterpart index.css already provides. Its hover is a
                    // ground, as on every other row in this list, so there is
                    // no hover ink to state (stock-blue ruling, 28 Aug 2026).
                    className="w-full px-4 py-2.5 text-left text-sm font-medium text-primary hover:bg-[#c5cfdf] dark:hover:bg-gray-700/70 transition-colors"
                  >
                    See matching transactions in Find
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);

GlobalSearch.displayName = 'GlobalSearch';

export default GlobalSearch;
