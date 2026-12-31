/**
 * The windows open now, the one on top last.
 *
 * Every open window listens to the same document, so without this one press of
 * Escape closed them all: a transaction's editor AND the list it was opened
 * from. Only the top one answers a key. The page behind is held still by the
 * first to open and let go by the last to close, whichever order they go in.
 */
const openWindows: symbol[] = [];
let releasePage: (() => void) | null = null;

/** Hold the page still at its place; the answer puts it back. */
const holdPage = (): (() => void) => {
  const { overflow, position, top, width } = document.body.style;
  const scrollY = window.scrollY;

  document.body.style.position = 'fixed';
  document.body.style.top = `-${scrollY}px`;
  document.body.style.width = '100%';
  document.body.style.overflow = 'hidden';

  return () => {
    document.body.style.position = position;
    document.body.style.top = top;
    document.body.style.width = width;
    document.body.style.overflow = overflow;
    window.scrollTo(0, scrollY);
  };
};

export interface OpenWindow {
  isOnTop: () => boolean;
  close: () => void;
}

export function openWindow(): OpenWindow {
  const self = Symbol('window');
  if (openWindows.length === 0) releasePage = holdPage();
  openWindows.push(self);

  return {
    isOnTop: () => openWindows[openWindows.length - 1] === self,
    close: () => {
      const at = openWindows.indexOf(self);
      if (at === -1) return;
      openWindows.splice(at, 1);
      if (openWindows.length === 0) {
        releasePage?.();
        releasePage = null;
      }
    }
  };
}
