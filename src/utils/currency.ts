import {
  formatCurrency as formatCurrencyDecimal,
  currencySymbols,
  getCurrencySymbol as getCurrencySymbolDecimal,
  supportedCurrencies,
} from './currency-decimal';
import { parseMoneyInput } from './decimal';

// Currency conversion utilities
interface ExchangeRates {
  [key: string]: number;
}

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
