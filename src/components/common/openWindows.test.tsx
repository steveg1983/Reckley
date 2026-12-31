/**
 * One press of Escape closes one thing: what is on top. Before 31 Dec 2026 it
 * closed every window at once, and closed the form round a list that had
 * already used the press to close itself.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Modal } from './Modal';
import MobileBottomSheet from '../MobileBottomSheet';

afterEach(() => { vi.restoreAllMocks(); });

const two = (closeOuter: () => void, closeInner: () => void, inner: boolean): React.JSX.Element => (
  <>
    <Modal isOpen onClose={closeOuter} title="The list">list</Modal>
    <Modal isOpen={inner} onClose={closeInner} title="The editor">editor</Modal>
  </>
);

describe('one window over another', () => {
  it('Escape closes the one on top, and the next press the one beneath', () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    const { rerender } = render(two(closeOuter, closeInner, false));
    rerender(two(closeOuter, closeInner, true));

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();

    rerender(two(closeOuter, closeInner, false));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closeOuter).toHaveBeenCalledTimes(1);
  });

  it('each is announced by its own title', () => {
    const { rerender } = render(two(vi.fn(), vi.fn(), false));
    rerender(two(vi.fn(), vi.fn(), true));
    expect(screen.getByRole('dialog', { name: 'The list' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'The editor' })).toBeInTheDocument();
  });

  it('lets the page scroll again when both close together', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const { rerender, unmount } = render(two(vi.fn(), vi.fn(), false));
    rerender(two(vi.fn(), vi.fn(), true));
    expect(document.body.style.position).toBe('fixed');
    unmount();
    expect(document.body.style.position).toBe('');
    expect(document.body.style.overflow).toBe('');
  });

  it('a window over the phone\'s sheet takes the press from it', () => {
    const closeSheet = vi.fn();
    const closeQuestion = vi.fn();
    const both = (asking: boolean): React.JSX.Element => (
      <>
        <MobileBottomSheet isOpen onClose={closeSheet} title="Add Transaction">form</MobileBottomSheet>
        <Modal isOpen={asking} onClose={closeQuestion} title="Two currencies">question</Modal>
      </>
    );
    const { rerender } = render(both(false));
    rerender(both(true));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closeQuestion).toHaveBeenCalledTimes(1);
    expect(closeSheet).not.toHaveBeenCalled();
  });
});

describe('a list inside a window', () => {
  it('a press that closed the list does not close the window', () => {
    const onClose = vi.fn();
    render(
      <Modal isOpen onClose={onClose} title="Edit">
        <input aria-label="Category" onKeyDown={(e) => { if (e.key === 'Escape') e.preventDefault(); }} />
        <input aria-label="Notes" />
      </Modal>
    );
    fireEvent.keyDown(screen.getByLabelText('Category'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
