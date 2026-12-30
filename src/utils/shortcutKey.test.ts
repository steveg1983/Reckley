import { describe, it, expect } from 'vitest';
import { shortcutKey } from './shortcutKey';

describe('shortcutKey', () => {
  it('reads Option and a letter on a Mac as the letter', () => {
    expect(shortcutKey({ key: 'Dead', code: 'KeyN', altKey: true })).toBe('n');
    expect(shortcutKey({ key: '∫', code: 'KeyB', altKey: true })).toBe('b');
    expect(shortcutKey({ key: '≤', code: 'Comma', altKey: true })).toBe(',');
  });

  it('believes a plain letter, so a moved layout keeps its own', () => {
    // The key labelled N on a Dvorak keyboard sits where L is.
    expect(shortcutKey({ key: 'n', code: 'KeyL', altKey: true })).toBe('n');
    expect(shortcutKey({ key: 'N', code: 'KeyN', altKey: false })).toBe('n');
  });

  it('leaves every key alone when Alt is not held', () => {
    expect(shortcutKey({ key: 'ñ', code: 'KeyN', altKey: false })).toBe('ñ');
    expect(shortcutKey({ key: 'ArrowRight', code: 'ArrowRight', altKey: true })).toBe('arrowright');
  });
});
