import type { SupabaseClient } from '@supabase/supabase-js';
import { getOptionalEnv } from './env.js';
import type { PushNote } from './push.js';

/**
 * THE OWNER'S FEEDBACK INBOX (owner, 1 Dec 2026): the messages sent through
 * /feedback, read in the app, and a push to his phone when one arrives.
 *
 * It replaced having to start a program on one Mac to find out whether
 * anybody had written. The desk (`scripts/feedback-desk.mjs`) stays as a
 * spare.
 *
 * ── WHO THE OWNER IS ────────────────────────────────────────────────────────
 *
 * One account, named by FEEDBACK_OWNER_USER_ID: a `users.id`, set in Vercel
 * and nowhere in the repo. Everything here FAILS CLOSED on it. Unset, empty
 * or not a UUID means there is no owner: no account can read a message and no
 * push is sent. The feedback form itself is unaffected, and the messages wait
 * in the table.
 *
 * The check is made on the server against the id `requireAuth` took from a
 * verified session, never against anything the browser says about itself.
 * The table stays closed to every browser role; these functions read it with
 * the service role, behind that check.
 *
 * ── A MESSAGE IS A STRANGER'S TEXT ──────────────────────────────────────────
 *
 * Anybody can send one. It is handed to the page as JSON and drawn by React
 * as text, and nothing in it is followed, fetched or run. The push carries
 * none of it: a stranger's words do not go on a lock screen.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** The owner's `users.id`, or null when none is configured. */
export const feedbackOwnerId = (): string | null => {
  const value = (getOptionalEnv('FEEDBACK_OWNER_USER_ID') ?? '').trim();
  return isUuid(value) ? value.toLowerCase() : null;
};

export const isFeedbackOwner = (userId: string): boolean => {
  const owner = feedbackOwnerId();
  return owner !== null && userId.toLowerCase() === owner;
};

/**
 * What one signed-in account gets from the inbox endpoint.
 *
 *   allowed         the owner: everything.
 *   told-not-owner  anybody else asking only for the count: the one fact
 *                   that they are not the owner, and nothing about messages.
 *   refused         anybody else asking for anything else.
 */
export type InboxAccess = 'allowed' | 'told-not-owner' | 'refused';

export const inboxAccess = (userId: string, countOnly: boolean): InboxAccess => {
  if (isFeedbackOwner(userId)) return 'allowed';
  return countOnly ? 'told-not-owner' : 'refused';
};

/** The three a message can be in, as the table's constraint lists them. */
export const INBOX_STATUSES = ['new', 'read', 'done'] as const;
export type InboxStatus = (typeof INBOX_STATUSES)[number];

const isInboxStatus = (value: unknown): value is InboxStatus =>
  typeof value === 'string' && (INBOX_STATUSES as readonly string[]).includes(value);

export type InboxAction = { id: string; do: InboxStatus | 'delete' };

/** What the page may ask for, or a sentence saying why not. */
export const parseInboxAction = (body: unknown): { ok: true; action: InboxAction } | { ok: false; error: string } => {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'That request was not understood.' };
  const { id, action } = body as { id?: unknown; action?: unknown };
  if (!isUuid(id)) return { ok: false, error: 'That is not a message the inbox knows.' };
  if (action !== 'delete' && !isInboxStatus(action)) return { ok: false, error: 'The inbox does not know how to do that.' };
  return { ok: true, action: { id, do: action } };
};

export interface InboxMessage {
  id: string;
  sent: string;
  /** The sender's email when they were signed in, else empty. */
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

export const summariseInbox = (messages: ReadonlyArray<{ status: InboxStatus }>): InboxSummary => {
  const summary: InboxSummary = { all: messages.length, new: 0, read: 0, done: 0 };
  for (const message of messages) summary[message.status] += 1;
  return summary;
};

/** The lock-screen words for a new message. Never any of the message. */
export const feedbackNote = (): PushNote => ({
  title: 'New feedback',
  body: 'Somebody has sent a message through the feedback form.',
  url: '/feedback-inbox',
  collapseId: 'feedback',
  threadId: 'feedback',
});

interface FeedbackRow {
  id: string;
  created_at: string;
  user_id: string | null;
  message: string;
  page: string | null;
  contact: string | null;
  app_version: string | null;
  user_agent: string | null;
  status: string;
}

const COLUMNS = 'id, created_at, user_id, message, page, contact, app_version, user_agent, status';

/** The newest five hundred messages, each with its sender's email when it has a sender. */
export const listInbox = async (supabase: SupabaseClient): Promise<{ messages: InboxMessage[]; summary: InboxSummary }> => {
  const rows = await supabase.from('feedback').select(COLUMNS).order('created_at', { ascending: false }).limit(500);
  if (rows.error) throw new Error(`the messages could not be read: ${rows.error.message}`);
  const data = (rows.data ?? []) as FeedbackRow[];

  const senders = [...new Set(data.map(row => row.user_id).filter((id): id is string => id !== null))];
  const emails = new Map<string, string>();
  if (senders.length > 0) {
    const users = await supabase.from('users').select('id, email').in('id', senders);
    if (users.error) throw new Error(`the senders could not be read: ${users.error.message}`);
    for (const user of (users.data ?? []) as Array<{ id: string; email: string | null }>) {
      emails.set(user.id, user.email ?? '');
    }
  }

  const messages = data.map((row): InboxMessage => ({
    id: row.id,
    sent: row.created_at,
    account: row.user_id ? (emails.get(row.user_id) || '(an account with no email)') : '',
    contact: row.contact ?? '',
    page: row.page ?? '',
    appVersion: row.app_version ?? '',
    browser: row.user_agent ?? '',
    // A status the table's constraint does not allow cannot arrive; one that
    // somehow did is shown as new, which is the reading that hides nothing.
    status: isInboxStatus(row.status) ? row.status : 'new',
    message: row.message,
  }));
  return { messages, summary: summariseInbox(messages) };
};

/** How many messages nobody has opened yet. */
export const countNew = async (supabase: SupabaseClient): Promise<number> => {
  const { count, error } = await supabase.from('feedback').select('id', { count: 'exact', head: true }).eq('status', 'new');
  if (error) throw new Error(`the messages could not be counted: ${error.message}`);
  return count ?? 0;
};

export class NoSuchMessage extends Error {
  constructor() {
    super('There is no such message. It may already have been deleted.');
  }
}

/** Do one thing to one message. Throws NoSuchMessage when it is not there. */
export const actOnInbox = async (supabase: SupabaseClient, action: InboxAction, now: Date): Promise<void> => {
  const done =
    action.do === 'delete'
      ? await supabase.from('feedback').delete().eq('id', action.id).select('id')
      : await supabase
          .from('feedback')
          .update({ status: action.do, status_at: now.toISOString() })
          .eq('id', action.id)
          .select('id');
  if (done.error) throw new Error(`the message could not be changed: ${done.error.message}`);
  if ((done.data ?? []).length === 0) throw new NoSuchMessage();
};
