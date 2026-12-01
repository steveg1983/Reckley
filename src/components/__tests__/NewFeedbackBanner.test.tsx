import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NewFeedbackBanner } from '../NewFeedbackBanner';
import { announceInboxChanged } from '../../services/feedbackInboxService';
import { registerSupabaseTokenGetter } from '../../lib/supabaseToken';

/**
 * THE STRIP THAT TELLS THE OWNER FEEDBACK IS WAITING (owner, 1 Dec 2026).
 * One account sees it, while a message is unopened. What is held here: it
 * takes no room for anybody else, it does not go on asking a server that has
 * said no, and it follows the inbox down to nothing.
 */

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

const show = (): HTMLElement =>
  render(
    <MemoryRouter>
      <NewFeedbackBanner />
    </MemoryRouter>
  ).container;

/** Let the promises a question hangs on run, without moving the clock. */
const settle = async (): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
};

describe('the new-feedback strip', () => {
  let fetchMock: ReturnType<typeof vi.fn<Fetch>>;

  beforeEach(() => {
    // The suite's setup has already pinned the date; start from real timers
    // so this file's own clock can be installed.
    vi.useRealTimers();
    vi.useFakeTimers();
    fetchMock = vi.fn<Fetch>(async () => json({ owner: true, new: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    registerSupabaseTokenGetter(async () => 'a-session-token');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    registerSupabaseTokenGetter(null);
  });

  it('tells the owner how many are new, and where to read them', async () => {
    show();
    await settle();

    expect(screen.getByRole('status')).toHaveTextContent('2 new feedback messages.');
    expect(screen.getByRole('link', { name: 'Read them' })).toHaveAttribute('href', '/feedback-inbox');
  });

  it('says one as one', async () => {
    fetchMock.mockResolvedValueOnce(json({ owner: true, new: 1 }));
    show();
    await settle();

    expect(screen.getByRole('status')).toHaveTextContent('1 new feedback message.');
    expect(screen.getByRole('link', { name: 'Read it' })).toBeInTheDocument();
  });

  it('draws nothing for the owner when nothing is new', async () => {
    fetchMock.mockResolvedValueOnce(json({ owner: true, new: 0 }));
    const container = show();
    await settle();

    expect(container).toBeEmptyDOMElement();
  });

  it('draws nothing for any other account, and never asks again', async () => {
    fetchMock.mockResolvedValue(json({ owner: false }));
    const container = show();
    await settle();
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    act(() => announceInboxChanged());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20 * 60_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks again when the inbox says a message changed, and goes when none is new', async () => {
    const container = show();
    await settle();
    expect(screen.getByRole('status')).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(json({ owner: true, new: 0 }));
    act(() => announceInboxChanged());
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks again while the window stays in view, so a message that arrives is seen', async () => {
    fetchMock.mockResolvedValueOnce(json({ owner: true, new: 0 }));
    show();
    await settle();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(screen.getByRole('status')).toHaveTextContent('2 new feedback messages.');
  });

  it('waits for a sign-in that has not finished, and asks once it has', async () => {
    registerSupabaseTokenGetter(null);
    const container = show();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();

    registerSupabaseTokenGetter(async () => 'a-session-token');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByRole('status')).toHaveTextContent('2 new feedback messages.');
  });

  it('keeps the last count when a later question fails', async () => {
    show();
    await settle();

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    act(() => announceInboxChanged());
    await settle();

    expect(screen.getByRole('status')).toHaveTextContent('2 new feedback messages.');
  });
});
