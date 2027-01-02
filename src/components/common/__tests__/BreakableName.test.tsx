import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { BreakableName } from '../BreakableName';

describe('BreakableName', () => {
  it('reads as the name, and may break after each slash', () => {
    const { container } = render(<BreakableName name="Phone/Internet/Television Licence" />);
    expect(container.textContent).toBe('Phone/Internet/Television Licence');
    expect(container.querySelectorAll('wbr')).toHaveLength(2);
  });

  it('leaves a name without one alone', () => {
    const { container } = render(<BreakableName name="Council Tax" />);
    expect(container.textContent).toBe('Council Tax');
    expect(container.querySelector('wbr')).toBeNull();
  });
});
