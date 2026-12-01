import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { countNewFeedback, type InboxCount } from '../../services/feedbackInboxService';
import { formatCount } from '../../utils/localeFormat';

/**
 * The owner's way into the feedback inbox from Settings, with how many
 * messages are new (owner, 1 Dec 2026).
 *
 * IT RENDERS NOTHING FOR ANYBODY ELSE. The server says whether the account
 * signed in is the owner (`api/feedback/inbox.ts`, `?count=1`); until it has
 * said yes, and whenever it says no or cannot be asked, there is no link.
 * The count is here so that a notification the phone never showed costs
 * nothing: the number is on the page whether or not a push arrived.
 */
export default function FeedbackInboxLink(): React.JSX.Element | null {
  const [fresh, setFresh] = useState<InboxCount>(null);

  useEffect(() => {
    let current = true;
    void countNewFeedback().then(count => {
      if (current) setFresh(count);
    });
    return () => {
      current = false;
    };
  }, []);

  if (fresh === null) return null;
  return (
    <p className="mt-1 text-body">
      <Link to="/feedback-inbox" className="underline underline-offset-2 hover:no-underline text-gray-700 dark:text-gray-300">
        Feedback inbox
      </Link>
      <span className="ml-2 text-gray-500 dark:text-gray-400">
        {fresh === 0 ? 'Nothing new' : `${formatCount(fresh)} new`}
      </span>
    </p>
  );
}
