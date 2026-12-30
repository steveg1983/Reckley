import { useCallback, useMemo } from 'react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useWholePoundsDisplay } from '../contexts/WholePoundsContext';
import { 
  convertCurrency, 
  formatCurrency as formatCurrencyDecimal,
  getCurrencySymbol 
} from '../utils/currency-decimal';
import type { DecimalInstance } from '../utils/decimal';
import { toDecimal } from '../utils/decimal';
import { useMemoizedLogger } from '../loggers/useMemoizedLogger';

export function useCurrencyDecimal(): {
  formatCurrency: (amount: DecimalInstance | number, originalCurrency?: string) => string;
  convertAndFormat: (amount: DecimalInstance | number, fromCurrency: string) => Promise<string>;
  convert: (amount: DecimalInstance | number, fromCurrency: string) => Promise<DecimalInstance>;
  displayCurrency: string;
  getCurrencySymbol: (currency: string) => string;
} {
  const { currency: displayCurrency } = usePreferences();
  // Whether this render sits inside a page's whole-pounds scope with the box
  // ticked (WholePoundsContext) — a per-page display choice, owner 19 Aug.
  const wholePounds = useWholePoundsDisplay();
  const logger = useMemoizedLogger('useCurrencyDecimal');

  // Format amount in display currency (accepts Decimal or number)
  const formatCurrency = useCallback((amount: DecimalInstance | number, originalCurrency?: string) => {
    const currencyToUse = originalCurrency || displayCurrency;
    return formatCurrencyDecimal(amount, currencyToUse, { wholePounds });
  }, [displayCurrency, wholePounds]);

  // Convert and format amount from one currency to display currency
  const convertAndFormat = useCallback(async (amount: DecimalInstance | number, fromCurrency: string) => {
    if (fromCurrency === displayCurrency) {
      return formatCurrency(amount, displayCurrency);
    }

    try {
      const converted = await convertCurrency(amount, fromCurrency, displayCurrency);
      return formatCurrency(converted, displayCurrency);
    } catch (error) {
      logger.error?.('Currency conversion error', error);
      return formatCurrency(amount, fromCurrency) + ' (!)';
    }
  }, [displayCurrency, formatCurrency, logger]);

  // Convert amount to display currency (returns Decimal)
  const convert = useCallback(async (amount: DecimalInstance | number, fromCurrency: string): Promise<DecimalInstance> => {
    if (fromCurrency === displayCurrency) {
      return toDecimal(amount);
    }

    try {
      return await convertCurrency(amount, fromCurrency, displayCurrency);
    } catch (error) {
      logger.error?.('Currency conversion error', error);
      return toDecimal(amount);
    }
  }, [displayCurrency, logger]);

  return useMemo(() => ({
    formatCurrency,
    convertAndFormat,
    convert,
    displayCurrency,
    getCurrencySymbol
  }), [formatCurrency, convertAndFormat, convert, displayCurrency]);
}
