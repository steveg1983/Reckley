import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { ResponsiveModal } from './ResponsiveModal';
import { MOBILE_VIEWPORT_QUERY } from '../hooks/useMediaQuery';

/**
 * The form factor was read ONCE, in the render body, from
 * `window.innerWidth < 768` with nothing subscribed to it. So the component
 * was correct at mount and never again: rotate a phone and the sheet stayed a
 * sheet, drag a desktop window across 768 and the dialog kept whichever shape
 * it was born with. These tests are about the second reading, not the first.
 */

interface FakeMediaControl {
  /** Move the viewport across the breakpoint and notify subscribers. */
  setViewport: (matches: boolean) => void;
  /** How many live subscriptions the component is holding. */
  listenerCount: () => number;
}

/** A matchMedia whose answer this test can change, and which tells its subscribers. */
function installMatchMedia(initialMatches: boolean): FakeMediaControl {
  let matches = initialMatches;
  const listeners = new Set<() => void>();

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    // Only the phone query is driven here; anything else is simply not matched.
    get matches() {
      return query === MOBILE_VIEWPORT_QUERY ? matches : false;
    },
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
    dispatchEvent: vi.fn()
  }));

  return {
    setViewport: (next: boolean) => {
      matches = next;
      act(() => {
        listeners.forEach(listener => listener());
      });
    },
    listenerCount: () => listeners.size
  };
}

const originalMatchMedia = window.matchMedia;

describe('ResponsiveModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    document.body.style.overflow = '';
  });

  it('is a bottom sheet on a phone', () => {
    installMatchMedia(true);

    render(
      <ResponsiveModal isOpen onClose={vi.fn()} title="Add Transaction">
        <p>body</p>
      </ResponsiveModal>
    );

    expect(screen.getByRole('button', { name: 'Close bottom sheet' })).toBeInTheDocument();
  });

  it('is a centred dialog on a desktop', () => {
    installMatchMedia(false);

    render(
      <ResponsiveModal isOpen onClose={vi.fn()} title="Add Transaction">
        <p>body</p>
      </ResponsiveModal>
    );

    expect(screen.getByRole('button', { name: 'Close modal' })).toBeInTheDocument();
  });

  it('BECOMES a dialog when a phone is rotated past the breakpoint', () => {
    const { setViewport } = installMatchMedia(true);

    render(
      <ResponsiveModal isOpen onClose={vi.fn()} title="Add Transaction">
        <p>body</p>
      </ResponsiveModal>
    );

    expect(screen.getByRole('button', { name: 'Close bottom sheet' })).toBeInTheDocument();

    // The rotation. Nothing else re-renders — which is exactly why the old
    // snapshot never updated.
    setViewport(false);

    expect(screen.getByRole('button', { name: 'Close modal' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close bottom sheet' })).not.toBeInTheDocument();
  });

  it('BECOMES a sheet when a desktop window is dragged below the breakpoint', () => {
    const { setViewport } = installMatchMedia(false);

    render(
      <ResponsiveModal isOpen onClose={vi.fn()} title="Add Transaction">
        <p>body</p>
      </ResponsiveModal>
    );

    expect(screen.getByRole('button', { name: 'Close modal' })).toBeInTheDocument();

    setViewport(true);

    expect(screen.getByRole('button', { name: 'Close bottom sheet' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close modal' })).not.toBeInTheDocument();
  });

  it('mounts exactly ONE dialog at a time', () => {
    // Why this is a listener and not a CSS breakpoint: the two branches are
    // different components, each with its own focus trap and its own claim on
    // body scroll. Rendering both and hiding one would leave two modals over
    // one page, fighting.
    const { setViewport } = installMatchMedia(false);

    render(
      <ResponsiveModal isOpen onClose={vi.fn()} title="Add Transaction">
        <p>body</p>
      </ResponsiveModal>
    );

    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    setViewport(true);

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('unsubscribes when it unmounts, leaving no listener behind', () => {
    // A viewport listener that outlives its component is the leak this whole
    // change could plausibly have introduced: one per modal open, forever.
    const { listenerCount } = installMatchMedia(false);

    const { unmount } = render(
      <ResponsiveModal isOpen onClose={vi.fn()} title="Add Transaction">
        <p>body</p>
      </ResponsiveModal>
    );

    expect(listenerCount()).toBe(1);

    unmount();

    expect(listenerCount()).toBe(0);
  });
});

/**
 * THE SHEET'S OWN CHROME DECLARES WHAT IT IS (22 Aug, found while capturing
 * the FX dialog). The close button carried no type and so REPORTED
 * type="submit" — inert today, because the hosted form sits in the children
 * below the header, but one caller restructure away from the transaction
 * editor's stray-submitter bug (#375) landing on this surface. The spec pins
 * the declared type and that closing never submits a hosted form.
 */
describe('the sheet close button is not a submitter', () => {
  it('closes without submitting a hosted form', () => {
    installMatchMedia(true);
    const onClose = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());

    render(
      <ResponsiveModal isOpen onClose={onClose} title="Add Transaction">
        <form onSubmit={onSubmit}>
          <input aria-label="Amount" />
        </form>
      </ResponsiveModal>
    );

    const close = screen.getByRole('button', { name: 'Close bottom sheet' });
    expect((close as HTMLButtonElement).type).toBe('button');
    close.click();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/**
 * As the Add Transaction form calls it: what is typed lives in the caller, so
 * every letter renders the sheet again with a new handler and a new array.
 */
describe('typing into the sheet', () => {
  function Form({ onClosed = () => {} }: { onClosed?: () => void }): React.JSX.Element {
    const [text, setText] = React.useState('');
    const [open, setOpen] = React.useState(false);
    return (
      <div data-testid="page">
        <button onClick={() => setOpen(true)}>Add</button>
        <ResponsiveModal
          isOpen={open}
          onClose={() => { setOpen(false); onClosed(); }}
          title="Add Transaction"
          mobileSnapPoints={[0.5, 0.9]}
          mobileInitialSnapPoint={1}
        >
          <input aria-label="Description" value={text} onChange={e => setText(e.target.value)} />
          <button disabled={text === ''}>Save</button>
        </ResponsiveModal>
      </div>
    );
  }

  it('keeps the cursor in the box for every letter, spaces included', async () => {
    installMatchMedia(true);
    const onClosed = vi.fn();
    const user = userEvent.setup();
    render(<Form onClosed={onClosed} />);
    await user.click(screen.getByRole('button', { name: 'Add' }));

    const box = screen.getByLabelText('Description');
    await user.click(box);
    await user.keyboard('two coffees');

    expect(box).toHaveValue('two coffees');
    expect(box).toHaveFocus();
    expect(onClosed).not.toHaveBeenCalled();
  });

  it('keeps Tab inside, takes focus on opening and gives it back on closing', async () => {
    installMatchMedia(true);
    const user = userEvent.setup();
    render(<Form />);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('dialog')).toHaveFocus();

    await user.type(screen.getByLabelText('Description'), 'x');
    screen.getByRole('button', { name: 'Save' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close bottom sheet' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus();
  });

  it('is drawn over the page, not inside it, so nothing pinned can cover it', async () => {
    installMatchMedia(true);
    const user = userEvent.setup();
    render(<Form />);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const sheet = screen.getByRole('dialog');
    expect(screen.getByTestId('page')).not.toContainElement(sheet);
    expect(sheet.parentElement).toBe(document.body);
  });
});
