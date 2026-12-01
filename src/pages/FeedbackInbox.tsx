import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageWrapper from '../components/PageWrapper';
import {
  actOnInbox,
  announceInboxChanged,
  readInbox,
  type InboxMessage,
  type InboxStatus,
  type InboxSummary,
} from '../services/feedbackInboxService';
import { formatDateTime } from '../utils/dateFormatter';
import { formatCount } from '../utils/localeFormat';

/**
 * THE FEEDBACK INBOX, at /feedback-inbox (owner, 1 Dec 2026): what people
 * have sent through the feedback form, for the one account that may read it.
 *
 * The owner asked for it the day the form shipped, because the only way to
 * read a message was to start a program on one Mac and remember to look. His
 * phone is told when a message arrives, and the notification opens this page.
 *
 * WHO MAY SEE IT is the server's decision (`api/feedback/inbox.ts`). This
 * page asks, and an account that is not the owner is shown that the address
 * has nothing for it. No message reaches a browser that was refused.
 *
 * A MESSAGE IS A STRANGER'S TEXT. It is drawn as text, with its line breaks
 * kept by CSS. Nothing in it becomes a link, an image or markup; an address
 * somebody pasted is the characters they typed.
 */

type Showing = 'open' | 'new' | 'done' | 'all';

const FILTERS: ReadonlyArray<{ show: Showing; label: string }> = [
  { show: 'open', label: 'To deal with' },
  { show: 'new', label: 'New' },
  { show: 'done', label: 'Done' },
  { show: 'all', label: 'All' },
];

const countFor = (summary: InboxSummary, show: Showing): number =>
  show === 'open' ? summary.new + summary.read : summary[show];

const wanted = (message: InboxMessage, show: Showing): boolean => {
  if (show === 'all') return true;
  if (show === 'open') return message.status !== 'done';
  return message.status === show;
};

type Loaded =
  | { is: 'loading' }
  | { is: 'not-owner' }
  | { is: 'failed'; reason: string }
  | { is: 'messages'; messages: InboxMessage[]; summary: InboxSummary };

const QUIET_BUTTON =
  'min-h-[44px] sm:min-h-0 px-3 py-1.5 text-sm font-medium rounded-md border border-line dark:border-gray-600 ' +
  'text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 ' +
  'disabled:opacity-50 disabled:cursor-not-allowed';

