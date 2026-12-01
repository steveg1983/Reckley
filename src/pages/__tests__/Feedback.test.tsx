import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Feedback from '../Feedback';
import { registerSupabaseTokenGetter } from '../../lib/supabaseToken';

/**
 * THE FEEDBACK FORM (owner, 1 Dec 2026), open to anybody. What it sends is
 * what it says it sends, a message that fails to send is still in the box,
 * and nobody needs to be signed in.
 */

const renderAt = (address: string): void => {
  render(
    <MemoryRouter initialEntries={[address]}>
      <Feedback />
    </MemoryRouter>
  );
};

const type = (label: RegExp | string, text: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
};

describe('the feedback form', () => {
  let fetchMock: ReturnType<typeof vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    registerSupabaseTokenGetter(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    registerSupabaseTokenGetter(null);
  });

  const sent = (): { headers: Headers; body: Record<string, unknown> } => {
    const [, init] = fetchMock.mock.calls[0] ?? [];
    return {
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    };
  };

  it('will not send an empty box', () => {
    renderAt('/feedback');

    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    type('Your message', '  ok  ');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    type('Your message', 'The register is quick.');
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('sends a visitor’s message with no sign-in, and says it was saved', async () => {
    renderAt('/feedback');
    type('Your message', '  I looked for a way to print a report.  ');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Sent. Thank you.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/feedback/submit');
    expect(sent().headers.has('Authorization')).toBe(false);
    expect(sent().body).toEqual({
      message: 'I looked for a way to print a report.',
      page: null,
      contact: null,
      appVersion: null,
    });
  });

  it('sends the page it was opened from, the address left, and the sign-in when there is one', async () => {
    registerSupabaseTokenGetter(async () => 'a-session-token');
    renderAt('/feedback?from=%2Fbudget');
    type('Your message', 'The pace line on a budget card is hard to read.');
    type(/Your email address/, ' reader@example.test ');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await screen.findByRole('status');
    expect(sent().headers.get('Authorization')).toBe('Bearer a-session-token');
    expect(sent().body).toMatchObject({ page: '/budget', contact: 'reader@example.test' });
  });

  it('says what is kept, and names the page only when there is one to keep', () => {
    renderAt('/feedback');
    const kept = screen.getByText(/What is kept with your message/);
    expect(kept).toHaveTextContent('No IP address is stored.');
    expect(kept).not.toHaveTextContent('the page you came from');
    expect(screen.getByRole('link', { name: 'privacy policy' })).toHaveAttribute('href', '/privacy');
  });

  it('keeps the message in the box when it could not be sent, and says the server’s own reason', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Too many requests, please try again shortly', code: 'rate_limited' }), { status: 429 })
    );
    renderAt('/feedback');
    type('Your message', 'A paragraph somebody took care over.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests, please try again shortly');
    expect(screen.getByLabelText('Your message')).toHaveValue('A paragraph somebody took care over.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the message when the network fails, and does not claim it was sent', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderAt('/feedback');
    type('Your message', 'A paragraph somebody took care over.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Your message was not sent. Check your connection and try again.');
    expect(screen.getByLabelText('Your message')).toHaveValue('A paragraph somebody took care over.');
  });

  it('refuses a message past the server’s limit before sending it', async () => {
    renderAt('/feedback');
    type('Your message', 'x'.repeat(4001));

    expect(screen.getByRole('alert')).toHaveTextContent('That is longer than 4,000 characters.');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
  });

  it('offers another once one is sent, with an empty box', async () => {
    renderAt('/feedback');
    type('Your message', 'First thought.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send another' }));

    expect(screen.getByLabelText('Your message')).toHaveValue('');
  });
});
