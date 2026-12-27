import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { toDecimal } from '../utils/decimal';
import type { InvestmentHolding } from '../services/investments/holding';

// Every figure invented; the register maths itself is pinned in
// holdingRegister.test.ts — these specs pin the WIRING: series in, lines
// drawn, a revalue written with manual provenance and the series re-read.

import { __setAppContextValue, __resetAppContextValue } from '../test/mocks/AppContextSupabase';
import { FUTURE_DATE_MESSAGE } from '../utils/futureDate';

const mockUpdateTransaction = vi.fn(async () => {});
const mockDeleteTransaction = vi.fn(async () => ({ outcome: 'deleted' }));

const { mockListPrices, mockRecordPrice, mockListEvents, mockMoveEventDate, mockDeleteEvent, mockUpdateInvestment } = vi.hoisted(() => ({
  mockListPrices: vi.fn(),
  mockRecordPrice: vi.fn(),
  mockListEvents: vi.fn(),
  mockMoveEventDate: vi.fn(),
  mockDeleteEvent: vi.fn(),
  mockUpdateInvestment: vi.fn()
}));

vi.mock('@data', () => ({
  dataPort: {
    listInvestmentPrices: mockListPrices,
    recordInvestmentPrice: mockRecordPrice,
    listInvestmentEvents: mockListEvents,
    moveInvestmentEventDate: mockMoveEventDate,
    deleteInvestmentEvent: mockDeleteEvent,
    updateInvestment: mockUpdateInvestment
  }
}));

// The daily rates come from the network; here a dollar is 80p on every day.
vi.mock('../hooks/usePriceRates', () => {
  const rates = (from: string, to: string) => (from === 'USD' && to === 'GBP' ? toDecimal('0.8') : null);
  return { usePriceRates: () => rates };
});

vi.mock('../hooks/useFxQuote', () => ({
  useFxQuote: (from: string | null, to: string | null) =>
    from === 'USD' && to === 'GBP'
      ? { status: 'ready', rate: toDecimal('0.8'), source: 'api', asOf: new Date(2026, 1, 2), provider: 'Sample Rates' }
      : { status: 'unavailable' }
}));

const { default: HoldingRegisterModal } = await import('./HoldingRegisterModal');

const holding = (): InvestmentHolding => ({
  id: 'inv-1',
  accountId: 'acct-1',
  symbol: 'RR.L',
  name: 'Rolls-Royce Holdings',
  quantity: toDecimal('100'),
  costBasis: toDecimal('1000'),
  averageCost: toDecimal('10'),
  currentPrice: toDecimal('11'),
  marketValue: toDecimal('1100'),
  currency: 'GBP',
  assetType: 'stock',
  purchaseDate: new Date('2026-01-10T00:00:00Z'),
  purchasePrice: toDecimal('9.8'),
  lastUpdated: new Date('2026-08-01T00:00:00Z'),
  notes: ''
});

describe('HoldingRegisterModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The constant-quantity path: no events recorded for this position.
    mockListEvents.mockResolvedValue([]);
  });

  it('reads the series and draws the derived register — buy first, value last', async () => {
    mockListPrices.mockResolvedValueOnce([
      { date: '2026-02-01', price: '11', source: 'quote' }
    ]);

    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Buy')).toBeInTheDocument();
    });
    expect(mockListPrices).toHaveBeenCalledWith('RR.L');
    expect(screen.getByText('Revaluation — quoted')).toBeInTheDocument();
    // Value 100 × 11, gain vs the £1,000 cost.
    expect(screen.getByText(/Value £1,100\.00 · Gain £100\.00/)).toBeInTheDocument();
  });

  it('records a typed price as the day\'s figure and re-reads the series', async () => {
    mockListPrices.mockResolvedValue([]);
    mockRecordPrice.mockResolvedValue(undefined);
    const onPricesChanged = vi.fn();

    render(
      <HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={onPricesChanged} />
    );
    await waitFor(() => expect(screen.getByText('Buy')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Price per unit/), { target: { value: '12.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record price' }));

    await waitFor(() => {
      expect(mockRecordPrice).toHaveBeenCalledWith(
        expect.objectContaining({ symbol: 'RR.L', price: '12.5', currency: 'GBP' })
      );
    });
    // The series is read again so the new line lands where its date puts it,
    // and the page is told the snapshot may have moved.
    expect(mockListPrices).toHaveBeenCalledTimes(2);
    expect(onPricesChanged).toHaveBeenCalled();
  });

  it('refuses a price that is not a plain number, without calling the store', async () => {
    mockListPrices.mockResolvedValue([]);

    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);
    await waitFor(() => expect(screen.getByText('Buy')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Price per unit/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record price' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/plain number/);
    expect(mockRecordPrice).not.toHaveBeenCalled();
  });
});


