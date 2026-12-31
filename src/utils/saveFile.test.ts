import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from './saveFile';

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

  it('treats closing the share sheet as an answer, and anything else as a failure', async () => {
    inTheApp(() => Promise.reject(new DOMException('closed', 'AbortError')));
    await expect(saveFile(new Blob(), 'a.pdf')).resolves.toBeUndefined();
    inTheApp(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    await expect(saveFile(new Blob(), 'a.pdf')).rejects.toThrow('no');
  });

  it('downloads everywhere else', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    await saveFile(new Blob(), 'a.pdf');
    expect(click).toHaveBeenCalledTimes(1);
  });
});
