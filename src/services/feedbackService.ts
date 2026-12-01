import { getSupabaseAccessToken } from '../lib/supabaseToken';
import { releaseLine } from '../lib/appRelease';

/**
 * Sending a feedback message to POST /api/feedback/submit.
 *
 * The endpoint takes a message from somebody who is not signed in, so a token
 * is sent when there is one and its absence is not an error: a signed-in
 * person's message is tied to their account, a visitor's is nobody's.
 *
 * THE ANSWER IS ONE OF TWO THINGS, and the form shows either as it is: sent,
 * or a sentence saying why not. The server's own sentence is used when it
 * gives one (a message too long, an address that is not one, too many in a
 * short time), because those are things the person can act on. Anything else
 * is said plainly as not sent, with the message still in the box.
 */

export interface FeedbackSubmission {
  message: string;
  /** The app page the person came from, when they came from one. */
  page: string | null;
  /** An address to reply to, or empty. */
  contact: string;
}

export type FeedbackResult = { sent: true } | { sent: false; reason: string };

const NOT_SENT = 'Your message was not sent. Check your connection and try again.';

const serverSentence = async (response: Response): Promise<string | null> => {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  } catch {
    /* a body that is not JSON says nothing a person can use */
  }
  return null;
};

export async function sendFeedback(submission: FeedbackSubmission): Promise<FeedbackResult> {
  try {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    const token = await getSupabaseAccessToken().catch(() => null);
    if (token) headers.set('Authorization', `Bearer ${token}`);

    const response = await fetch('/api/feedback/submit', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: submission.message,
        page: submission.page,
        contact: submission.contact.trim() === '' ? null : submission.contact.trim(),
        appVersion: releaseLine(),
      }),
    });

    if (response.ok) return { sent: true };
    return { sent: false, reason: (await serverSentence(response)) ?? NOT_SENT };
  } catch {
    return { sent: false, reason: NOT_SENT };
  }
}
