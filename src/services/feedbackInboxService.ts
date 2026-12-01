import { getSupabaseAccessToken } from '../lib/supabaseToken';

/**
 * The owner's feedback inbox, as the browser asks for it
 * (`api/feedback/inbox.ts`).
 *
 * Whether the person signed in is the owner is the SERVER's decision, made
 * against a verified session. Nothing here decides it: an account that is not
 * the owner is told so and is sent nothing else.
 */

export type InboxStatus = 'new' | 'read' | 'done';

export interface InboxMessage {
  id: string;
  sent: string;
  account: string;
  contact: string;
  page: string;
  appVersion: string;
  browser: string;
  status: InboxStatus;
  message: string;
}

export interface InboxSummary {
  all: number;
  new: number;
  read: number;
  done: number;
}

export type InboxRead =
  | { is: 'messages'; messages: InboxMessage[]; summary: InboxSummary }
  | { is: 'not-owner' }
  | { is: 'failed'; reason: string };

export type InboxActed = { done: true } | { done: false; reason: string };

/** `null`: signed in but not the owner, signed out, or the question failed. */
export type InboxCount = number | null;

const UNREACHABLE = 'The inbox could not be reached. Check your connection and try again.';

const authorised = async (): Promise<Headers | null> => {
  const token = await getSupabaseAccessToken().catch(() => null);
  if (!token) return null;
  return new Headers({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
};

const sentence = async (response: Response): Promise<string | null> => {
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

const isStatus = (value: unknown): value is InboxStatus => value === 'new' || value === 'read' || value === 'done';
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** One message as the server sent it, or null when it is not one. */
const readMessage = (value: unknown): InboxMessage | null => {
  if (typeof value !== 'object' || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.message !== 'string' || !isStatus(row.status)) return null;
  return {
    id: row.id,
    sent: text(row.sent),
    account: text(row.account),
    contact: text(row.contact),
    page: text(row.page),
    appVersion: text(row.appVersion),
    browser: text(row.browser),
    status: row.status,
    message: row.message,
  };
};

export async function readInbox(): Promise<InboxRead> {
  try {
    const headers = await authorised();
    if (!headers) return { is: 'not-owner' };
    const response = await fetch('/api/feedback/inbox', { headers });
    if (response.status === 401 || response.status === 403) return { is: 'not-owner' };
    if (!response.ok) return { is: 'failed', reason: (await sentence(response)) ?? UNREACHABLE };

    const body: unknown = await response.json();
    const held = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const messages = (Array.isArray(held.messages) ? held.messages : [])
      .map(readMessage)
      .filter((message): message is InboxMessage => message !== null);
    const summary = typeof held.summary === 'object' && held.summary !== null ? (held.summary as Record<string, unknown>) : {};
    return {
      is: 'messages',
      messages,
      summary: { all: count(summary.all), new: count(summary.new), read: count(summary.read), done: count(summary.done) },
    };
  } catch {
    return { is: 'failed', reason: UNREACHABLE };
  }
}

export async function actOnInbox(id: string, action: InboxStatus | 'delete'): Promise<InboxActed> {
  try {
    const headers = await authorised();
    if (!headers) return { done: false, reason: 'You are signed out. Sign in and try again.' };
    const response = await fetch('/api/feedback/inbox', { method: 'POST', headers, body: JSON.stringify({ id, action }) });
    if (response.ok) return { done: true };
    return { done: false, reason: (await sentence(response)) ?? UNREACHABLE };
  } catch {
    return { done: false, reason: UNREACHABLE };
  }
}

/**
 * What the server said when asked how many messages are new.
 *
 *   owner       this account is the owner, and this many are new.
 *   not-owner   the server answered, and this account is not the owner.
 *   no-session  nobody is signed in yet, so the server was not asked.
 *   failed      the question could not be put, or was not answered.
 *
 * The last two are kept apart from "not-owner" because they are worth asking
 * again, and "not-owner" never is.
 */
export type NewFeedbackAnswer =
  | { is: 'owner'; fresh: number }
  | { is: 'not-owner' }
  | { is: 'no-session' }
  | { is: 'failed' };

export async function askNewFeedback(): Promise<NewFeedbackAnswer> {
  try {
    const headers = await authorised();
    if (!headers) return { is: 'no-session' };
    const response = await fetch('/api/feedback/inbox?count=1', { headers });
    if (!response.ok) return { is: 'failed' };
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return { is: 'failed' };
    const held = body as Record<string, unknown>;
    return held.owner === true ? { is: 'owner', fresh: count(held.new) } : { is: 'not-owner' };
  } catch {
    return { is: 'failed' };
  }
}

/** How many messages are new, for the owner; null for anybody else. */
export async function countNewFeedback(): Promise<InboxCount> {
  const answer = await askNewFeedback();
  return answer.is === 'owner' ? answer.fresh : null;
}

/**
 * Said on the window when the inbox has changed a message, so that anything
 * showing the count of new ones asks again.
 */
export const INBOX_CHANGED_EVENT = 'reckley:feedback-inbox-changed';

export const announceInboxChanged = (): void => {
  window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
};
