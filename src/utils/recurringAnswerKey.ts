/**
 * The identity of a recurring detection, as an answer is stored against it:
 *
 *   account:<id>|recurring:<direction>:<percent-encoded payee key>
 *
 * The format and its reasons are written out in utils/suggestionDismissals,
 * which re-exports this. It lives in a file with no imports (3 Dec 2026)
 * because the server now asks which patterns are confirmed
 * (api/_lib/forecast-push.ts), and suggestionDismissals reaches the transfer
 * sweep and the locale, which a serverless function must not load.
 *
 * This string is persisted and compared byte for byte. Never change it.
 */
export function recurringAnswerKey(
  accountId: string,
  direction: 'in' | 'out',
  payeeKey: string
): string {
  return `account:${accountId}|recurring:${direction}:${encodeURIComponent(payeeKey)}`;
}
