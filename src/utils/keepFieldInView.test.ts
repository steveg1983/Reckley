import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCovered, keepFieldInView } from './keepFieldInView';

describe('isCovered', () => {
  const visible = { offsetTop: 0, height: 400 };
  it('is true below what the keyboard leaves, and above it', () => {
    expect(isCovered({ top: 380, bottom: 420 }, visible)).toBe(true);
    expect(isCovered({ top: 90, bottom: 130 }, { offsetTop: 100, height: 400 })).toBe(true);
  });
  it('is false for a field in plain view', () => {
    expect(isCovered({ top: 100, bottom: 140 }, visible)).toBe(false);
  });
});

describe('keepFieldInView', () => {
  const screenLeft = Object.assign(new EventTarget(), { offsetTop: 0, height: 0, scale: 1 });
  let scrolled: ReturnType<typeof vi.fn>;

  const openField = (type: string, top: number): void => {
    const field = document.createElement('input');
    field.type = type;
    field.getBoundingClientRect = () => new DOMRect(0, top, 100, 40);
    field.scrollIntoView = scrolled;
    document.body.append(field);
    field.focus();
    vi.runAllTimers();
  };

  // Once, as the app does: it listens for as long as the page is open.
  beforeAll(() => {
    vi.stubGlobal('visualViewport', screenLeft);
    keepFieldInView();
  });
  afterAll(() => { vi.unstubAllGlobals(); });
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers();
    scrolled = vi.fn();
    Object.assign(screenLeft, { height: window.innerHeight / 2, scale: 1 });
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('brings up a field the keyboard covers', () => {
    openField('text', window.innerHeight - 60);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it('leaves a field that can be seen, and one that takes no typing', () => {
    openField('text', 20);
    openField('checkbox', window.innerHeight - 60);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('does nothing with no keyboard up, or on a page the person has zoomed', () => {
    screenLeft.height = window.innerHeight;
    openField('text', window.innerHeight + 60);
    screenLeft.height = window.innerHeight / 2;
    screenLeft.scale = 2;
    openField('text', window.innerHeight - 60);
    expect(scrolled).not.toHaveBeenCalled();
  });
});
