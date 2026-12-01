import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import FeedbackInbox from '../FeedbackInbox';
import FeedbackInboxLink from '../../components/settings/FeedbackInboxLink';
import { registerSupabaseTokenGetter } from '../../lib/supabaseToken';

/**
 * THE FEEDBACK INBOX (owner, 1 Dec 2026). Who may read it is the server's
 * decision; what this holds is that the page shows nothing it was refused,
 * that a stranger's text stays text, and that deleting takes two presses.
 */

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

const MESSAGES = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    sent: '2026-12-01T20:17:00.000Z',
    account: '',
    contact: 'reader@example.test',
    page: '/budget',
    appVersion: 'Build abc1234',
    browser: 'A browser',
    status: 'new',
    message: 'First line.\n<img src=x onerror="alert(1)"> https://elsewhere.example',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    sent: '2026-11-30T09:00:00.000Z',
    account: 'someone@example.test',
    contact: '',
    page: '',
    appVersion: '',
    browser: '',
    status: 'done',
    message: 'An older one, dealt with.',
  },
];

const inbox = () => json({ messages: MESSAGES, summary: { all: 2, new: 1, read: 0, done: 1 } });

const show = (): void => {
  render(
    <MemoryRouter initialEntries={['/feedback-inbox']}>
      <FeedbackInbox />
    </MemoryRouter>
  );
};

describe('the feedback inbox', () => {
  let fetchMock: ReturnType<typeof vi.fn<Fetch>>;

  beforeEach(() => {
    fetchMock = vi.fn<Fetch>(async () => inbox());
    vi.stubGlobal('fetch', fetchMock);
    registerSupabaseTokenGetter(async () => 'a-session-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    registerSupabaseTokenGetter(null);
  });

  it('shows an account the server refused that the address has nothing for it', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'This page is not part of your account.', code: 'not_owner' }, 403));
    show();

    expect(await screen.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'the feedback form is here' })).toHaveAttribute('href', '/feedback');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('asks nothing of the server when nobody is signed in', async () => {
    registerSupabaseTokenGetter(null);
    show();

    expect(await screen.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks with the session, and lists what is still to deal with', async () => {
    show();

    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe('Bearer a-session-token');
    expect(within(items[0]).getByText('Not signed in')).toBeInTheDocument();
    expect(within(items[0]).getByText('Reply to: reader@example.test')).toBeInTheDocument();
    expect(within(items[0]).getByText('From: /budget')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'To deal with (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Done (1)' })).toBeInTheDocument();
  });

  it('draws a stranger’s message as text: no image, no link, no markup', async () => {
    show();

    const item = (await screen.findAllByRole('listitem'))[0];
    expect(within(item).getByText(/<img src=x onerror="alert\(1\)"> https:\/\/elsewhere\.example/)).toBeInTheDocument();
    expect(item.querySelector('img')).toBeNull();
    expect(item.querySelector('a')).toBeNull();
  });

  it('shows the done ones under their own heading, with who sent them', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Done (1)' }));

    const item = screen.getByRole('listitem');
    expect(within(item).getByText('Account: someone@example.test')).toBeInTheDocument();
    expect(within(item).getByRole('button', { name: 'Reopen' })).toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: 'Done' })).not.toBeInTheDocument();
  });

  it('marks one read, and reads the list again', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark read' }));

    await screen.findAllByRole('listitem');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const [, init] = fetchMock.mock.calls[1] ?? [];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ id: MESSAGES[0].id, action: 'read' });
  });

  it('deletes only on the second press, and can be talked out of it', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    expect(screen.getByText('Delete this message for good? It cannot be brought back.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ id: MESSAGES[0].id, action: 'delete' });
  });

  it('says the server’s reason when something could not be done', async () => {
    show();
    await screen.findAllByRole('listitem');
    fetchMock.mockResolvedValueOnce(json({ error: 'There is no such message. It may already have been deleted.' }, 404));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('There is no such message. It may already have been deleted.');
  });

  it('says so when the inbox could not be read, and offers another go', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent('The inbox could not be reached.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByRole('listitem')).toHaveLength(1);
  });
});

describe('the Settings link to it', () => {
  let fetchMock: ReturnType<typeof vi.fn<Fetch>>;

  const showLink = (): HTMLElement =>
    render(
      <MemoryRouter>
        <FeedbackInboxLink />
      </MemoryRouter>
    ).container;

  beforeEach(() => {
    fetchMock = vi.fn<Fetch>(async () => json({ owner: true, new: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    registerSupabaseTokenGetter(async () => 'a-session-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    registerSupabaseTokenGetter(null);
  });

  it('shows the owner the link and how many are new', async () => {
    showLink();

    expect(await screen.findByRole('link', { name: 'Feedback inbox' })).toHaveAttribute('href', '/feedback-inbox');
    expect(screen.getByText('2 new')).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/feedback/inbox?count=1');
  });

  it('says nothing is new when nothing is', async () => {
    fetchMock.mockResolvedValueOnce(json({ owner: true, new: 0 }));
    showLink();

    expect(await screen.findByText('Nothing new')).toBeInTheDocument();
  });

  it('draws nothing for an account that is not the owner', async () => {
    fetchMock.mockResolvedValueOnce(json({ owner: false }));
    const container = showLink();

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing, and asks nothing, when nobody is signed in', async () => {
    registerSupabaseTokenGetter(null);
    const container = showLink();

    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
});
