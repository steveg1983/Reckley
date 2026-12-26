import { isDemoModeRuntimeAllowed, isDemoSession } from './runtimeMode';

/**
 * Is this page the public demo?
 *
 * In a file of its own because the whole app asks, at boot, and the sample
 * data it used to share one with is needed only by whoever loads it.
 */
export const isDemoMode = (): boolean => {
  if (typeof window === 'undefined') return false;
  if (!isDemoModeRuntimeAllowed(import.meta.env)) return false;
  return isDemoSession();
};
