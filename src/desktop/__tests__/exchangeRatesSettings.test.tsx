import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AskUserHost from '../../components/common/AskUserHost';
import { enteredRates, installRateSource, saveEnteredRates } from '../../services/fx/rateSource';
import { __resetAppContextValue, __setAppContextValue } from '../../test/mocks/AppContextSupabase';
import type { Account } from '../../types';
import { ExchangeRatesSettings } from '../ExchangeRatesSettings';
import { ShellInvokeContext } from '../shellInvoke';
import { shellRateSource } from '../shellRates';

vi.mock('@data', () => ({ dataPort: { listClosedAccounts: () => Promise.resolve([]) } }));
vi.mock('../../hooks/useCurrencyDecimal', () => ({ useCurrencyDecimal: () => ({ displayCurrency: 'GBP' }) }));

const account = (id: string, currency: string): Account => ({
  id, name: id, type: 'current', balance: 0, currency, lastUpdated: new Date(0)
});

let on = false;
const invoke = vi.fn((command: string, args?: Record<string, unknown>): Promise<unknown> => {
  if (command === 'rates_link_set') on = args?.on === true;
  return Promise.resolve(command === 'rates_fetch' ? null : on);
});
const show = () =>
  render(
    <ShellInvokeContext.Provider value={invoke}>
      <ExchangeRatesSettings />
      <AskUserHost />
    </ShellInvokeContext.Provider>
  );

beforeEach(() => {
  on = false;
  invoke.mockClear();
  installRateSource(shellRateSource(invoke));
  __setAppContextValue({ accounts: [account('pounds', 'GBP'), account('dollars', 'USD')] });
});
afterEach(() => {
  saveEnteredRates([]);
  installRateSource(null);
  __resetAppContextValue();
});

describe('exchange rates in App Settings, on a desktop', () => {
  it('is off to begin with, asks before it is switched on, and takes no for an answer', async () => {
    show();
    const link = await screen.findByRole('switch', { name: 'Fetch published rates' });
    expect(link).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/you need to update the exchange rates yourself/)).toBeInTheDocument();

    await userEvent.click(link);
    expect(await screen.findByText(/No balances, payments, account names or payees are sent/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(invoke).not.toHaveBeenCalledWith('rates_link_set', expect.anything());

    await userEvent.click(link);
    await userEvent.click(await screen.findByRole('button', { name: 'Switch on' }));
    await waitFor(() => expect(link).toHaveAttribute('aria-checked', 'true'));

    // Off again needs no second question.
    await userEvent.click(link);
    await waitFor(() => expect(link).toHaveAttribute('aria-checked', 'false'));
    expect(on).toBe(false);
  });

  it('keeps a rate with its date, says which currency has none, and removes one', async () => {
    show();
    expect(await screen.findByText(/No rate yet for USD/)).toBeInTheDocument();
    const figure = screen.getByLabelText('£1 = how many USD');
    await userEvent.type(figure, 'lots');
    await userEvent.click(screen.getByRole('button', { name: 'Save rate' }));
    expect(screen.getByRole('alert')).toHaveTextContent('how many USD one pound buys');

    await userEvent.clear(figure);
    await userEvent.type(figure, '1.25');
    await userEvent.click(screen.getByRole('button', { name: 'Save rate' }));
    expect(enteredRates()).toMatchObject([{ currency: 'USD', perPound: '1.25' }]);
    await waitFor(() => expect(screen.queryByText(/No rate yet for/)).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: /Remove the USD rate/ }));
    expect(enteredRates()).toEqual([]);
  });
});
