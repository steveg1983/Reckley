import React, { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTopBannerHeight } from '../hooks/useTopBannerHeight';
import { isDemoMode } from '../utils/demoMode';
import { sidePadding } from './layout/chromeOffsets';

/**
 * Put `demo=true` back on an address that lost it.
 *
 * The page is a demo whatever its address says (utils/runtimeMode,
 * isDemoSession), so this is not what keeps the demo alive. It is what keeps
 * the address TRUE: a reload restarts the demo at the page the visitor was on,
 * as the banner promises, and the handful of components that still read the
 * flag from the address read the right answer. Replaces the history entry, so
 * Back does not land on the flagless twin and come straight back here.
 */
function useDemoFlagOnAddress(active: boolean): void {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === 'true') return;
    params.set('demo', 'true');
    navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash }, { replace: true });
  }, [active, location.pathname, location.search, location.hash, navigate]);
}

export const DemoModeIndicator: React.FC = () => {
  const bannerRef = useRef<HTMLDivElement>(null);
  const active = isDemoMode();

  useTopBannerHeight(bannerRef, active);
  useDemoFlagOnAddress(active);

  if (!active) {
    return null;
  }

  return (
    <div
      ref={bannerRef}
      // z-30, BELOW the app header's z-40. The banner used to sit at z-50 over
      // a fixed z-40 header, which put an opaque yellow bar across the whole
      // top of the app: in demo mode the notification bell and the global
      // search box were not merely hidden, they swallowed every click aimed at
      // them. Now the header is offset clear of the banner instead of fighting
      // it for the same strip of screen, so the two no longer overlap at all
      // and the stacking order is just a belt-and-braces tiebreak.
      //
      // Navy with a 3px gold mark, not a gold bar: this is ENVIRONMENT STATUS,
      // and a full-bleed gold strip above every screen was the loudest amber
      // in the product — including on Reconciliation, where amber is a
      // reserved word meaning "your next move". The gold survives as a sliver
      // of identity; the banner itself joins the app's own chrome.
      // `padding-top` from the status-bar inset rather than a `top` offset, so
      // the bar's own colour fills the strip behind the clock and the battery
      // instead of leaving a white gap above it. In a browser tab the inset is
      // 0px and this is exactly the bar that shipped; on a home screen it is
      // what stops the banner rendering underneath the status bar — see
      // TOP_CHROME_OFFSET in Layout, and note the height this component
      // publishes is measured AFTER this padding, so everything below still
      // clears it.
      style={{ paddingTop: 'calc(var(--wt-status-bar-inset, 0px) + 0.5rem)', ...sidePadding('1rem') }}
      className="fixed top-0 left-0 right-0 z-30 bg-secondary text-white border-l-[3px] border-accent text-center py-2"
    >
      {/* What a stranger needs to know, in the order they need it: this is
          not their money, nothing they do here is kept, and where to go for
          the real thing. Both links are plain ones on purpose: leaving the
          demo is a page load, which is what drops the sample from memory
          (services/storageAdapter). */}
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold">Demo</span>
        {/* On a phone the full sentence ran to four lines above every screen
            (seen on the first preview, 1 Dec 2026). The short one carries the
            part that matters before a visitor types anything. */}
        <span className="hidden sm:inline">A sample ledger. Change anything: nothing is saved, and a reload starts it again.</span>
        <span className="sm:hidden">A sample: nothing is saved.</span>
        <a href="/" className="inline-flex items-center underline hover:no-underline">
          Create an account
        </a>
        <a href="/" className="inline-flex items-center underline hover:no-underline">
          Leave the demo
        </a>
      </div>
    </div>
  );
};

export default DemoModeIndicator;
