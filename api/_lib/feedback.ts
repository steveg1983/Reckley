/**
 * What a feedback message may be, decided in one place.
 *
 * The endpoint (`api/feedback/submit.ts`) is the first in this app that a
 * stranger may write to without signing in: the public demo and the public
 * pages offer it, because the people whose opinion is hardest to get are the
 * ones who looked and left. So everything it accepts is bounded here, and the
 * table's own CHECK constraints (migration 20261201120000) repeat the bounds
 * for a row that arrives some other way.
 *
 * Nothing here trusts the page that sent it. `page` is where the person said
 * they were, kept as text for the owner to read and never followed; `contact`
 * is an address they chose to leave, and is not checked beyond its shape,
 * because nothing is sent to it by this code.
 */

export const FEEDBACK_MESSAGE_MAX = 4000;
export const FEEDBACK_MESSAGE_MIN = 3;
export const FEEDBACK_PAGE_MAX = 300;
export const FEEDBACK_CONTACT_MAX = 320;
export const FEEDBACK_VERSION_MAX = 80;
export const FEEDBACK_AGENT_MAX = 300;

export interface FeedbackDraft {
  message: string;
  /** The app path the person was on, or null when they did not come from one. */
  page: string | null;
  /** An address to reply to, only if they left one. */
  contact: string | null;
  /** The build that sent it (`lib/appRelease`), for telling an old fault from a new one. */
  appVersion: string | null;
}

export type FeedbackParse =
  | { ok: true; draft: FeedbackDraft }
  | { ok: false; error: string; code: 'invalid_feedback' };

const refuse = (error: string): FeedbackParse => ({ ok: false, error, code: 'invalid_feedback' });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A string field that may be absent: trimmed, and null when empty. */
const optionalText = (value: unknown): string | null | undefined => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** One `@` with something either side and a dot after it. A shape, not a proof. */
const looksLikeAnAddress = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export function parseFeedback(body: unknown): FeedbackParse {
  if (!isRecord(body)) return refuse('Send the message as JSON.');

  if (typeof body.message !== 'string') return refuse('Write a message first.');
  const message = body.message.trim();
  if (message.length < FEEDBACK_MESSAGE_MIN) return refuse('Write a message first.');
  if (message.length > FEEDBACK_MESSAGE_MAX) {
    return refuse(`That is longer than ${FEEDBACK_MESSAGE_MAX} characters. Shorten it and send again.`);
  }

  const page = optionalText(body.page);
  if (page === undefined || (page !== null && (!page.startsWith('/') || page.length > FEEDBACK_PAGE_MAX))) {
    return refuse('The page this was sent from could not be read.');
  }

  const contact = optionalText(body.contact);
  if (contact === undefined || (contact !== null && (contact.length > FEEDBACK_CONTACT_MAX || !looksLikeAnAddress(contact)))) {
    return refuse('That does not look like an email address. Correct it, or leave it empty.');
  }

  const appVersion = optionalText(body.appVersion);
  if (appVersion === undefined) return refuse('The app version could not be read.');

  return {
    ok: true,
    draft: {
      message,
      page,
      contact,
      appVersion: appVersion === null ? null : appVersion.slice(0, FEEDBACK_VERSION_MAX)
    }
  };
}
