import { useRef, useEffect, useCallback, useState } from 'react';

interface SwipeHandlers {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onLongPress?: () => void;
}

interface TouchPoint {
  x: number;
  y: number;
  time: number;
}

/** How far a finger goes before it is a swipe, in pixels. */
const THRESHOLD = 50;
/** Or how fast, in pixels a millisecond. */
const VELOCITY = 0.3;
/** Less movement than this is a finger that stayed where it was. */
const DELTA = 10;
/** A press this short, in one place, is a tap: the row's own click. */
const TAP_MS = 200;
const LONG_PRESS_MS = 500;

/** A swipe to either side and a long press, on one element. */
export function useSwipeGestures<T extends HTMLElement = HTMLElement>(
  handlers: SwipeHandlers
): { ref: React.RefObject<T>; isSwipe: boolean } {
  // isSwipe is the only gesture fact kept in React state, and it flips at most
  // once per gesture. Live progress (distance, direction) used to live here
  // too, and `setSwipeDistance` ran on every touchmove — so every frame of
  // every finger drag re-rendered whatever component called this hook. Layout
  // called it, so that was the entire app shell re-rendering at touch
  // frequency: the main thread never got to paint, and iOS showed white until
  // the finger came off.
  const [isSwipe, setIsSwipe] = useState(false);

  const touchStart = useRef<TouchPoint | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout>>();
  const elementRef = useRef<T>(null);

  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      touchStart.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };

      longPressTimer.current = setTimeout(() => {
        if (handlers.onLongPress && touchStart.current) {
          handlers.onLongPress();
          touchStart.current = null; // Prevent swipe after long press
        }
      }, LONG_PRESS_MS);
    }

    setIsSwipe(false);
  }, [handlers]);

  const handleTouchMove = useCallback((e: TouchEvent) => {
    clearTimeout(longPressTimer.current);
    if (e.touches.length !== 1 || !touchStart.current) return;

    const touch = e.touches[0];
    const dx = touch.clientX - touchStart.current.x;
    const dy = touch.clientY - touchStart.current.y;
    // Setting the same value again is a no-op in React, so this costs one
    // render per gesture rather than one per frame.
    if (Math.hypot(dx, dy) > DELTA) setIsSwipe(true);
  }, []);

  const handleTouchEnd = useCallback((e: TouchEvent) => {
    clearTimeout(longPressTimer.current);
    if (!touchStart.current) return;

    if (e.changedTouches.length === 1) {
      const touch = e.changedTouches[0];
      const duration = Date.now() - touchStart.current.time;
      const dx = touch.clientX - touchStart.current.x;
      const dy = touch.clientY - touchStart.current.y;
      const distance = Math.hypot(dx, dy);

      const isTap = distance < DELTA && duration < TAP_MS;
      const isFarOrFast = distance > THRESHOLD
        || Math.abs(dx / duration) > VELOCITY
        || Math.abs(dy / duration) > VELOCITY;
      if (!isTap && isFarOrFast && Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) handlers.onSwipeRight?.();
        else handlers.onSwipeLeft?.();
      }
    }

    touchStart.current = null;
    setIsSwipe(false);
  }, [handlers]);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    // Explicitly passive: this hook only observes. Declaring it lets Safari
    // scroll on the compositor instead of waiting to see whether JS cancels
    // the touch.
    element.addEventListener('touchstart', handleTouchStart, { passive: true });
    element.addEventListener('touchmove', handleTouchMove, { passive: true });
    element.addEventListener('touchend', handleTouchEnd);

    return () => {
      element.removeEventListener('touchstart', handleTouchStart);
      element.removeEventListener('touchmove', handleTouchMove);
      element.removeEventListener('touchend', handleTouchEnd);
      clearTimeout(longPressTimer.current);
    };
  }, [handleTouchStart, handleTouchMove, handleTouchEnd]);

  return { ref: elementRef, isSwipe };
}
