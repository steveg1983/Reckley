import { useLayoutEffect } from 'react';

/**
 * How far everything pinned to the top of the window has to move down to clear
 * the demo banner.
 *
 * WHY a CSS variable rather than a shared constant: the banner is the only
 * thing that knows how tall it is. Its height comes from its own text at
 * whatever the viewport width happens to be, so a hard-coded 40px would be a
 * guess that goes wrong the first time the copy wraps. Publishing the measured
 * height means the headers offset by exactly the right amount and, crucially,
 * the variable is simply ABSENT outside demo mode — every consumer falls back
 * to 0px and the normal layout is untouched.
 */
const BANNER_HEIGHT_VAR = '--wt-demo-banner-height';

/**
 * Publish a top banner's measured height for as long as it is showing, so the
 * headers move down by exactly that much. Shared with the plan-ended banner
 * (PlanEndedBanner), which takes the same strip when demo mode does not: the
 * layout knows one banner, and whichever is showing tells it how tall it is.
 */
export function useTopBannerHeight(bannerRef: React.RefObject<HTMLDivElement | null>, active: boolean): void {
  useLayoutEffect((): (() => void) | undefined => {
    const banner = bannerRef.current;
    if (!active || banner === null) return undefined;

    const root = document.documentElement;
    const publishHeight = (): void => {
      root.style.setProperty(BANNER_HEIGHT_VAR, `${banner.offsetHeight}px`);
    };

    // Measured in a layout effect, before paint, so the headers are already in
    // the right place on the first frame rather than jumping down after it.
    publishHeight();
    const observer = new ResizeObserver(publishHeight);
    observer.observe(banner);

    return (): void => {
      observer.disconnect();
      root.style.removeProperty(BANNER_HEIGHT_VAR);
    };
  }, [active, bannerRef]);
}
