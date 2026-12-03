import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AddAccountModal from './AddAccountModal';
import { PreferencesProvider } from '../contexts/PreferencesContext';
import { __resetAppContextValue, __setAppContextValue } from '../test/mocks/AppContextSupabase';
import type { Account } from '../types';

type NewAccountPayload = Omit<Account, 'id'> & { initialBalance?: number };
type AddAccountModalProps = React.ComponentProps<typeof AddAccountModal>;

// Optional parameter on purpose: the context's own mock types addAccount as a
// no-arg callback, and a required parameter would not fit it.
const addAccount = vi.fn((account?: NewAccountPayload) =>
  Promise.resolve({ ...account, id: 'new-account' })
);

const lastPayload = (): NewAccountPayload | undefined => addAccount.mock.calls[0]?.[0];

const renderModal = (props: Partial<AddAccountModalProps> = {}) =>
  render(
    <PreferencesProvider>
      <AddAccountModal isOpen onClose={vi.fn()} {...props} />
    </PreferencesProvider>
  );

/**
 * Fields are addressed by accessible role + name throughout, never by
 * placeholder. That is itself an assertion: a label that loses its `htmlFor`,
 * or a control that loses its `id`, has no accessible name and these queries
 * fail — whereas a placeholder query would keep passing while a screen reader
 * announced the field as unlabelled.
 *
 * The balance is a MoneyInput, which renders `type="text"` + `inputMode="decimal"`,
 * so it is a `textbox` rather than a `spinbutton`.
 */
// Case-insensitive since 15 August: the labels moved to sentence case
// ("Account name", "Opening balance") so they read like the rest of the app
// and like the new "Opening balance as of" beside them.
const nameField = () => screen.getByRole('textbox', { name: /Account Name/i });
const balanceField = () => screen.getByRole('textbox', { name: /Opening balance$/i });
const submitButton = () => screen.getByRole('button', { name: 'Add Account' });

/** Fill in the name and balance the form requires, then choose Credit Card. */
const startACard = () => {
  fireEvent.change(nameField(), { target: { value: 'Amex' } });
  fireEvent.change(balanceField(), { target: { value: '-250' } });
  fireEvent.click(screen.getByRole('button', { name: /Credit Card/ }));
};

beforeEach(() => {
  addAccount.mockClear();
  __setAppContextValue({ addAccount });
});

afterEach(() => {
  __resetAppContextValue();
});

describe('AddAccountModal — a card is created holding its last 4 digits only', () => {
  it('stores the LAST four of a pasted card number, not the first', async () => {
    renderModal();
    startACard();

    fireEvent.change(screen.getByRole('textbox', { name: /Card Number/ }), {
      target: { value: '4929 1234 5678 9012' }
    });
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()?.accountNumber).toBe('9012');
  });

  it('keeps the whole number in the field so the right four can be taken', () => {
    renderModal();
    startACard();

    const field = screen.getByRole('textbox', { name: /Card Number/ });
    fireEvent.change(field, { target: { value: '4929123456789012' } });

    // Capping the input would have left '4929' — the wrong four.
    expect(field).toHaveValue('4929123456789012');
  });

  it('tells the user what will be stored rather than offering them a choice', () => {
    renderModal();
    startACard();

    fireEvent.change(screen.getByRole('textbox', { name: /Card Number/ }), {
      target: { value: '4929123456789012' }
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Saving will store 9012 and discard the rest.'
    );
  });

  it('leaves a bank account number whole', async () => {
    renderModal();

    fireEvent.change(nameField(), { target: { value: 'HSBC Current' } });
    fireEvent.change(balanceField(), { target: { value: '1000' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Bank account number' }), {
      target: { value: '12345678' }
    });
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()?.accountNumber).toBe('12345678');
  });

  it('stores nothing at all when the card number is left blank', async () => {
    renderModal();
    startACard();

    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()?.accountNumber).toBeUndefined();
  });
});