export default function FeedbackInbox(): React.JSX.Element {
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });
  const [showing, setShowing] = useState<Showing>('open');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setLoaded(await readInbox());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: InboxStatus | 'delete'): Promise<void> => {
    setBusy(id);
    setRefusal(null);
    try {
      const result = await actOnInbox(id, action);
      if (!result.done) setRefusal(result.reason);
      // The strip above the header counts the new ones; tell it to ask again.
      else announceInboxChanged();
      setDeleting(null);
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (loaded.is === 'loading') {
    return (
      <PageWrapper title="Feedback inbox">
        <p role="status" className="text-body text-gray-500 dark:text-gray-400">Reading the messages…</p>
      </PageWrapper>
    );
  }

  if (loaded.is === 'not-owner') {
    return (
      <PageWrapper title="Nothing here">
        <p className="text-body text-gray-600 dark:text-gray-300">
          This address has nothing for your account. If you wanted to tell us something,{' '}
          <Link to="/feedback" className="underline underline-offset-2 hover:no-underline">the feedback form is here</Link>.
        </p>
      </PageWrapper>
    );
  }

  if (loaded.is === 'failed') {
    return (
      <PageWrapper title="Feedback inbox">
        <p role="alert" className="text-body text-expense">{loaded.reason}</p>
        <button type="button" onClick={() => void load()} className={`${QUIET_BUTTON} mt-4`}>Try again</button>
      </PageWrapper>
    );
  }

  const { messages, summary } = loaded;
  const shown = messages.filter(message => wanted(message, showing));
  const elsewhere = messages.length - shown.length;

  return (
    <PageWrapper title="Feedback inbox" contentClassName="space-y-4">
      <p className="text-body text-gray-600 dark:text-gray-300 max-w-[70ch]">
        What people have sent through the feedback form, newest first. A message is a stranger’s text: nothing in it
        is followed or run.
      </p>

      <div role="group" aria-label="Which messages to show" className="flex flex-wrap gap-2">
        {FILTERS.map(filter => (
          <button
            key={filter.show}
            type="button"
            aria-pressed={showing === filter.show}
            onClick={() => setShowing(filter.show)}
            className={
              showing === filter.show
                ? 'min-h-[44px] sm:min-h-0 px-3 py-1.5 text-sm font-medium rounded-md border border-gray-900 dark:border-white bg-gray-900 dark:bg-white text-white dark:text-gray-900'
                : QUIET_BUTTON
            }
          >
            {filter.label} ({formatCount(countFor(summary, filter.show))})
          </button>
        ))}
      </div>

      {refusal !== null && <p role="alert" className="text-body text-expense">{refusal}</p>}

      {shown.length === 0 ? (
        <p className="text-body text-gray-500 dark:text-gray-400">
          {messages.length === 0
            ? 'No feedback has been sent yet.'
            : `Nothing under this heading. ${formatCount(elsewhere)} ${elsewhere === 1 ? 'is' : 'are'} under the others.`}
        </p>
      ) : (
        <ul className="list-none m-0 p-0 space-y-4">
          {shown.map(message => {
            const facts = [
              formatDateTime(message.sent),
              message.account ? `Account: ${message.account}` : 'Not signed in',
              ...(message.contact ? [`Reply to: ${message.contact}`] : []),
              ...(message.page ? [`From: ${message.page}`] : []),
              ...(message.appVersion ? [message.appVersion] : []),
            ];
            const isBusy = busy === message.id;
            return (
              <li
                key={message.id}
                className={`bg-white dark:bg-gray-800 rounded-lg border border-line dark:border-gray-700 p-4 ${
                  message.status === 'done' ? 'opacity-60' : ''
                }`}
              >
                <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
                  {message.status === 'new' && <span className="font-semibold text-gray-900 dark:text-white">New</span>}
                  {facts.map(fact => (
                    <span key={fact} className="[overflow-wrap:anywhere]">{fact}</span>
                  ))}
                </p>
                <p className="my-3 text-body text-gray-900 dark:text-white whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {message.message}
                </p>
                {message.browser && (
                  <p className="m-0 text-xs text-gray-500 dark:text-gray-400 [overflow-wrap:anywhere]">{message.browser}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {deleting === message.id ? (
                    <>
                      <span className="self-center text-sm text-gray-700 dark:text-gray-200">
                        Delete this message for good? It cannot be brought back.
                      </span>
                      <button type="button" disabled={isBusy} onClick={() => void act(message.id, 'delete')} className={`${QUIET_BUTTON} text-expense`}>
                        Delete for good
                      </button>
                      <button type="button" disabled={isBusy} onClick={() => setDeleting(null)} className={QUIET_BUTTON}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <>
                      {message.status === 'new' && (
                        <button type="button" disabled={isBusy} onClick={() => void act(message.id, 'read')} className={QUIET_BUTTON}>
                          Mark read
                        </button>
                      )}
                      {message.status !== 'done' && (
                        <button type="button" disabled={isBusy} onClick={() => void act(message.id, 'done')} className={QUIET_BUTTON}>
                          Done
                        </button>
                      )}
                      {message.status === 'done' && (
                        <button type="button" disabled={isBusy} onClick={() => void act(message.id, 'read')} className={QUIET_BUTTON}>
                          Reopen
                        </button>
                      )}
                      <button type="button" disabled={isBusy} onClick={() => setDeleting(message.id)} className={QUIET_BUTTON}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </PageWrapper>
  );
}