describe('HoldingRegisterModal — the events derivation (slice 4)', () => {
  it('derives from events when the position has any, and keeps Revalue', async () => {
    mockListPrices.mockResolvedValue([]);
    mockListEvents.mockResolvedValue([
      {
        id: 'e-1',
        accountId: 'acct-1',
        symbol: 'RR.L',
        securityName: 'Rolls-Royce Holdings',
        date: '2026-01-10',
        kind: 'buy',
        quantity: '100',
        price: '10',
        fees: null,
        amount: '1000',
        currency: 'GBP',
        source: 'manual'
      },
      // Another symbol in the same account must NOT leak into this register.
      {
        id: 'e-2',
        accountId: 'acct-1',
        symbol: 'XYZ',
        securityName: 'Xylophone Group',
        date: '2026-02-01',
        kind: 'buy',
        quantity: '5',
        price: '1',
        fees: null,
        amount: '5',
        currency: 'GBP',
        source: 'manual'
      }
    ]);

    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    // The shared table's footer — the events derivation, one position only.
    expect(await screen.findByText(/Bought £1,000\.00 · Sold £0\.00/)).toBeInTheDocument();
    expect(screen.getByText(/Still held: 100 units/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record price' })).toBeInTheDocument();
  });
});

describe('HoldingRegisterModal — live trades (slice 4)', () => {
  const tradeProps = () => ({
    holding: holding(),
    onClose: vi.fn(),
    onPricesChanged: vi.fn(),
    accountCurrency: 'GBP',
    fundingAccounts: [{ id: 'sleeve-1', name: 'Broker ISA (Cash)' }],
    onBuyMore: vi.fn().mockResolvedValue(undefined),
    onSell: vi.fn().mockResolvedValue(false)
  });

  beforeEach(() => {
    mockListPrices.mockResolvedValue([]);
    mockListEvents.mockResolvedValue([]);
  });

  it('submits a buy with parsed figures and the chosen sleeve', async () => {
    const props = tradeProps();
    render(<HoldingRegisterModal {...props} />);
    await screen.findByText('Buy');

    fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));
    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText(/Price per unit/), { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Charges'), { target: { value: '9.95' } });
    fireEvent.change(screen.getByLabelText('Paid from'), { target: { value: 'sleeve-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record buy' }));

    await waitFor(() => expect(props.onBuyMore).toHaveBeenCalledTimes(1));
    const trade = props.onBuyMore.mock.calls[0][0];
    expect(trade.quantity.toString()).toBe('50');
    expect(trade.price.toString()).toBe('11');
    expect(trade.charges.toString()).toBe('9.95');
    expect(trade.fundingAccountId).toBe('sleeve-1');
  });

  it('refuses to sell more than is held, without calling the handler', async () => {
    const props = tradeProps();
    render(<HoldingRegisterModal {...props} />);
    await screen.findByText('Buy');

    fireEvent.click(screen.getByRole('button', { name: 'Sell' }));
    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText(/Price per unit/), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Only 100 units are held/);
    expect(props.onSell).not.toHaveBeenCalled();
  });

  it('previews the realised result on the pooled cost, and closes on a full sale', async () => {
    const props = tradeProps();
    props.onSell.mockResolvedValue(true); // fully sold
    render(<HoldingRegisterModal {...props} />);
    await screen.findByText('Buy');

    fireEvent.click(screen.getByRole('button', { name: 'Sell' }));
    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/Price per unit/), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Fees'), { target: { value: '10' } });

    // 100×12 − 10 = 1190 proceeds; pool cost 100×10 = 1000 → realised 190.
    expect(await screen.findByText(/Proceeds £1,190\.00 · Realised £190\.00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }));
    await waitFor(() => expect(props.onSell).toHaveBeenCalledTimes(1));
    expect(props.onClose).toHaveBeenCalled();
  });

  describe('tax on a dividend, and part shares', () => {
    const props = () => ({
      ...tradeProps(),
      onDividend: vi.fn().mockResolvedValue(undefined),
      onSplit: vi.fn().mockResolvedValue({ said: 'Split recorded.', fullySold: false })
    });
    const type = (label: string | RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const open = async (button: string, given: ReturnType<typeof props>) => {
      render(<HoldingRegisterModal {...given} />);
      await screen.findByText('Buy');
      fireEvent.click(screen.getByRole('button', { name: button }));
    };

    it('sends the tax beside what arrived, and says the whole dividend', async () => {
      const given = props();
      await open('Dividend', given);
      type(/^Amount received/, '85');
      type(/^Tax taken off/, '15');
      expect(screen.getByText('A dividend of £100.00: £85.00 received, £15.00 taken off as tax.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Record dividend' }));
      await waitFor(() => expect(given.onDividend).toHaveBeenCalledTimes(1));
      const sent = given.onDividend.mock.calls[0][0];
      expect([sent.amount, sent.tax, sent.leftover].map(String)).toEqual(['85', '15', '0']);
    });

    it('sends cash left over from new shares, and where it was paid', async () => {
      const given = props();
      await open('Dividend', given);
      fireEvent.click(screen.getByRole('button', { name: 'New shares' }));
      type('New shares', '3');
      type(/^What they cost/, '30');
      type(/^Cash left over/, '2');
      fireEvent.click(screen.getByRole('button', { name: 'Record dividend' }));
      await waitFor(() => expect(given.onDividend).toHaveBeenCalledTimes(1));
      const sent = given.onDividend.mock.calls[0][0];
      expect(sent.leftover.toString()).toBe('2');
      expect(sent.paidIntoAccountId).toBe(given.fundingAccounts[0].id);
    });

    it('refuses tax that is not a number, and writes nothing', async () => {
      const given = props();
      await open('Dividend', given);
      type(/^Amount received/, '85');
      type(/^Tax taken off/, 'ten');
      fireEvent.click(screen.getByRole('button', { name: 'Record dividend' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/tax taken off must be a plain number/);
      expect(given.onDividend).not.toHaveBeenCalled();
    });

    it('asks for the part share’s cash only when a split leaves one over', async () => {
      const given = props();
      await open('Split', given);
      type('New shares', '2');
      type('For every', '1');
      expect(screen.queryByLabelText(/^Cash for the part share/)).not.toBeInTheDocument();
      type('New shares', '1');
      type('For every', '3');
      type(/^Cash for the part share/, '3.60');
      fireEvent.click(screen.getByRole('button', { name: 'Record split' }));
      await waitFor(() => expect(given.onSplit).toHaveBeenCalledTimes(1));
      const { partShare } = given.onSplit.mock.calls[0][0];
      expect(partShare.quantity.toString()).toBe('0.33333333');
      expect(partShare.cash.toString()).toBe('3.6');
      expect(partShare.paidIntoAccountId).toBe(given.fundingAccounts[0].id);
      expect(given.onClose).not.toHaveBeenCalled();
    });

    it('closes when the part share was all that was held', async () => {
      const given = props();
      given.onSplit.mockResolvedValue({ said: 'Split recorded.', fullySold: true });
      await open('Split', given);
      type('New shares', '1');
      type('For every', '200');
      type(/^Cash for the part share/, '5');
      fireEvent.click(screen.getByRole('button', { name: 'Record split' }));
      await waitFor(() => expect(given.onClose).toHaveBeenCalled());
    });
  });

  describe('a share priced abroad', () => {
    const abroad = () => ({
      ...tradeProps(),
      holding: { ...holding(), currency: 'USD' },
      onDividend: vi.fn().mockResolvedValue(undefined),
      onSplit: vi.fn().mockResolvedValue({ said: 'Split recorded.', fullySold: false })
    });
    const type = (label: string | RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    // 100 units at $10, bought for £750.
    const FIRST = {
      id: 'e-1', accountId: 'acct-1', symbol: 'RR.L', securityName: 'Rolls-Royce Holdings',
      date: '2026-01-10', kind: 'buy' as const, quantity: '100', price: '7.5', fees: null,
      amount: '750', currency: 'GBP', source: 'manual' as const, splitFrom: null, fxRate: null
    };

    it('buys with the price in its own currency and the total in the account’s', async () => {
      const props = abroad();
      render(<HoldingRegisterModal {...props} />);
      await screen.findByText('Buy');
      fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));
      type('Units', '10');
      type('Price per unit (USD)', '20');
      type('Total paid (GBP)', '150');
      expect(screen.getByText(/That is 1 USD = 0\.75 GBP/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Record buy' }));

      await waitFor(() => expect(props.onBuyMore).toHaveBeenCalledTimes(1));
      const trade = props.onBuyMore.mock.calls[0][0];
      expect(trade.price.toString()).toBe('20');
      expect(trade.accountTotal.toString()).toBe('150');
    });

    it('suggests the total from that day’s rate, says so, and records it if it is left', async () => {
      const props = abroad();
      render(<HoldingRegisterModal {...props} />);
      await screen.findByText('Buy');
      fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));
      type('Units', '10');
      type('Price per unit (USD)', '20');
      type(/^Charges/, '5');
      // (10 × $20 + $5) at 0.80.
      expect(screen.getByLabelText('Total paid (GBP)')).toHaveValue('164.00');
      expect(screen.getByText(/worked out from the published rate for/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Record buy' }));
      await waitFor(() => expect(props.onBuyMore).toHaveBeenCalledTimes(1));
      expect(props.onBuyMore.mock.calls[0][0].accountTotal.toString()).toBe('164');
    });

    it('asks for the total when it is missing, and records nothing', async () => {
      const props = abroad();
      render(<HoldingRegisterModal {...props} />);
      await screen.findByText('Buy');
      fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));
      type('Units', '10');
      type('Price per unit (USD)', '20');
      type('Total paid (GBP)', '');
      fireEvent.click(screen.getByRole('button', { name: 'Record buy' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('what was paid in GBP');
      expect(props.onBuyMore).not.toHaveBeenCalled();
    });

    it('works out a sale’s gain against what the units cost in the account’s money', async () => {
      mockListEvents.mockResolvedValue([FIRST]);
      const props = abroad();
      render(<HoldingRegisterModal {...props} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Sell' }));
      type('Units', '40');
      type('Price per unit (USD)', '12');
      type('Total received (GBP)', '384');
      // 40 of 100 units cost £300 of the £750.
      expect(await screen.findByText(/Proceeds £384\.00 · Realised £84\.00/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Record sale' }));
      await waitFor(() => expect(props.onSell).toHaveBeenCalledTimes(1));
      expect(props.onSell.mock.calls[0][0].accountTotal.toString()).toBe('384');
    });

    it('takes a dividend as new shares with their cost in both currencies', async () => {
      const props = abroad();
      render(<HoldingRegisterModal {...props} />);
      await screen.findByText('Buy');
      fireEvent.click(screen.getByRole('button', { name: 'Dividend' }));
      fireEvent.click(screen.getByRole('button', { name: 'New shares' }));
      type('New shares', '2');
      type('Price per share (USD)', '20');
      type('What they cost in total (GBP)', '30');
      fireEvent.click(screen.getByRole('button', { name: 'Record dividend' }));
      await waitFor(() => expect(props.onDividend).toHaveBeenCalledTimes(1));
      const dividend = props.onDividend.mock.calls[0][0];
      expect(dividend.amount.toString()).toBe('30');
      expect(dividend.ownCost.toString()).toBe('40');
    });

    it('offers a split', async () => {
      render(<HoldingRegisterModal {...abroad()} />);
      await screen.findByText('Buy');
      expect(screen.getByRole('button', { name: 'Split' })).toBeInTheDocument();
    });

    it('draws its prices in the account’s money, at the rate', async () => {
      mockListEvents.mockResolvedValue([FIRST]);
      mockListPrices.mockResolvedValue([{ date: '2026-02-01', price: '11', source: 'quote', currency: 'USD' }]);
      render(<HoldingRegisterModal {...abroad()} />);
      // 100 × $11 at 80p.
      expect((await screen.findAllByText(/£880\.00/)).length).toBeGreaterThan(0);
    });

    it('puts the average cost back in its own currency when a trade is deleted', async () => {
      mockListEvents.mockResolvedValue([
        FIRST,
        { ...FIRST, id: 'e-2', date: '2026-02-10', quantity: '100', price: '16', amount: '1600', fxRate: '0.8' }
      ]);
      mockDeleteEvent.mockResolvedValue({
        date: '2026-02-10', kind: 'buy', quantity: '100', amount: '1600', symbol: 'RR.L'
      });
      const props = abroad();
      // $1,000 and $2,000 pooled.
      props.holding = {
        ...props.holding, quantity: toDecimal('200'), costBasis: toDecimal('3000'), averageCost: toDecimal('15')
      };
      render(<HoldingRegisterModal {...props} />);
      fireEvent.click((await screen.findAllByRole('button', { name: /delete this buy/i }))[1]);
      fireEvent.click(screen.getByRole('button', { name: 'Delete the trade' }));
      await waitFor(() => expect(mockUpdateInvestment).toHaveBeenCalledTimes(1));
      const [, patch] = mockUpdateInvestment.mock.calls[0];
      expect(patch.quantity.toString()).toBe('100');
      // Dollars, never the £7.50 the event would have said.
      expect(patch.averageCost.toNumber()).toBe(10);
    });
  });
});

describe('HoldingRegisterModal — the register speaks the events\' currency', () => {
  it('prints event figures in the EVENTS\' currency, not the holding\'s', async () => {
    // The owner's first live FX buy: a USD-priced holding in a GBP account.
    // The event is account money (£23,184.92) and printed as dollars before
    // this spec existed.
    mockListPrices.mockResolvedValue([]);
    mockListEvents.mockResolvedValue([
      {
        id: 'e-1',
        accountId: 'acct-1',
        symbol: 'RR.L',
        securityName: 'Rolls-Royce Holdings',
        date: '2026-08-26',
        kind: 'buy',
        quantity: '100',
        price: '230.85',
        fees: null,
        amount: '23185',
        currency: 'GBP',
        source: 'manual'
      }
    ]);

    render(
      <HoldingRegisterModal
        holding={{ ...holding(), currency: 'USD' }}
        onClose={vi.fn()}
        onPricesChanged={vi.fn()}
      />
    );

    expect(await screen.findByText(/Bought £23,185\.00/)).toBeInTheDocument();
    expect(screen.queryByText(/\$23,185/)).not.toBeInTheDocument();
  });
});

describe('HoldingRegisterModal — moving a trade\u2019s date', () => {
  /**
   * The owner, 30 Aug: a buy recorded on the wrong day could only be fixed
   * by deleting the whole holding. The register's event lines now carry a
   * "change" door; submitting moves the event (and its trade price) through
   * the port and drags the trade's register rows along via
   * tradeDateCompanions — pinned separately in its own suite.
   */
  const BUY_EVENT = {
    id: 'evt-1',
    accountId: 'acct-1',
    symbol: 'RR.L',
    securityName: 'Rolls-Royce Holdings',
    date: '2026-08-01',
    kind: 'buy' as const,
    quantity: '100',
    price: '10',
    fees: null,
    amount: '1000',
    currency: 'GBP',
    source: 'manual' as const
  };

  beforeEach(() => {
    mockListPrices.mockResolvedValue([]);
    mockListEvents.mockResolvedValue([BUY_EVENT]);
    mockMoveEventDate.mockResolvedValue({ previousDate: '2026-08-01' });
    __setAppContextValue({
      transactions: [
        {
          id: 'txn-open',
          accountId: 'acct-1',
          date: new Date('2026-08-01T00:00:00.000Z'),
          description: 'Opening position \u2014 100 RR.L',
          amount: 1000,
          type: 'income',
          category: 'cat-adjust'
        }
      ],
      updateTransaction: mockUpdateTransaction
    });
  });

  afterEach(() => __resetAppContextValue());

  it('moves the event and drags its register row to the same day', async () => {
    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /change the date of this buy/i }));
    const dateField = screen.getByLabelText('This trade actually happened on');
    fireEvent.change(dateField, { target: { value: '01/01/2023' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move the trade' }));

    await waitFor(() => {
      expect(mockMoveEventDate).toHaveBeenCalledWith('evt-1', '2023-01-01');
    });
    expect(mockUpdateTransaction).toHaveBeenCalledWith('txn-open', {
      date: new Date('2023-01-01T00:00:00.000Z')
    });
    expect(await screen.findByText(/Moved, with 1 register row\./)).toBeInTheDocument();
  });

  it('says so when no register row sits on the old date \u2014 a hand-redated row stays the owner\u2019s', async () => {
    __setAppContextValue({
      transactions: [
        {
          id: 'txn-open',
          accountId: 'acct-1',
          // Already moved by hand: not on the event's old date.
          date: new Date('2023-01-01T00:00:00.000Z'),
          description: 'Opening position \u2014 100 RR.L',
          amount: 1000,
          type: 'income',
          category: 'cat-adjust'
        }
      ],
      updateTransaction: mockUpdateTransaction
    });
    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /change the date of this buy/i }));
    fireEvent.change(screen.getByLabelText('This trade actually happened on'), { target: { value: '01/01/2023' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move the trade' }));

    await waitFor(() => expect(mockMoveEventDate).toHaveBeenCalled());
    expect(mockUpdateTransaction).not.toHaveBeenCalled();
    expect(await screen.findByText(/No register row was found on its old date/)).toBeInTheDocument();
  });

  it('refuses a move to after today with the transaction rule’s sentence, and moves nothing', async () => {
    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /change the date of this buy/i }));
    // After today whatever the suite's clock says.
    fireEvent.change(screen.getByLabelText('This trade actually happened on'), { target: { value: '01/03/2099' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move the trade' }));

    expect(await screen.findByText(FUTURE_DATE_MESSAGE)).toBeInTheDocument();
    expect(mockMoveEventDate).not.toHaveBeenCalled();
    expect(mockUpdateTransaction).not.toHaveBeenCalled();
  });
});

describe('HoldingRegisterModal \u2014 trades from the total', () => {
  /**
   * The same choice Add a holding grew, on the register's own forms (owner,
   * 30 Aug: "Have we added the ability to do the total cost for 'buying
   * more' or 'selling'?"). In total mode the price derives from total \u00f7
   * units \u2014 unrounded, so units \u00d7 price returns the typed total to the
   * penny \u2014 and the Charges/Fees box is absent: a total already contains
   * them.
   */
  const tradeProps = () => ({
    holding: holding(),
    onClose: vi.fn(),
    onPricesChanged: vi.fn(),
    accountCurrency: 'GBP',
    fundingAccounts: [{ id: 'sleeve-1', name: 'Broker ISA (Cash)' }],
    onBuyMore: vi.fn().mockResolvedValue(undefined),
    onSell: vi.fn().mockResolvedValue(false)
  });

  beforeEach(() => {
    mockListPrices.mockResolvedValue([]);
    mockListEvents.mockResolvedValue([]);
  });

  it('a buy from the total derives the unit price and hides Charges', async () => {
    const props = tradeProps();
    render(<HoldingRegisterModal {...props} />);
    await screen.findByText('Buy');
    fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));

    fireEvent.click(screen.getByRole('button', { name: 'Total cost' }));
    expect(screen.queryByLabelText('Charges')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/Total cost \(GBP\)/), { target: { value: '1250' } });
    // 1250 \u00f7 3 does not terminate \u2014 the derived price must keep its places.
    expect(await screen.findByText(/= £416\.6667 a unit/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Record buy' }));
    await waitFor(() => expect(props.onBuyMore).toHaveBeenCalled());
    const trade = props.onBuyMore.mock.calls[0][0];
    expect(trade.charges.toString()).toBe('0');
    // Units \u00d7 derived price returns the typed total to the penny.
    expect(trade.price.times(trade.quantity).toDecimalPlaces(2).toString()).toBe('1250');
  });

  it('a sale from the total treats it as the proceeds, fees inside', async () => {
    const props = tradeProps();
    render(<HoldingRegisterModal {...props} />);
    await screen.findByText('Buy');
    fireEvent.click(screen.getByRole('button', { name: 'Sell' }));

    fireEvent.click(screen.getByRole('button', { name: 'Total received' }));
    expect(screen.queryByLabelText('Fees')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText(/Total received \(GBP\)/), { target: { value: '620' } });
    // Proceeds \u00a3620 against pooled cost 50 \u00d7 \u00a310: realised +\u00a3120.
    expect(await screen.findByText(/Proceeds £620\.00 · Realised £120\.00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }));
    await waitFor(() => expect(props.onSell).toHaveBeenCalled());
    const trade = props.onSell.mock.calls[0][0];
    expect(trade.fees.toString()).toBe('0');
    expect(trade.price.times(trade.quantity).toDecimalPlaces(2).toString()).toBe('620');
  });

  it('switching the entry mode clears the figure \u2014 a unit price is not a total', async () => {
    const props = tradeProps();
    render(<HoldingRegisterModal {...props} />);
    await screen.findByText('Buy');
    fireEvent.click(screen.getByRole('button', { name: 'Buy more' }));
    fireEvent.change(screen.getByLabelText(/Price per unit/), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Total cost' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unit price' }));
    expect(screen.getByLabelText(/Price per unit/)).toHaveValue('');
  });
});

describe('HoldingRegisterModal \u2014 deleting a trade', () => {
  /**
   * A deletion says the trade never happened \u2014 a different sentence from
   * a sale. The event, its companions and the snapshot refold are pinned;
   * the two refusals guard the histories that cannot survive it.
   */
  const TWO_BUYS = [
    {
      id: 'evt-1', accountId: 'acct-1', symbol: 'RR.L', securityName: 'Rolls-Royce Holdings',
      date: '2026-08-01', kind: 'buy' as const, quantity: '100', price: '10', fees: null,
      amount: '1000', currency: 'GBP', source: 'manual' as const
    },
    {
      id: 'evt-2', accountId: 'acct-1', symbol: 'RR.L', securityName: 'Rolls-Royce Holdings',
      date: '2026-08-15', kind: 'buy' as const, quantity: '50', price: '12', fees: null,
      amount: '600', currency: 'GBP', source: 'manual' as const
    }
  ];

  beforeEach(() => {
    mockListPrices.mockResolvedValue([]);
    mockListEvents.mockResolvedValue(TWO_BUYS);
    mockDeleteEvent.mockResolvedValue({
      date: '2026-08-15', kind: 'buy', quantity: '50', amount: '600', symbol: 'RR.L'
    });
    __setAppContextValue({
      transactions: [
        {
          id: 'txn-open-2', accountId: 'acct-1', date: new Date('2026-08-15T00:00:00.000Z'),
          description: 'Opening position \u2014 50 RR.L', amount: 600, type: 'income', category: 'cat-adjust'
        }
      ],
      updateTransaction: mockUpdateTransaction,
      deleteTransaction: mockDeleteTransaction
    });
  });

  afterEach(() => __resetAppContextValue());

  it('deletes the event, its register row, and refolds the snapshot from the survivor', async () => {
    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    fireEvent.click((await screen.findAllByRole('button', { name: /delete this buy/i }))[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete the trade' }));

    await waitFor(() => expect(mockDeleteEvent).toHaveBeenCalledWith('evt-2'));
    expect(mockDeleteTransaction).toHaveBeenCalledWith('txn-open-2');
    // The surviving buy alone: 100 units at £10.
    const [patchedId, patch] = mockUpdateInvestment.mock.calls[0];
    expect(patchedId).toBe('inv-1');
    expect(patch.quantity.toString()).toBe('100');
    expect(patch.averageCost.toString()).toBe('10');
    expect(await screen.findByText(/a deletion is not a sale/)).toBeInTheDocument();
  });

  it('refuses to delete the only trade \u2014 the holding is the thing to delete', async () => {
    mockListEvents.mockResolvedValue([TWO_BUYS[0]]);
    render(<HoldingRegisterModal holding={holding()} onClose={vi.fn()} onPricesChanged={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: /delete this buy/i }));
    expect(await screen.findByText(/only trade — delete the holding itself/)).toBeInTheDocument();
    expect(mockDeleteEvent).not.toHaveBeenCalled();
  });
});
