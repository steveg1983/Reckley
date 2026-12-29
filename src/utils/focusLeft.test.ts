import { describe, expect, it } from 'vitest';
import { focusLeft } from './focusLeft';

const build = (): { main: HTMLElement; control: HTMLElement; box: HTMLElement; other: HTMLElement } => {
  const main = document.createElement('main');
  main.innerHTML = '<div id="control"><input id="box"></div><input id="other">';
  const find = (selector: string): HTMLElement => {
    const found = main.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`no ${selector}`);
    return found;
  };
  return { main, control: find('#control'), box: find('#box'), other: find('#other') };
};

describe('focusLeft', () => {
  it('is true for another field and false within the control', () => {
    const { control, box, other } = build();
    expect(focusLeft(control, other)).toBe(true);
    expect(focusLeft(control, box)).toBe(false);
  });

  it('is false when a press in Safari sends focus nowhere, or to what is around the control', () => {
    const { main, control } = build();
    expect(focusLeft(control, null)).toBe(false);
    expect(focusLeft(control, main)).toBe(false);
  });
});
