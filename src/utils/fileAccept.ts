import { isTouchScreen } from './touchScreen';

/**
 * What a statement or ledger file picker is told to offer.
 *
 * An iPhone knows .csv and none of .ofx, .qfx, .qif or .mny. Told a list with
 * one it knows, it greys out every file of the others; told only ones it does
 * not know, it offers the photo library and the camera. "Any file" is the one
 * wording it has for them, and the importers refuse a wrong file by name.
 *
 * A computer reads the extensions, so it is given those alone.
 */
export function fileAccept(extensions: string): string {
  return isTouchScreen() ? `${extensions},application/octet-stream` : extensions;
}
