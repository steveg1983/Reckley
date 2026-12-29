import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetDeviceDismissals,
  pageTipStorageKey,
  parseDismissedTips,
  readDeviceDismissals,
  writeDeviceDismissal,
} from '../pageTips';

describe('pageTips', () => {
  beforeEach(() => localStorage.clear());

  it('reads the account list, and nothing from what this app did not write', () => {
    expect(parseDismissedTips('["a","b"]')).toEqual(['a', 'b']);
    expect(parseDismissedTips('["a",3,null]')).toEqual(['a']);
    for (const junk of [null, '', 'nonsense', '{"a":true}', '"a"']) expect(parseDismissedTips(junk)).toEqual([]);
  });

  it('finds and forgets a browser\'s own dismissals, and leaves its other settings', () => {
    writeDeviceDismissal('dashboard-welcome-2');
    writeDeviceDismissal('import-intro');
    localStorage.setItem('reportsPeriod', 'this-month');

    expect(readDeviceDismissals().sort()).toEqual(['dashboard-welcome-2', 'import-intro']);
    forgetDeviceDismissals(['dashboard-welcome-2', 'import-intro']);

    expect(readDeviceDismissals()).toEqual([]);
    expect(localStorage.getItem(pageTipStorageKey('import-intro'))).toBeNull();
    expect(localStorage.getItem('reportsPeriod')).toBe('this-month');
  });

  it('does not stop a page when storage is refused', () => {
    const refused = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(readDeviceDismissals()).toEqual([]);
    expect(() => { writeDeviceDismissal('a'); forgetDeviceDismissals(['a']); }).not.toThrow();
    refused.mockRestore();
  });
});
