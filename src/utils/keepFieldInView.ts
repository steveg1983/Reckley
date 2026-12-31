/**
 * A phone's keyboard covers the lower half of the screen, and iOS usually moves
 * the field being typed in clear of it. It does not when the field selects its
 * own text as it opens, which every amount does: the amount in Edit Transaction
 * was typed unseen. So whichever field it is, one left covered is brought up.
 */
const KEYBOARD_SETTLES_MS = 350;

/** Whether any of the element is outside what the keyboard leaves on screen. */
export function isCovered(
  field: Pick<DOMRect, 'top' | 'bottom'>,
  visible: { offsetTop: number; height: number }
): boolean {
  return field.top < visible.offsetTop || field.bottom > visible.offsetTop + visible.height;
}

function takesTyping(element: Element | null): element is HTMLElement {
  return element instanceof HTMLTextAreaElement
    || (element instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'file', 'range'].includes(element.type));
}

export function keepFieldInView(): void {
  const visible = window.visualViewport;
  if (!visible) return;

  let timer: number | undefined;
  const check = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const field = document.activeElement;
      // No keyboard is up unless it has taken a good part of the height, and a
      // page the person has zoomed is theirs to move.
      if (!takesTyping(field) || visible.scale > 1.01 || visible.height > window.innerHeight * 0.8) return;
      if (isCovered(field.getBoundingClientRect(), visible)) field.scrollIntoView({ block: 'center' });
    }, KEYBOARD_SETTLES_MS);
  };
  visible.addEventListener('resize', check);
  document.addEventListener('focusin', check);
}
