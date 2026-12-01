import React from 'react';

interface NeedsAnAccountProps {
  /** What an account would give here, as whole sentences: "Bank feeds connect to a real bank." */
  consequence: string;
}

/**
 * What the public demo shows where the real screen would talk to the server.
 *
 * The demo is the signed-out app over a sample ledger in memory, so anything
 * that needs an account (a bank connection, the Claude connection) has nothing
 * to work with. Hiding those screens would leave a visitor wondering whether
 * the product has them; mounting them would have them call the server and
 * report a failure that is not one.
 *
 * So: the consequence, then the remedy, in the neutral dress of a plan notice
 * and not the amber of something gone wrong. A plain link, because leaving the
 * demo is a page load (services/storageAdapter).
 */
export default function NeedsAnAccount({ consequence }: NeedsAnAccountProps): React.JSX.Element {
  return (
    <div role="status" className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
      <p className="font-medium text-gray-900 dark:text-white">This part needs an account</p>
      <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
        {consequence} The demo is a sample ledger with no account behind it.
      </p>
      <a href="/" className="inline-block text-sm font-medium text-gray-900 dark:text-white underline mt-2">
        Create an account
      </a>
    </div>
  );
}
