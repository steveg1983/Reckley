// Runs in Vercel's node runtime as well as the browser (api/_lib/forecast-push.ts):
// every relative import here must carry .js, and none may reach the browser's
// services (see src/test/serverlessImportClosure.test.ts).
import type { ExpectedRepeat } from '../types/index.js';

/**
 * The seven ways a hand-made expected item can repeat (owner, 2 Dec 2026),
 * in the order the form offers them, and the test for one.
 *
 * Imports nothing but a type, on purpose: the data layer reads a stored row
 * with it (services/expectedPlans/rows), and a data module that reached the
 * date formatting the stepping rule uses would pull the app's preferences and
 * logger into the desktop edition's object graph.
 */

export interface ExpectedRepeatChoice {
  value: ExpectedRepeat;
  label: string;
}

export const EXPECTED_REPEATS: readonly ExpectedRepeatChoice[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'fortnightly', label: 'Every 2 weeks' },
  { value: 'four-weekly', label: 'Every 4 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

const REPEAT_VALUES: ReadonlySet<string> = new Set(EXPECTED_REPEATS.map(choice => choice.value));

export const isExpectedRepeat = (value: unknown): value is ExpectedRepeat =>
  typeof value === 'string' && REPEAT_VALUES.has(value);
