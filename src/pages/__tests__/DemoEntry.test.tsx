import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import DemoEntry from '../DemoEntry';
import { DEMO_APP_ADDRESS } from '../../utils/runtimeMode';

describe('/demo', () => {
  const original = window.location;

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });

  it('hands on to the app by a page load, never by the router', () => {
    // The demo's ledger is seeded while the app boots, from the address it
    // booted at. A router navigation would arrive in an app that had already
    // booted empty: the banner, and nothing under it.
    const replace = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, replace },
    });

    render(<DemoEntry />);

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(DEMO_APP_ADDRESS);
  });
});
