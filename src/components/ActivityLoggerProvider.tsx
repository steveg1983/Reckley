import React from 'react';
import { useActivityLogger } from '../hooks/useActivityLogger';

/**
 * Provider component that initializes activity logging throughout the app
 */
export function ActivityLoggerProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  useActivityLogger();

  return <>{children}</>;
}