import { isNativeShell } from '../services/push/nativeShell';
import { askToConfirm } from './askUser';

export interface FileToSave {
  blob: Blob;
  fileName: string;
}

/** Sent on `window` once files have been handed to the computer, with their names. */
export const FILES_SAVED_EVENT = 'ledger:files-saved';

/**
 * Give a person their files. A browser saves them. The iPhone app cannot: a
 * WebView has no downloads, and a link to one does nothing at all there, so the
 * phone's own share sheet is opened instead, which offers Save to Files.
 *
 * ⚠️ Answers whether the files were KEPT: false when the share sheet was closed.
 * A screen that says "downloaded", or unlocks something once a backup is made,
 * must ask. Rejects when the phone would not open the sheet. A browser cannot
 * tell us what became of a download, so there a save that started is a yes.
 */
export async function saveFiles(files: FileToSave[]): Promise<boolean> {
  if (isNativeShell()) return shareFiles(files);
  for (const { blob, fileName } of files) {
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = fileName;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    // Released on a later turn: the click only starts the save.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  window.dispatchEvent(new CustomEvent(FILES_SAVED_EVENT, { detail: files.map(file => file.fileName) }));
  return true;
}

export function saveFile(blob: Blob, fileName: string): Promise<boolean> {
  return saveFiles([{ blob, fileName }]);
}

async function shareFiles(files: FileToSave[]): Promise<boolean> {
  if (typeof navigator.share !== 'function') {
    throw new Error('This version of iOS cannot save files from the app. Open Reckley in Safari to save it.');
  }
  const contents = { files: files.map(({ blob, fileName }) => new File([blob], fileName, { type: blob.type })) };
  try {
    return await share(contents);
  } catch (error) {
    if (!isNamed(error, 'NotAllowedError')) throw error;
    // The sheet opens only within a few seconds of a press, and a long backup
    // takes longer than that to read. So a second press is asked for.
    const goAhead = await askToConfirm({
      title: files.length === 1 ? 'Your file is ready' : 'Your files are ready',
      body: 'Choose where to keep it, for example Save to Files.',
      confirmLabel: 'Save'
    });
    return goAhead ? share(contents) : false;
  }
}

async function share(contents: ShareData): Promise<boolean> {
  try {
    await navigator.share(contents);
    return true;
  } catch (error) {
    if (isNamed(error, 'AbortError')) return false;
    throw error;
  }
}

function isNamed(error: unknown, name: string): boolean {
  return error instanceof DOMException && error.name === name;
}
