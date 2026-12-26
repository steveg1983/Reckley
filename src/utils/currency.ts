import {
  formatCurrency as formatCurrencyDecimal,
  currencySymbols,
  getCurrencySymbol as getCurrencySymbolDecimal,
  supportedCurrencies,
} from './currency-decimal';
import { createScopedLogger } from '../loggers/scopedLogger';
import { parseMoneyInput } from './decimal';

// Currency conversion utilities
interface ExchangeRates {
  [key: string]: number;
}

// Cache exchange rates for 1 hour
let ratesCache: {
  rates: ExchangeRates;
  timestamp: number;
} | null = null;

const CACHE_DURATION = 60 * 60 * 1000; // 1 hour in milliseconds
const currencyLogger = createScopedLogger('CurrencyUtils');

export { currencySymbols, supportedCurrencies };
export const getCurrencySymbol = getCurrencySymbolDecimal;

// Format amount with currency
export function formatCurrency(amount: number, currency: string = 'GBP'): string {
  return formatCurrencyDecimal(amount, currency);
}

// Format currency for display with proper sign handling
export function formatDisplayCurrency(amount: number, currency: string = 'GBP'): string {
  return formatCurrency(amount, currency);
}

// Parse currency string to number (Decimal-safe, strict)
export function parseCurrency(value: string): number {
  if (!value || typeof value !== 'string') return 0;

  // `(£417.54)` is how the app has DISPLAYED a negative since 15 August, so
  // the notional inverse has to read it back. Unwrapped before the symbols are
  // stripped, because the bracket is the sign and losing it silently would
  // turn a debt into a credit — the worst possible rounding of this change.
  const trimmed = value.trim();
  const bracketed = /^\((.*)\)$/.exec(trimmed);
  const body = bracketed ? bracketed[1] : trimmed;

  const cleanValue = body
    .replace(/[£$€¥₹]/g, '')
    .replace(/CHF/g, '')
    .replace(/,/g, '')
    .trim();

  const parsed = parseMoneyInput(cleanValue) ?? 0;
  return bracketed ? -Math.abs(parsed) : parsed;
}

// Static exchange rates for testing
const staticRates: ExchangeRates = {
  GBP: 1,
  USD: 1.25,
  EUR: 1.176470588,
};

// Get exchange rate between two currencies (synchronous for testing)
export function getExchangeRate(fromCurrency: string, toCurrency: string): number {
  if (fromCurrency === toCurrency) return 1;
  
  // Convert through GBP as base
  const fromRate = staticRates[fromCurrency] || 1;
  const toRate = staticRates[toCurrency] || 1;
  
  if (fromCurrency === 'GBP') {
    return toRate;
  } else if (toCurrency === 'GBP') {
    return 1 / fromRate;
  } else {
    // Cross rate: from -> GBP -> to
    return toRate / fromRate;
  }
}

// Convert currency synchronously (for testing)
export function convertCurrency(amount: number, fromCurrency: string, toCurrency: string): number {
  if (fromCurrency === toCurrency) return amount;
  
  const rate = getExchangeRate(fromCurrency, toCurrency);
  return amount * rate;
}

// Fetch exchange rates from a free API
async function fetchExchangeRates(): Promise<ExchangeRates> {
  try {
    // Using exchangerate-api.com free tier
    const response = await fetch('https://api.exchangerate-api.com/v4/latest/GBP');
    
    if (!response.ok) {
      throw new Error('Failed to fetch exchange rates');
    }
    
    const data = await response.json();
    return data.rates;
  } catch (error) {
    currencyLogger.error('Error fetching exchange rates', error);
    
    // Fallback to approximate rates if API fails
    return {
      GBP: 1,
      USD: 1.27,
      EUR: 1.17,
      CAD: 1.71,
      AUD: 1.92,
      JPY: 189.50,
      CHF: 1.12,
      CNY: 9.19,
      INR: 105.85,
      NZD: 2.09,
    };
  }
}

// Get cached or fresh exchange rates
export async function getExchangeRates(): Promise<ExchangeRates> {
  const now = Date.now();
  
  // Return cached rates if still valid
  if (ratesCache && (now - ratesCache.timestamp) < CACHE_DURATION) {
    return ratesCache.rates;
  }
  
  // Fetch fresh rates
  const rates = await fetchExchangeRates();
  ratesCache = {
    rates,
    timestamp: now,
  };
  
  return rates;
}

// Convert amount from one currency to another (async version)
export async function convertCurrencyAsync(
  amount: number,
  fromCurrency: string,
  toCurrency: string
): Promise<number> {
  if (fromCurrency === toCurrency) {
    return amount;
  }
  
  try {
    const rates = await getExchangeRates();
    
    // Check if we have rates for both currencies
    if (!rates[fromCurrency] || !rates[toCurrency]) {
      currencyLogger.warn('Missing exchange rate for conversion', { fromCurrency, toCurrency });
      return amount; // Return original amount if conversion fails
    }
    
    // Convert to GBP first (base currency), then to target currency
    const inGBP = fromCurrency === 'GBP' ? amount : amount / rates[fromCurrency];
    const converted = toCurrency === 'GBP' ? inGBP : inGBP * rates[toCurrency];
    
    return converted;
  } catch (error) {
    currencyLogger.error('Currency conversion error', error);
    return amount; // Return original amount if conversion fails
  }
}

// Convert multiple amounts with different currencies to a single currency
export async function convertMultipleCurrencies(
  amounts: Array<{ amount: number; currency: string }>,
  toCurrency: string
): Promise<number> {
  try {
    const rates = await getExchangeRates();
    
    return amounts.reduce((total, { amount, currency }) => {
      if (currency === toCurrency) {
        return total + amount;
      }
      
      // Check if we have rates for the currency
      if (!rates[currency] || !rates[toCurrency]) {
        currencyLogger.warn('Missing exchange rate for batch conversion', { currency, toCurrency });
        return total + amount; // Add unconverted amount
      }
      
      // Convert to GBP first, then to target currency
      const inGBP = currency === 'GBP' ? amount : amount / rates[currency];
      const converted = toCurrency === 'GBP' ? inGBP : inGBP * rates[toCurrency];
      
      return total + converted;
    }, 0);
  } catch (error) {
    currencyLogger.error('Currency conversion error (batch)', error);
    // Fallback: just sum amounts without conversion
    return amounts.reduce((sum, { amount }) => sum + amount, 0);
  }
}
