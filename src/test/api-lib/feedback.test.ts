import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  FEEDBACK_CONTACT_MAX,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_PAGE_MAX,
  FEEDBACK_VERSION_MAX,
  parseFeedback,
} from '../../../api/_lib/feedback';

/**
 * WHAT A FEEDBACK MESSAGE MAY BE. The endpoint behind this is the one a
 * stranger may write through without signing in, so its bounds are the whole
 * of its defence after the rate limit.
 */
describe('parseFeedback', () => {
  it('takes a message alone, trimmed, with everything else empty', () => {
    expect(parseFeedback({ message: '  The register is quick.  ' })).toEqual({
      ok: true,
      draft: { message: 'The register is quick.', page: null, contact: null, appVersion: null },
    });
  });

  it('keeps the page, the address and the version a person sent', () => {
    expect(parseFeedback({
      message: 'Budgets page: the pace line is hard to read.',
      page: '/budget',
      contact: ' reader@example.test ',
      appVersion: '1.4.5 (abc1234)',
    })).toEqual({
      ok: true,
      draft: {
        message: 'Budgets page: the pace line is hard to read.',
        page: '/budget',
        contact: 'reader@example.test',
        appVersion: '1.4.5 (abc1234)',
      },
    });
  });

  it('reads an empty optional field as not given', () => {
    const parsed = parseFeedback({ message: 'Fine so far.', page: '', contact: '   ', appVersion: null });
    expect(parsed).toEqual({
      ok: true,
      draft: { message: 'Fine so far.', page: null, contact: null, appVersion: null },
    });
  });

  it.each([
    ['nothing at all', undefined],
    ['a string', 'hello there'],
    ['a list', [{ message: 'hello there' }]],
    ['no message', { page: '/budget' }],
    ['a message that is not text', { message: 42 }],
    ['a message of spaces', { message: '     ' }],
    ['a message too short to mean anything', { message: 'ok' }],
  ])('refuses %s', (_name, body) => {
    const parsed = parseFeedback(body);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.code).toBe('invalid_feedback');
  });

  it('refuses a message past the limit, and says the limit', () => {
    const parsed = parseFeedback({ message: 'x'.repeat(FEEDBACK_MESSAGE_MAX + 1) });
    expect(parsed).toEqual({
      ok: false,
      code: 'invalid_feedback',
      error: `That is longer than ${FEEDBACK_MESSAGE_MAX} characters. Shorten it and send again.`,
    });
    expect(parseFeedback({ message: 'x'.repeat(FEEDBACK_MESSAGE_MAX) }).ok).toBe(true);
  });

  it('refuses a page that is not an app path, or is too long to be one', () => {
    expect(parseFeedback({ message: 'A message.', page: 'https://elsewhere.example/steal' }).ok).toBe(false);
    expect(parseFeedback({ message: 'A message.', page: `/${'a'.repeat(FEEDBACK_PAGE_MAX)}` }).ok).toBe(false);
    expect(parseFeedback({ message: 'A message.', page: 7 }).ok).toBe(false);
  });

  it('refuses an address that is not one, in words the person can act on', () => {
    for (const contact of ['not an address', 'two@@example.test', 'nodot@example', `${'a'.repeat(FEEDBACK_CONTACT_MAX)}@example.test`]) {
      const parsed = parseFeedback({ message: 'A message.', contact });
      expect([contact, parsed.ok]).toEqual([contact, false]);
      if (!parsed.ok) expect(parsed.error).toBe('That does not look like an email address. Correct it, or leave it empty.');
    }
  });

  it('cuts a long version line short, because it is ours and not the person’s to correct', () => {
    const parsed = parseFeedback({ message: 'A message.', appVersion: 'v'.repeat(FEEDBACK_VERSION_MAX + 40) });
    expect(parsed.ok && parsed.draft.appVersion?.length).toBe(FEEDBACK_VERSION_MAX);
  });
});

/**
 * The table repeats the endpoint's bounds, for a row that arrives some other
 * way. Two lists of the same numbers drift; this reads both.
 */
describe('the feedback table and the endpoint agree on the bounds', () => {
  const migration = readFileSync('supabase/migrations/20261201120000_feedback.sql', 'utf8');
  const handler = readFileSync('api/feedback/submit.ts', 'utf8');

  it('holds the same limits in the migration as in the parser', () => {
    expect(migration).toContain(`char_length(message) BETWEEN 3 AND ${FEEDBACK_MESSAGE_MAX}`);
    expect(migration).toContain(`char_length(page) <= ${FEEDBACK_PAGE_MAX}`);
    expect(migration).toContain(`char_length(contact) <= ${FEEDBACK_CONTACT_MAX}`);
    expect(migration).toContain(`char_length(app_version) <= ${FEEDBACK_VERSION_MAX}`);
  });

  it('keeps the table to the server: RLS on, no policy, no grant to the browser roles', () => {
    expect(migration).toContain('ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;');
    expect(migration).toContain('REVOKE ALL ON TABLE public.feedback FROM PUBLIC, anon, authenticated;');
    expect(migration).not.toMatch(/CREATE POLICY/);
  });

  it('limits by address before it reads the message, and stores no IP address', () => {
    expect(handler.indexOf('applyRateLimit')).toBeGreaterThan(-1);
    expect(handler.indexOf('applyRateLimit(')).toBeLessThan(handler.indexOf('parseFeedback(req.body)'));
    expect(handler).not.toMatch(/x-forwarded-for|remoteAddress|ip_address/);
    // The table's columns, by name: a new one has to be added here on purpose.
    const table = migration.slice(migration.indexOf('CREATE TABLE public.feedback ('), migration.indexOf('CONSTRAINT feedback_message_bounds'));
    const columns = [...table.matchAll(/^ {2}([a-z_]+)\s+(?:uuid|timestamptz|text)\b/gm)].map(match => match[1]);
    expect(columns).toEqual([
      'id', 'created_at', 'user_id', 'message', 'page', 'contact', 'app_version', 'user_agent', 'status', 'status_at',
    ]);
  });
});