describe('AddAccountModal — every field is announced by its visible label', () => {
  /** Asserts the control's accessible name comes from a visible <label for=...>. */
  const expectVisibleLabel = (control: HTMLElement, text: RegExp): void => {
    expect(control.id).not.toBe('');
    const label = document.querySelector<HTMLLabelElement>(`label[for="${control.id}"]`);
    expect(label).not.toBeNull();
    expect(label?.textContent ?? '').toMatch(text);
  };

  it('exposes every field by role and accessible name', () => {
    renderModal();

    expect(nameField()).toBeInTheDocument();
    expect(balanceField()).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Currency/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Financial Institution/ })).toBeInTheDocument();
    // These two carry an explicit aria-label, which wins over the visible
    // label, so they are named by it rather than by the label text.
    expect(screen.getByRole('textbox', { name: 'Bank sort code' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Bank account number' })).toBeInTheDocument();
  });

  it('derives each accessible name from a visible label, not an aria-label', () => {
    renderModal();

    expectVisibleLabel(nameField(), /Account Name/i);
    expectVisibleLabel(balanceField(), /Opening balance$/i);
    expectVisibleLabel(screen.getByRole('combobox', { name: /Currency/i }), /Currency/i);
    expectVisibleLabel(screen.getByRole('textbox', { name: /Financial Institution/ }), /Financial Institution/);
  });

  /** Every currently-mounted control whose aria-label hides its visible label. */
  const labelInNameViolations = (): string[] => {
    const controls = Array.from(
      screen.getByRole('dialog').querySelectorAll<HTMLElement>('input, select, textarea')
    );
    return controls.flatMap((control) => {
      const ariaLabel = control.getAttribute('aria-label');
      if (ariaLabel === null || control.id === '') return [];
      const label = document.querySelector<HTMLLabelElement>(`label[for="${control.id}"]`);
      const visible = (label?.textContent ?? '').replace(/\(Optional\)/i, '').trim();
      if (visible === '') return [];
      return ariaLabel.toLowerCase().includes(visible.toLowerCase())
        ? []
        : [`visible "${visible}" is not contained in accessible name "${ariaLabel}"`];
    });
  };

  // WCAG 2.5.3: an aria-label replaces the visible label as the accessible
  // name, so speaking the visible label must still reach the field. Checked in
  // both states — the card fields are not mounted for a bank account, so a
  // single default render would miss them entirely.
  it('never overrides a visible label with an aria-label that omits it', () => {
    renderModal();
    expect(labelInNameViolations()).toEqual([]);
  });

  it('never overrides a visible label once the card fields are showing', () => {
    renderModal();
    startACard();
    expect(labelInNameViolations()).toEqual([]);
  });

  it('lets the card number field be reached by its visible label', () => {
    renderModal();
    startACard();

    // Was named "Last four digits of the card number", which does not contain
    // the visible "Card Number — last 4 digits only".
    expectVisibleLabel(screen.getByRole('textbox', { name: /Card Number/ }), /Card Number/);
  });

  it('leaves no form control relying on placeholder text for its name', () => {
    renderModal();

    const controls = Array.from(
      screen.getByRole('dialog').querySelectorAll<HTMLElement>('input, select, textarea')
    );
    expect(controls.length).toBeGreaterThan(0);

    const unnamed = controls.filter((control) => {
      const labelled = control.id !== '' && document.querySelector(`label[for="${control.id}"]`) !== null;
      return !labelled && !control.getAttribute('aria-label') && !control.getAttribute('aria-labelledby');
    });
    expect(unnamed.map((control) => control.outerHTML)).toEqual([]);
  });
});

