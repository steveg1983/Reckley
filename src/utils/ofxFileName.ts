/**
 * The names an OFX statement comes under. A .qfx (Quicken's Web Connect file)
 * is OFX with a line or two of Quicken's own added, and is read the same way.
 */
export const OFX_FILE_ACCEPT = '.ofx,.qfx';

export function isOfxFileName(name: string): boolean {
  return /\.(ofx|qfx)$/i.test(name);
}
