import { afterEach, describe, expect, it, vi } from 'vitest';
import { FILES_SAVED_EVENT, saveFile, saveFiles } from './saveFile';
import { currentQuestion, subscribeToQuestions } from './askUser';

const inTheApp = (share: () => Promise<void>): void => {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
};

describe('saveFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'share');
  });

  it('opens the share sheet in the iPhone app, where a download does nothing', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    inTheApp(share);
    await saveFile(new Blob(['x'], { type: 'application/pdf' }), 'receipt.pdf');
    expect(share.mock.calls[0][0].files[0]).toMatchObject({ name: 'receipt.pdf', type: 'application/pdf' });
  });

  it('answers that nothing was kept when the share sheet is closed, and fails for anything else', async () => {
    inTheApp(() => Promise.reject(new DOMException('closed', 'AbortError')));
    await expect(saveFile(new Blob(), 'a.pdf')).resolves.toBe(false);
    inTheApp(() => Promise.reject(new DOMException('no', 'DataError')));
    await expect(saveFile(new Blob(), 'a.pdf')).rejects.toThrow('no');
  });

  it('asks for another press when the first was too long ago to open the sheet', async () => {
    const leave = subscribeToQuestions(() => {});
    const share = vi.fn().mockRejectedValueOnce(new DOMException('no', 'NotAllowedError')).mockResolvedValue(undefined);
    inTheApp(share);
    const saved = saveFile(new Blob(), 'a.json');
    await vi.waitFor(() => expect(currentQuestion()?.title).toBe('Your file is ready'));
    currentQuestion()?.answer(true);
    await expect(saved).resolves.toBe(true);
    expect(share).toHaveBeenCalledTimes(2);
    leave();
  });

  it('puts two files in one share sheet', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    inTheApp(share);
    await saveFiles([{ blob: new Blob(), fileName: 'a.csv' }, { blob: new Blob(), fileName: 'b.csv' }]);
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0].files).toHaveLength(2);
  });

  it('says so, rather than pretending, in an app that has no share sheet', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    await expect(saveFile(new Blob(), 'a.pdf')).rejects.toThrow('Open Reckley in Safari');
  });

  it('downloads everywhere else', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    await saveFile(new Blob(), 'a.pdf');
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('says which files a browser was handed, for a window that shows no downloads', async () => {
    const heard: unknown[] = [];
    const listen = (event: Event): void => { if (event instanceof CustomEvent) heard.push(event.detail); };
    window.addEventListener(FILES_SAVED_EVENT, listen);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    await saveFile(new Blob(['x']), 'backup.json');
    window.removeEventListener(FILES_SAVED_EVENT, listen);
    expect(heard).toEqual([['backup.json']]);
  });
});
