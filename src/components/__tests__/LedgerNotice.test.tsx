import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __setAppContextValue, __resetAppContextValue } from '../../test/mocks/AppContextSupabase';
import LedgerNotice from '../LedgerNotice';

describe('LedgerNotice', () => {
  afterEach(() => { __resetAppContextValue(); });

  it('says nothing when everything was read', () => {
    const { container } = render(<LedgerNotice />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says a refresh failed, and that nothing is lost, and tries again when asked', async () => {
    const refresh = vi.fn(async () => {});
    __setAppContextValue({ refreshFailed: true, refreshAccountsAndTransactions: refresh });
    render(<LedgerNotice />);

    expect(screen.getByRole('status')).toHaveTextContent(/could not be refreshed.*Nothing has been lost/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled());
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('says the totals by category may be wrong when split lines were not read', () => {
    __setAppContextValue({ unreadAtBoot: ['splits'] });
    render(<LedgerNotice />);
    expect(screen.getByRole('status')).toHaveTextContent(/lines of your split payments could not be loaded/);
  });

  it('says regular payments are missing, and reads again only the list that failed', async () => {
    const answers = vi.fn(async () => {});
    const plans = vi.fn(async () => {});
    __setAppContextValue({
      suggestionDismissalsStatus: 'error', refreshSuggestionDismissals: answers,
      expectedPlansStatus: 'ready', refreshExpectedPlans: plans
    });
    render(<LedgerNotice />);

    expect(screen.getByRole('status')).toHaveTextContent(/regular and expected payments could not be loaded/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(answers).toHaveBeenCalledTimes(1));
    expect(plans).not.toHaveBeenCalled();
  });

  it('leaves unread budgets to their own page', () => {
    __setAppContextValue({ unreadAtBoot: ['budgets'] });
    const { container } = render(<LedgerNotice />);
    expect(container).toBeEmptyDOMElement();
  });
});
