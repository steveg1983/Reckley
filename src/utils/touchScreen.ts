/** Whether the person is using a finger, so a phone or a tablet's own keyboard. */
export function isTouchScreen(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
}
