import { useSyncExternalStore } from 'react';
import { ratesVersion, subscribeToRates } from '../services/fx/rateSource';

/** Goes up when the exchange rates in force change, so a figure built on them is built again. */
export const useRatesVersion = (): number =>
  useSyncExternalStore(subscribeToRates, ratesVersion, ratesVersion);
