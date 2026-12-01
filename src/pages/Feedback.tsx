import React, { useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { sendFeedback } from '../services/feedbackService';
import { formatCount } from '../utils/localeFormat';
import PublicPageShell from './PublicPageShell';
import { backTarget, fromPath } from './publicPages';

/**
 * FEEDBACK — a public page at /feedback (owner, 1 Dec 2026).
 *
 * One box, open to anybody: somebody with an account, somebody in the demo,
 * somebody who read the landing page and is about to leave. The message goes
 * into a table that one account reads, the owner's, at /feedback-inbox
 * (`pages/FeedbackInbox`), and his phone is told that one arrived.
 *
 * WHAT THE PAGE PROMISES IS WHAT THE CODE DOES:
 *  - "It goes to the person who builds Reckley": one table, read by one
 *    account, checked on the server.
 *  - what is kept is listed under the box, and is the whole of what
 *    `api/feedback/submit.ts` writes. No IP address is stored.
 *  - it does NOT promise a reply. An address is asked for "if you would like
 *    a reply", which is an offer to be reachable and not an undertaking to
 *    answer every message.
 *
 * A message that fails to send stays in the box. Losing somebody's paragraph
 * to a dropped connection is the fastest way to make sure they never write
 * another.
 */

/** The server's own bounds (api/_lib/feedback.ts), so the form refuses first. */
const MESSAGE_MIN = 3;
const MESSAGE_MAX = 4000;

type Phase = { is: 'writing' } | { is: 'sending' } | { is: 'sent' } | { is: 'failed'; reason: string };

export default function Feedback(): React.JSX.Element {
  const { search } = useLocation();
  const page = fromPath(search);
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [phase, setPhase] = useState<Phase>({ is: 'writing' });
  const messageId = useId();
  const contactId = useId();
  const keptId = useId();

  const length = message.trim().length;
  const tooLong = length > MESSAGE_MAX;
  const canSend = length >= MESSAGE_MIN && !tooLong && phase.is !== 'sending';

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSend) return;
    setPhase({ is: 'sending' });
    try {
      const result = await sendFeedback({ message: message.trim(), page, contact });
      if (result.sent) {
        setMessage('');
        setPhase({ is: 'sent' });
      } else {
        setPhase({ is: 'failed', reason: result.reason });
      }
    } catch {
      setPhase({ is: 'failed', reason: 'Your message was not sent. Check your connection and try again.' });
    }
  };

  return (
    <PublicPageShell
      documentTitle="Send feedback about Reckley"
      eyebrow="Feedback"
      heading="Tell us what you think"
      lede="What works, what does not, what you looked for and could not find. It goes to the person who builds Reckley."
      backTo={backTarget(search)}
    >
      {phase.is === 'sent' ? (
        <div role="status" className="flex flex-col gap-4 max-w-[560px]">
          <h2 className="m-0 text-[22px] leading-7 font-semibold tracking-[-0.02em]">Sent. Thank you.</h2>
          <p className="m-0 text-[15px] leading-6 text-[#475569]">
            Your message has been saved.
          </p>
          <div>
            <button
              type="button"
              onClick={() => setPhase({ is: 'writing' })}
              className="px-4 py-2.5 text-sm font-medium text-[#1a2332] border border-[#cbd5e1] rounded-md hover:bg-[#f4f6fa] transition-colors"
            >
              Send another
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-6 max-w-[640px]" noValidate>
          <div className="flex flex-col gap-2">
            <label htmlFor={messageId} className="text-[15px] font-medium">Your message</label>
            <textarea
              id={messageId}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={8}
              aria-describedby={keptId}
              aria-invalid={tooLong}
              className="w-full rounded-md border border-[#cbd5e1] bg-white px-3.5 py-3 text-[15px] leading-6 text-[#1a2332]"
            />
            {tooLong && (
              <p role="alert" className="m-0 text-sm text-expense">
                That is longer than {formatCount(MESSAGE_MAX)} characters. Shorten it and send again.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor={contactId} className="text-[15px] font-medium">
              Your email address <span className="font-normal text-[#64748b]">(only if you would like a reply)</span>
            </label>
            <input
              id={contactId}
              type="email"
              autoComplete="email"
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              className="w-full max-w-[420px] rounded-md border border-[#cbd5e1] bg-white px-3.5 py-2.5 text-[15px] text-[#1a2332]"
            />
          </div>

          <p id={keptId} className="m-0 text-[13.5px] leading-5 text-[#64748b] text-pretty">
            What is kept with your message: {page !== null ? 'the page you came from, ' : ''}the app version, the
            kind of browser, your address if you leave one, and your account if you are signed in. No IP address is
            stored. See the <Link to="/privacy" className="underline underline-offset-2 hover:no-underline">privacy policy</Link>.
          </p>

          {phase.is === 'failed' && (
            <p role="alert" className="m-0 text-[15px] text-expense">{phase.reason}</p>
          )}

          <div>
            <button
              type="submit"
              disabled={!canSend}
              className="px-[22px] py-3 text-[15px] font-medium text-white bg-[#1a2332] rounded-md hover:bg-[#2d3a4d] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {phase.is === 'sending' ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>
      )}
    </PublicPageShell>
  );
}
