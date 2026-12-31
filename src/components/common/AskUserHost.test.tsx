import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AskUserHost from './AskUserHost';
import { Modal } from './Modal';
import { askToConfirm, declineOnLeaving, tellUser } from '../../utils/askUser';

const QUESTION = { title: 'Delete thing', body: 'Delete the thing?', confirmLabel: 'Delete', destructive: true };

function ask(): Promise<boolean> {
  let answer: Promise<boolean> = Promise.resolve(false);
  act(() => { answer = askToConfirm(QUESTION); });
  return answer;
}

afterEach(cleanup);

describe('askToConfirm', () => {
  it('is yes only when the button that goes ahead is pressed', async () => {
    render(<AskUserHost />);
    const yes = ask();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await expect(yes).resolves.toBe(true);

    const no = ask();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(no).resolves.toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('starts on Cancel, and Tab stays inside the question', () => {
    render(<AskUserHost />);
    void ask();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Delete' }), { key: 'Tab' });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
  });

  it('Escape answers no, and leaves the window underneath open', async () => {
    const onClose = vi.fn();
    render(<><Modal isOpen onClose={onClose} title="Underneath">x</Modal><AskUserHost /></>);
    const answer = ask();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' });
    await expect(answer).resolves.toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is no when the person leaves the page, and a message stays', async () => {
    render(<AskUserHost />);
    const answer = ask();
    act(() => declineOnLeaving());
    await expect(answer).resolves.toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    act(() => tellUser('Not saved', 'Try again.'));
    act(() => declineOnLeaving());
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  });

  it('is no when a second question replaces it, or the screen goes away', async () => {
    const { unmount } = render(<AskUserHost />);
    const first = ask();
    const second = ask();
    await expect(first).resolves.toBe(false);
    unmount();
    await expect(second).resolves.toBe(false);
  });

  it('is no when there is nothing on screen to ask with', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(askToConfirm(QUESTION)).resolves.toBe(false);
    vi.restoreAllMocks();
  });
});

describe('tellUser', () => {
  it('has one button, which puts it away', () => {
    render(<AskUserHost />);
    act(() => tellUser('That did not work', 'Nothing was downloaded.'));
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
