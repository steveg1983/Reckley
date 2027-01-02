import { describe, expect, it } from 'vitest';
import { chartAxisName } from './chartAxisName';

describe('chartAxisName', () => {
  it('leaves a name alone when every word fits', () => {
    expect(chartAxisName('Corner Shop and Post Office', 16)).toBe('Corner Shop and Post Office');
  });

  it('keeps the beginning of a word that is too long for the axis', () => {
    expect(chartAxisName('CORNERSHOPANDPOSTOFFICE', 16)).toBe('CORNERSHOPANDPO…');
  });

  it('shortens only the word that is too long', () => {
    expect(chartAxisName('Paid Telephone/Broadband/Sky monthly', 16)).toBe('Paid Telephone/Broad… monthly');
  });
});
