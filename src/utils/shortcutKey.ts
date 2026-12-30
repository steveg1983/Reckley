/** The bit of a keyboard event this module needs. */
export interface ShortcutKeyEvent {
  key: string;
  altKey: boolean;
  /** The key's place on the keyboard, 'KeyN' whatever it types. */
  code?: string;
}

/**
 * The character a shortcut was pressed with, in lower case.
 *
 * On a Mac, Option changes what a key types: Option+N is the start of an
 * accent and Option+B is '∫', so `event.key` never said 'n' and every Alt
 * shortcut in the app did nothing there (30 Dec 2026). When Alt has turned the
 * key into something that is not a plain letter, the key's place on the
 * keyboard says which one it was. A key that did type a plain letter is
 * believed, so a layout that moves its letters keeps them.
 */
export function shortcutKey(event: ShortcutKeyEvent): string {
  const typed = event.key.toLowerCase();
  if (!event.altKey || /^[a-z,]$/.test(typed)) return typed;
  if (event.code === 'Comma') return ',';
  const letter = /^Key([A-Z])$/.exec(event.code ?? '');
  return letter ? letter[1].toLowerCase() : typed;
}
