import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  feedbackNote,
  feedbackOwnerId,
  inboxAccess,
  INBOX_STATUSES,
  isFeedbackOwner,
  parseInboxAction,
  summariseInbox,
} from '../../../api/_lib/feedback-inbox';
import { FEEDBACK_STATUSES } from '../../../scripts/feedback-core.mjs';

/**
 * THE OWNER'S FEEDBACK INBOX (owner, 1 Dec 2026). The messages are other
 * people's words and addresses, read with the service role, so who may read
 * them is the whole of this file's subject: one account, named in the
 * environment, and nobody when it is not named.
 */

const OWNER = 'a1b2c3d4-0000-4000-8000-00000000000a';
const OTHER = 'a1b2c3d4-0000-4000-8000-00000000000b';

const setOwner = (value: string | undefined): void => {
  if (value === undefined) delete process.env.FEEDBACK_OWNER_USER_ID;
  else process.env.FEEDBACK_OWNER_USER_ID = value;
};

afterEach(() => setOwner(undefined));

describe('who the owner is', () => {
  it('is the account the environment names, whatever its letters’ case', () => {
    setOwner(` ${OWNER.toUpperCase()} `);
    expect(feedbackOwnerId()).toBe(OWNER);
    expect(isFeedbackOwner(OWNER)).toBe(true);
    expect(isFeedbackOwner(OTHER)).toBe(false);
  });

  it('is nobody when the environment names nobody, or names something that is not an account', () => {
    for (const unset of [undefined, '', '   ', 'true', '*', 'owner@example.test', `${OWNER},${OTHER}`]) {
      setOwner(unset);
      expect([unset, feedbackOwnerId()]).toEqual([unset, null]);
      expect([unset, isFeedbackOwner(OWNER)]).toEqual([unset, false]);
      // An empty id must not match an empty setting.
      expect([unset, isFeedbackOwner('')]).toEqual([unset, false]);
    }
  });
});

describe('what an account gets from the endpoint', () => {
  it('gives the owner everything', () => {
    setOwner(OWNER);
    expect(inboxAccess(OWNER, false)).toBe('allowed');
    expect(inboxAccess(OWNER, true)).toBe('allowed');
  });

  it('tells anybody else only that they are not the owner, and only when they ask for the count', () => {
    setOwner(OWNER);
    expect(inboxAccess(OTHER, true)).toBe('told-not-owner');
    expect(inboxAccess(OTHER, false)).toBe('refused');
  });

  it('allows nobody when no owner is configured', () => {
    expect(inboxAccess(OWNER, false)).toBe('refused');
    expect(inboxAccess(OWNER, true)).toBe('told-not-owner');
  });

  it('is asked before the handler reads a single message', () => {
    const handler = readFileSync('api/feedback/inbox.ts', 'utf8');
    const asked = handler.indexOf('inboxAccess(auth.userId');
    expect(asked).toBeGreaterThan(handler.indexOf('await requireAuth(req)'));
    for (const reading of ['getServiceRoleSupabase()', 'listInbox(', 'countNew(', 'actOnInbox(']) {
      expect([reading, handler.lastIndexOf(reading) > asked]).toEqual([reading, true]);
    }
  });
});

describe('what the page may ask for', () => {
  it('takes a status the table has, or delete, for a message id', () => {
    expect(parseInboxAction({ id: OTHER, action: 'done' })).toEqual({ ok: true, action: { id: OTHER, do: 'done' } });
    expect(parseInboxAction({ id: OTHER, action: 'delete' })).toEqual({ ok: true, action: { id: OTHER, do: 'delete' } });
  });

  it('refuses anything else in words', () => {
    expect(parseInboxAction(null)).toEqual({ ok: false, error: 'That request was not understood.' });
    expect(parseInboxAction({ id: 'all', action: 'delete' })).toEqual({ ok: false, error: 'That is not a message the inbox knows.' });
    expect(parseInboxAction({ id: `${OTHER}' or true`, action: 'delete' }).ok).toBe(false);
    expect(parseInboxAction({ id: OTHER, action: 'archived' })).toEqual({ ok: false, error: 'The inbox does not know how to do that.' });
    expect(parseInboxAction({ id: OTHER }).ok).toBe(false);
  });

  it('knows the statuses the desk and the table know', () => {
    expect([...INBOX_STATUSES]).toEqual([...FEEDBACK_STATUSES]);
    const migration = readFileSync('supabase/migrations/20261201120000_feedback.sql', 'utf8');
    expect(migration).toContain("status IN ('new', 'read', 'done')");
  });

  it('counts each status and the whole', () => {
    expect(summariseInbox([{ status: 'new' }, { status: 'new' }, { status: 'read' }, { status: 'done' }]))
      .toEqual({ all: 4, new: 2, read: 1, done: 1 });
  });
});

describe('the push', () => {
  it('says a message arrived and carries none of it', () => {
    // The note is built from nothing: there is no message to leak into it.
    expect(feedbackNote.length).toBe(0);
    expect(feedbackNote()).toEqual({
      title: 'New feedback',
      body: 'Somebody has sent a message through the feedback form.',
      url: '/feedback-inbox',
      collapseId: 'feedback',
      threadId: 'feedback',
    });
  });

  it('opens a page the app has', () => {
    expect(readFileSync('src/App.tsx', 'utf8')).toContain('path="feedback-inbox"');
  });

  it('is sent after the message is saved, and cannot fail it', () => {
    const submit = readFileSync('api/feedback/submit.ts', 'utf8');
    expect(submit.indexOf('await tellTheOwner(userId)')).toBeGreaterThan(submit.indexOf(".from('feedback')"));
    const teller = submit.slice(submit.indexOf('const tellTheOwner'), submit.indexOf('async function handler'));
    expect(teller).toMatch(/try \{[\s\S]*notifyUser\([\s\S]*\} catch/);
    // The owner writing to himself is not news to him.
    expect(teller).toContain('senderId === owner');
  });
});
