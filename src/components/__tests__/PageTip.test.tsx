import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PageTip from '../PageTip';
import { CONSENT_CHANGED_EVENT, setConsent } from '../../utils/consent';

describe('PageTip', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    // A tip stands down until the consent banner has been answered — see the
    // dedicated tests at the end. Every other test here is about the tip
    // itself, so it starts from a browser that has already chosen.
    setConsent('essential');
  });

  it('renders the tip with title and description', () => {
    render(
      <PageTip
        id="test-tip"
        title="Test Title"
        description="Test description text"
      />
    );
    expect(screen.getByText('Test Title')).toBeInTheDocument();
    expect(screen.getByText('Test description text')).toBeInTheDocument();
  });

  it('dismisses the tip when close button is clicked', () => {
    render(
      <PageTip
        id="test-tip"
        title="Test Title"
        description="Test description"
      />
    );
    const dismissButton = screen.getByLabelText('Dismiss tip');
    fireEvent.click(dismissButton);
    expect(screen.queryByText('Test Title')).not.toBeInTheDocument();
  });

  it('keeps a dismissal in the browser until the account can be asked', () => {
    render(
      <PageTip
        id="test-tip"
        title="Test Title"
        description="Test description"
      />
    );
    fireEvent.click(screen.getByLabelText('Dismiss tip'));
    expect(localStorage.getItem('pageTipDismissed_test-tip')).toBe('true');
  });

  it('does not render when previously dismissed', () => {
    localStorage.setItem('pageTipDismissed_test-tip', 'true');
    render(
      <PageTip
        id="test-tip"
        title="Test Title"
        description="Test description"
      />
    );
    expect(screen.queryByText('Test Title')).not.toBeInTheDocument();
  });

  // The `learnMoreUrl` prop was removed — none of the app's tips ever passed
  // one, so it was rendering-code nobody could reach. Replaces the old test
  // that asserted the "Learn more" link.
  it('renders no link, only the copy and the dismiss control', () => {
    render(
      <PageTip
        id="test-tip"
        title="Test Title"
        description="Test description"
      />
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText('Learn more')).not.toBeInTheDocument();
  });

  // Escapes the page-transition wrapper's transform, which would otherwise
  // make the tip's position:fixed resolve against the page CONTENT box.
  it('renders into document.body rather than in place', () => {
    const { container } = render(
      <PageTip id="test-tip" title="Test Title" description="Test description" />
    );
    expect(container).toBeEmptyDOMElement();
    expect(document.body).toContainElement(screen.getByText('Test Title'));
  });

  // Mobile: clear of the bottom nav (~78px) and its floating quick-action
  // button (to ~136px). Desktop placement is unchanged.
  it('sits above the mobile bottom navigation, unchanged on desktop', () => {
    render(<PageTip id="test-tip" title="Test Title" description="Test description" />);
    const panel = screen.getByText('Test Title').closest('div.fixed');
    expect(panel).not.toBeNull();
    expect(panel).toHaveClass('bottom-36');
    expect(panel).not.toHaveClass('bottom-0');
    expect(panel).toHaveClass('md:bottom-4', 'md:right-4');
  });

  // The id convention: bump the id when a tip's meaning changes and the
  // corrected tip is shown once more to someone who dismissed the old one.
  it('shows a corrected tip again once its id is bumped', () => {
    localStorage.setItem('pageTipDismissed_dashboard-welcome', 'true');
    render(
      <PageTip
        id="dashboard-welcome-2"
        title="Corrected Title"
        description="Corrected description"
      />
    );
    expect(screen.getByText('Corrected Title')).toBeInTheDocument();
  });

  // ── Deferring to the consent banner ──────────────────────────────────────
  // Both are fixed to the bottom of the viewport, and on a phone the banner is
  // tall enough that a tip above it covers the text explaining what is being
  // consented to. Consent is the more consequential decision, so it goes first.

  it('shows nothing while a consent choice is still outstanding', () => {
    localStorage.clear();
    render(<PageTip id="test-tip" title="Test Title" description="Test description" />);
    expect(screen.queryByText('Test Title')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Dismiss tip')).not.toBeInTheDocument();
  });

  it('appears as soon as consent is answered, without a reload', () => {
    localStorage.clear();
    render(<PageTip id="test-tip" title="Test Title" description="Test description" />);
    expect(screen.queryByText('Test Title')).not.toBeInTheDocument();

    // setConsent dispatches the event; a `storage` event would not fire in the
    // tab that made the choice, which is exactly the tab that needs to react.
    fireEvent(window, new CustomEvent(CONSENT_CHANGED_EVENT));
    setConsent('essential');
    fireEvent(window, new CustomEvent(CONSENT_CHANGED_EVENT));

    expect(screen.getByText('Test Title')).toBeInTheDocument();
  });
});
