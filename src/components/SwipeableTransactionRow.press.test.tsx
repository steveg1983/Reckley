/**
 * Opening a payment from the phone's list, however it is pressed.
 *
 * Every name and figure below is invented: this repo is public.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SwipeableTransactionRow } from './SwipeableTransactionRow';
import type { Transaction } from '../types';

const row: Transaction = {
  id: 'txn-card',
  date: new Date('2026-04-02'),
  description: 'Synthetic card row',
  amount: -18.25,
  type: 'expense',
  category: 'det-groceries',
  accountId: 'acc-a',
  cleared: false,
};
const onView = vi.fn();
const onEdit = vi.fn();
const text = (): HTMLElement => screen.getByText('Synthetic card row');
const card = (): HTMLElement => {
  const found = text().closest<HTMLElement>('[style*="translateX"]');
  if (!found) throw new Error('no card');
  return found;
};
const drag = (dx: number): void => {
  fireEvent.touchStart(text(), { touches: [{ clientX: 200, clientY: 100 }] });
  fireEvent.touchMove(text(), { touches: [{ clientX: 200 + dx, clientY: 100 }] });
  fireEvent.touchEnd(text(), { changedTouches: [{ clientX: 200 + dx, clientY: 100 }] });
};

describe('pressing a payment in the phone list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(
      <SwipeableTransactionRow transaction={row} formatCurrency={String} onView={onView} onEdit={onEdit} onDelete={vi.fn()} />
    );
  });

  it('opens it with a mouse', async () => {
    fireEvent.click(text());
    await waitFor(() => expect(onView).toHaveBeenCalledTimes(1));
  });

  it('opens it on a slow tap, and once', async () => {
    fireEvent.touchStart(text(), { touches: [{ clientX: 200, clientY: 100 }] });
    // The tests' clock stands still, so a slow tap has to be given its time.
    vi.setSystemTime(Date.now() + 260);
    fireEvent.touchEnd(text(), { changedTouches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.click(text());
    await waitFor(() => expect(onView).toHaveBeenCalledTimes(1));
  });

  it('shows Edit and Delete on a swipe left, and a tap puts the row back without opening it', async () => {
    drag(-120);
    await waitFor(() => expect(card().style.transform).toBe('translateX(-128px)'));
    fireEvent.touchStart(text(), { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(text(), { changedTouches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.click(text());
    await waitFor(() => expect(card().style.transform).toBe('translateX(0px)'));
    expect(onView).not.toHaveBeenCalled();
  });

  it('does not slide aside for an empty space on a swipe right', async () => {
    drag(120);
    await act(() => new Promise<void>(resolve => { setTimeout(resolve, 20); }));
    expect(card().style.transform).toBe('translateX(0px)');
  });

  it('does not open it a second time after a long press', async () => {
    fireEvent.touchStart(text(), { touches: [{ clientX: 200, clientY: 100 }] });
    await waitFor(() => expect(onEdit).toHaveBeenCalledTimes(1), { timeout: 1500 });
    fireEvent.touchEnd(text(), { changedTouches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.click(text());
    await act(() => new Promise<void>(resolve => { setTimeout(resolve, 20); }));
    expect(onView).not.toHaveBeenCalled();
  });
});
