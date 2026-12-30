import { useEffect, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import DatePicker from '../components/common/DatePicker';
import ToggleSwitch from '../components/ui/ToggleSwitch';
import { useApp } from '../contexts/AppContextSupabase';
import { useCurrencyDecimal } from '../hooks/useCurrencyDecimal';
import { useHistoricalAccounts } from '../hooks/useHistoricalAccounts';
import { useNetWorthConversion } from '../hooks/useNetWorthConversion';
import { useRatesVersion } from '../hooks/useRatesVersion';
import { enteredRates, saveEnteredRates } from '../services/fx/rateSource';
import { askToConfirm, tellUser } from '../utils/askUser';
import { supportedCurrencies } from '../utils/currency-decimal';
import { formatShortDate } from '../utils/dateFormatter';
import { readRate, withoutRate, withRate } from '../utils/enteredRates';
import { isAfterToday, todayIsoDay } from '../utils/futureDate';
import { currencyNames } from '../utils/ratesWords';
import { readRatesLink, setRatesLink } from './shellRates';
import { useShellInvoke } from './shellInvoke';

const FIELD =
  'w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-white';
const LABEL = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

/**
 * Exchange rates on a desktop: fetched only if the person says so, and
 * otherwise theirs to keep up to date (owner, 30 December 2026).
 *
 * The switch is the shell's, on this Mac. The typed rates are the ledger's, in
 * its settings, so they are in a backup of it.
 */
export function ExchangeRatesSettings(): ReactElement | null {
  const invoke = useShellInvoke();
  const { accounts } = useApp();
  const { displayCurrency } = useCurrencyDecimal();
  const everyAccount = useHistoricalAccounts(accounts);
  const { undated } = useNetWorthConversion(everyAccount, { range: { from: null, to: null } });
  const version = useRatesVersion();
  const [linked, setLinked] = useState<boolean | null>(null);
  const [currency, setCurrency] = useState('');
  const [day, setDay] = useState(todayIsoDay);
  const [figure, setFigure] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (invoke === null) return;
    let live = true;
    void readRatesLink(invoke).then(on => {
      if (live) setLinked(on);
    });
    return () => {
      live = false;
    };
  }, [invoke]);

  // `version` is what says the stored list has changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rates = useMemo(() => enteredRates(), [version]);

  // The ones this ledger uses first; a rate is written against the pound, so
  // the currency totals are shown in needs one too when it is not the pound.
  const inUse = useMemo(
    () =>
      [...new Set([displayCurrency, ...everyAccount.map(account => account.currency || displayCurrency)])]
        .filter(code => code !== 'GBP')
        .sort(),
    [everyAccount, displayCurrency]
  );
  const choices = useMemo(() => {
    const others = supportedCurrencies.map(({ code }) => code).filter(code => code !== 'GBP' && !inUse.includes(code));
    return [...inUse, ...others];
  }, [inUse]);
  const chosen = currency || choices[0];

  if (invoke === null || linked === null) return null;

  const turn = async (on: boolean): Promise<void> => {
    if (on) {
      const agreed = await askToConfirm({
        title: 'Fetch exchange rates from the internet?',
        body:
          'Reckley will ask two outside services for exchange rates: exchangerate-api.com, and frankfurter.dev, which passes on the European Central Bank’s rates. ' +
          'They are sent the currencies in your ledger and the dates to cover and, like any website, they see your internet address. ' +
          'No balances, payments, account names or payees are sent. You can switch this off here at any time.',
        confirmLabel: 'Switch on'
      });
      if (!agreed) return;
    }
    try {
      setLinked(await setRatesLink(invoke, on));
    } catch (error) {
      tellUser('That was not changed', error instanceof Error ? error.message : String(error));
    }
  };

  const add = (event: FormEvent): void => {
    event.preventDefault();
    const perPound = readRate(figure);
    if (perPound === null) {
      setProblem(`Enter how many ${chosen} one pound buys, for example 1.25.`);
      return;
    }
    if (day === '' || isAfterToday(day)) {
      setProblem('Choose the day the rate is for, today or earlier.');
      return;
    }
    saveEnteredRates(withRate(rates, { currency: chosen, day, perPound }));
    setFigure('');
    setProblem('');
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-6">
      <h2 className="text-card font-semibold text-theme-heading dark:text-white mb-4">Exchange rates</h2>

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium text-gray-900 dark:text-white">Fetch published rates</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {linked
              ? 'On. Rates are fetched from the internet when a figure needs one.'
              : 'Off. Nothing is fetched, so you need to update the exchange rates yourself, below.'}
          </p>
        </div>
        <ToggleSwitch checked={linked} onChange={on => void turn(on)} aria-label="Fetch published rates" />
      </div>

      <div className="mt-6 border-t border-gray-200 dark:border-gray-700 pt-4">
        <h3 className="font-medium text-gray-900 dark:text-white">Your own rates</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          {linked
            ? 'Used only for a currency that has no published rate.'
            : 'Each rate is used from its day until the next one you enter for that currency. Your first is used for the days before it as well. Rates fetched while the switch was on are kept, and still used for the days they cover.'}
        </p>

        {undated.length > 0 && (
          <p className="text-sm text-gray-700 dark:text-gray-300 mb-4" role="status">
            No rate yet for {currencyNames(undated)}. Income and spending totals leave{' '}
            {undated.length === 1 ? 'it' : 'them'} out until there is one.
          </p>
        )}

        <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="own-rate-currency" className={LABEL}>Currency</label>
            <select
              id="own-rate-currency"
              value={chosen}
              onChange={event => setCurrency(event.target.value)}
              className={FIELD}
            >
              {choices.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="own-rate-day" className={LABEL}>Date</label>
            <DatePicker id="own-rate-day" value={day} onChange={setDay} className={FIELD} />
          </div>
          <div>
            <label htmlFor="own-rate-figure" className={LABEL}>£1 = how many {chosen}</label>
            <input
              id="own-rate-figure"
              inputMode="decimal"
              value={figure}
              onChange={event => setFigure(event.target.value)}
              aria-invalid={problem !== ''}
              aria-describedby={problem === '' ? undefined : 'own-rate-problem'}
              className={FIELD}
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-center justify-center rounded-lg bg-primary text-white dark:bg-gray-200 dark:text-gray-900 font-medium"
          >
            Save rate
          </button>
        </form>
        {problem !== '' && (
          <p id="own-rate-problem" role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{problem}</p>
        )}

        {rates.length > 0 && (
          <ul className="mt-4 divide-y divide-gray-200 dark:divide-gray-700" aria-label="Your own rates">
            {rates.map(rate => (
              <li key={`${rate.currency} ${rate.day}`} className="flex items-center justify-between gap-4 py-2 text-sm">
                <span className="text-gray-900 dark:text-white tabular-nums">
                  £1 = {rate.perPound} {rate.currency}
                </span>
                <span className="ml-auto text-gray-500 dark:text-gray-400">
                  from {formatShortDate(new Date(`${rate.day}T12:00:00`))}
                </span>
                <button
                  type="button"
                  onClick={() => saveEnteredRates(withoutRate(rates, rate.currency, rate.day))}
                  aria-label={`Remove the ${rate.currency} rate for ${formatShortDate(new Date(`${rate.day}T12:00:00`))}`}
                  className="text-gray-700 dark:text-gray-300 underline"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