describe('AddAccountModal — the account type buttons are a labelled group', () => {
  it('labels the group and reports the selected type', () => {
    renderModal();

    const group = screen.getByRole('group', { name: /Account Type/i });
    expect(within(group).getByRole('button', { name: /Current Account/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: /Savings Account/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('moves the pressed state when another type is chosen', () => {
    renderModal();

    const group = screen.getByRole('group', { name: /Account Type/i });
    fireEvent.click(within(group).getByRole('button', { name: /Savings Account/ }));

    expect(within(group).getByRole('button', { name: /Savings Account/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: /Current Account/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('swaps the bank fields for card fields on a credit card', () => {
    renderModal();
    startACard();

    expect(screen.queryByRole('textbox', { name: 'Bank sort code' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Card Number/ })).toBeInTheDocument();
  });
});

describe('AddAccountModal — submission', () => {
  it('submits values entered through role-based queries', async () => {
    const onAccountCreated = vi.fn();
    renderModal({ onAccountCreated });

    fireEvent.change(nameField(), { target: { value: 'Everyday Current' } });
    fireEvent.change(balanceField(), { target: { value: '250.75' } });
    fireEvent.change(screen.getByRole('combobox', { name: /Currency/i }), { target: { value: 'USD' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Financial Institution/ }), {
      target: { value: 'HSBC' }
    });

    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()).toMatchObject({
      name: 'Everyday Current',
      type: 'current',
      balance: 250.75,
      currency: 'USD',
      institution: 'HSBC'
    });
    await waitFor(() => expect(onAccountCreated).toHaveBeenCalledWith('new-account'));
  });

  it('strips sort code formatting before saving', async () => {
    renderModal();

    fireEvent.change(nameField(), { target: { value: 'Joint Savings' } });
    fireEvent.change(balanceField(), { target: { value: '10' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Bank sort code' }), {
      target: { value: '123456' }
    });

    expect(screen.getByRole('textbox', { name: 'Bank sort code' })).toHaveValue('12-34-56');

    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()?.sortCode).toBe('123456');
  });

  /*
   * This asserted the OPPOSITE until 15 August: the balance was `required`, so
   * native constraint validation blocked the submit and a blank box was
   * refused.
   *
   * Claude Design overturned it, and the reason is the kind a test cannot see:
   * an account opened today with nothing in it HAS a balance, and it is £0.00.
   * Marking the field required made a person type a zero to satisfy a
   * validator. Blank is not a missing answer here; it is the commonest one.
   */
  it('saves a blank balance as zero, because zero is a real answer', async () => {
    renderModal();

    fireEvent.change(nameField(), { target: { value: 'No Balance' } });
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalled());
    expect(addAccount.mock.calls[0][0]).toMatchObject({ balance: 0 });
  });

  it('never lets letters into the balance in the first place', () => {
    /*
     * Written first as "still refuses something typed that is not a number",
     * asserting the submit was blocked — and it failed, because the account
     * saved. The money input FILTERS as you type, so "abc" never reaches
     * state: the field stays empty, empty now means zero, and zero saves.
     *
     * That is the better behaviour and the assertion was wrong about it. The
     * validator's `isNaN` arm is still right to exist — it guards the state,
     * not the keyboard — but the case cannot be reached through the UI, and a
     * test claiming otherwise would be describing a modal that does not exist.
     */
    renderModal();

    fireEvent.change(balanceField(), { target: { value: 'abc' } });

    expect((balanceField() as HTMLInputElement).value).not.toContain('a');
  });
});

/**
 * THE OPENING BALANCE, AND WHEN IT WAS TRUE.
 *
 * The figure was labelled "Current Balance" and stored as `openingBalance`,
 * dated `new Date()` — written silently and never shown. The register builds
 * its running balance FORWARD from it (AccountTransactions.tsx), so the label
 * and the behaviour disagreed in the one case that costs money: add an
 * account, type what the bank says today, then import a year of history, and
 * the year lands on top of a figure that already included it.
 *
 * The owner's ruling, 15 August: the field is the OPENING balance and says so,
 * and the date it was true is a field rather than an assumption.
 */
describe('AddAccountModal — the opening balance', () => {
  it('asks for an opening balance, not a current one', () => {
    renderModal();

    expect(screen.getByLabelText(/Opening balance$/i)).toBeInTheDocument();
    // The old wording, which said one thing while the code stored another.
    expect(screen.queryByLabelText(/Current Balance/i)).not.toBeInTheDocument();
  });

  it('defaults the as-of date to today, since that is right for a fresh account', () => {
    renderModal();

    // `DatePicker` shows dd/mm/yyyy, not the ISO value it holds — the app is
    // en-GB and the field reads the way the rest of the app's dates do. The
    // suite runs on a frozen clock, so "today" is read rather than assumed.
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    expect(screen.getByLabelText('Opening balance as of'))
      .toHaveValue(`${dd}/${mm}/${today.getFullYear()}`);
  });

  it('saves the date the user chose rather than the moment the row was written', async () => {
    renderModal();

    fireEvent.change(nameField(), { target: { value: 'Imported Account' } });
    // Typed the way a person types it, which is what the field accepts.
    const asOf = screen.getByLabelText('Opening balance as of');
    fireEvent.change(asOf, { target: { value: '06/04/2018' } });
    fireEvent.blur(asOf);
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalled());
    const saved = addAccount.mock.calls[0][0] as { openingBalanceDate?: Date };
    expect(saved.openingBalanceDate?.getFullYear()).toBe(2018);
    expect(saved.openingBalanceDate?.getMonth()).toBe(3); // April
    expect(saved.openingBalanceDate?.getDate()).toBe(6);
  });

  it('carries the typed figure into openingBalance, which is what the register reads', async () => {
    renderModal();

    fireEvent.change(nameField(), { target: { value: 'Opening Figure' } });
    fireEvent.change(balanceField(), { target: { value: '1250.00' } });
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalled());
    expect(addAccount.mock.calls[0][0]).toMatchObject({
      balance: 1250,
      openingBalance: 1250,
    });
  });

  it('marks nothing with an asterisk, since the optional fields say so themselves', () => {
    // Two conventions for one question (Claude Design, item 4): `*` on the
    // required ones AND `(Optional)` on the rest. `(Optional)` is the plainer
    // and needs no legend, so the stars go.
    const { container } = renderModal();
    expect(container.textContent).not.toContain('Name *');
    expect(container.textContent).not.toContain('Type *');
    expect(container.textContent).not.toContain('Currency *');
  });
});

describe('AddAccountModal \u2014 the investment cash register', () => {
  /**
   * One tick instead of create-then-link (owner, 30 Aug): an Investment
   * account offers 'Add a cash register to this investment'. Ticked, the
   * submit creates BOTH \u2014 the cash account carries ' (Cash)' on the name,
   * is itself investment-typed, and is born paired via parentAccountId.
   */
  const tickBox = () => screen.getByRole('checkbox', { name: /Add a cash register/i });

  const startAnInvestment = () => {
    fireEvent.change(nameField(), { target: { value: 'Synthetic Broker ISA' } });
    fireEvent.change(balanceField(), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: /Investment/ }));
  };

  it('offers the box only for an investment account, unticked', () => {
    renderModal();
    expect(screen.queryByRole('checkbox', { name: /Add a cash register/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Investment/ }));
    expect(tickBox()).not.toBeChecked();
    // The cash balance field waits behind the tick.
    expect(screen.queryByRole('textbox', { name: /cash account/i })).not.toBeInTheDocument();
  });

  it('creates both accounts \u2014 the cash one named, typed, dated and paired', async () => {
    renderModal();
    startAnInvestment();
    fireEvent.click(tickBox());
    fireEvent.change(
      screen.getByRole('textbox', { name: /Opening balance \u2014 cash account/i }),
      { target: { value: '250' } }
    );
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(2));
    const investment = addAccount.mock.calls[0]?.[0];
    const cash = addAccount.mock.calls[1]?.[0];
    expect(investment?.name).toBe('Synthetic Broker ISA');
    expect(cash?.name).toBe('Synthetic Broker ISA (Cash)');
    // Investment-typed, NOT current \u2014 it moves inside the investment on
    // the Accounts page and counts towards its value.
    expect(cash?.type).toBe('investment');
    expect(cash?.openingBalance).toBe(250);
    expect(cash?.parentAccountId).toBe('new-account');
    expect(cash?.openingBalanceDate).toEqual(investment?.openingBalanceDate);
  });

  it('a blank cash balance means zero, like the main field', async () => {
    renderModal();
    startAnInvestment();
    fireEvent.click(tickBox());
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(2));
    expect(addAccount.mock.calls[1]?.[0]?.openingBalance).toBe(0);
  });

  it('unticked creates one account, exactly as before', async () => {
    renderModal();
    startAnInvestment();
    fireEvent.click(submitButton());

    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
  });
});

describe('AddAccountModal: a loan\'s interest, from the same fields as Account Settings (owner, 3 Dec 2026)', () => {
  const startALoan = (type: RegExp = /^Loan/) => {
    fireEvent.change(nameField(), { target: { value: 'Synthetic Car Finance' } });
    fireEvent.change(balanceField(), { target: { value: '-60000' } });
    fireEvent.click(screen.getByRole('button', { name: type }));
  };
  const submit = () => fireEvent.submit(nameField().closest('form') as HTMLFormElement);

  it('asks whether a loan is owed or owing, and takes the amount without a sign', async () => {
    renderModal();
    startALoan();
    // The sign typed before the type was chosen is not carried in.
    const amount = screen.getByRole('textbox', { name: 'Amount you owe' }) as HTMLInputElement;
    expect(amount.value).toBe('60,000.00');
    fireEvent.change(amount, { target: { value: '-45000' } });
    expect(amount.value).not.toContain('-');
    expect(screen.getByRole('button', { name: /^I owe it/ })).toHaveAttribute('aria-pressed', 'true');
    submit();
    await waitFor(() => expect(addAccount).toHaveBeenCalled());
    expect(lastPayload()).toMatchObject({ type: 'loan', balance: -45000, openingBalance: -45000 });
  });

  it('saves a loan you are owed as money held', async () => {
    renderModal();
    startALoan();
    fireEvent.click(screen.getByRole('button', { name: /^I am owed it/ }));
    expect(screen.getByRole('textbox', { name: 'Amount you are owed' })).toHaveValue('60,000.00');
    submit();
    await waitFor(() => expect(addAccount).toHaveBeenCalled());
    expect(lastPayload()).toMatchObject({ type: 'loan', balance: 60000, openingBalance: 60000 });
  });

  it('saves a liability as owed without asking, and asks nothing of other types', async () => {
    renderModal();
    expect(screen.queryByRole('button', { name: /^I owe it/ })).not.toBeInTheDocument();
    fireEvent.change(nameField(), { target: { value: 'Synthetic Debt' } });
    fireEvent.click(screen.getByRole('button', { name: /^Liability/ }));
    expect(screen.queryByRole('button', { name: /^I owe it/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount you owe' }), { target: { value: '250' } });
    submit();
    await waitFor(() => expect(addAccount).toHaveBeenCalled());
    expect(lastPayload()).toMatchObject({ type: 'liability', balance: -250, openingBalance: -250 });
  });

  it('asks only of money owed', () => {
    renderModal();
    expect(screen.queryByLabelText('How is interest charged?')).not.toBeInTheDocument();
    startALoan();
    expect(screen.getByLabelText('How is interest charged?')).toBeInTheDocument();
    expect(screen.getByLabelText('Interest rate (% a year)')).toBeInTheDocument();
  });

  it('creates a loan with the rate it was given', async () => {
    renderModal();
    startALoan();
    fireEvent.change(screen.getByLabelText('How is interest charged?'), { target: { value: 'reducing' } });
    fireEvent.change(screen.getByLabelText('Interest rate (% a year)'), { target: { value: '5.9' } });
    fireEvent.click(submitButton());
    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()).toMatchObject({ type: 'loan', interestMethod: 'reducing', interestRate: 5.9 });
  });

  it('creates car finance with its three figures, and sends nothing that was not said', async () => {
    renderModal();
    startALoan();
    fireEvent.change(screen.getByLabelText('How is interest charged?'), { target: { value: 'added' } });
    fireEvent.change(screen.getByLabelText('Amount borrowed'), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText('Monthly payment'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Number of monthly payments'), { target: { value: '60' } });
    expect(screen.getByTestId('add-account-loan-figures')).toHaveTextContent('about 7.7% APR');
    fireEvent.click(submitButton());
    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    expect(lastPayload()).toMatchObject({
      interestMethod: 'added', loanAmountBorrowed: 50000, loanMonthlyPayment: 1000, loanTermMonths: 60,
    });
    expect(lastPayload()).not.toHaveProperty('interestRate');
  });

  it('refuses figures that cannot all be right, in words, and creates nothing', async () => {
    renderModal();
    startALoan(/^Liability/);
    fireEvent.change(screen.getByLabelText('How is interest charged?'), { target: { value: 'added' } });
    fireEvent.change(screen.getByLabelText('Monthly payment'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Or the total to repay'), { target: { value: '60500' } });
    fireEvent.click(submitButton());
    expect(await screen.findByText(/^The total to repay is not a whole number of monthly payments/)).toBeInTheDocument();
    expect(addAccount).not.toHaveBeenCalled();
  });

  it('sends none of the five for an account that is not money owed', async () => {
    renderModal();
    fireEvent.change(nameField(), { target: { value: 'Everyday' } });
    fireEvent.click(submitButton());
    await waitFor(() => expect(addAccount).toHaveBeenCalledTimes(1));
    for (const key of ['interestRate', 'interestMethod', 'loanAmountBorrowed', 'loanMonthlyPayment', 'loanTermMonths']) {
      expect(lastPayload()).not.toHaveProperty(key);
    }
  });
});
