import { isNativeShell } from '../services/push/nativeShell';

/**
 * Give a person a file. A browser saves it. The iPhone app cannot: a WebView
 * has no downloads, and a link to one does nothing at all there, so the phone's
 * own share sheet is opened instead, which offers Save to Files.
 *
 * Resolves whether or not the share sheet was used in the end: closing it is an
 * answer. Rejects only when the phone would not open it.
 */
export async function saveFile(blob: Blob, fileName: string): Promise<void> {
  if (isNativeShell() && typeof navigator.share === 'function') {
    try {
      await navigator.share({ files: [new File([blob], fileName, { type: blob.type })] });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      throw error;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Released on a later turn: the click only starts the save.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
