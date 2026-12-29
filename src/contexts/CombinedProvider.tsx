import type { ReactNode } from 'react';
import { PreferencesProvider } from './PreferencesContext';
import { LayoutProvider } from './LayoutContext';

interface CombinedProviderProps {
  children: ReactNode;
}

/**
 * Settings and layout. The ledger itself comes from AppContextSupabase.
 *
 * Providers for transactions, goals, budgets, accounts and categories used to
 * be mounted here too. Nothing useful read them: they kept a second, plain-text
 * copy of the ledger in localStorage, or an empty one, and the last two went on
 * 29 December 2026. `services/personalCopies` clears what they left.
 */
export function CombinedProvider({ children }: CombinedProviderProps) {
  return (
    <PreferencesProvider>
      <LayoutProvider>{children}</LayoutProvider>
    </PreferencesProvider>
  );
}
