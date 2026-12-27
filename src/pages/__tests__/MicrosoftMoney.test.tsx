import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MicrosoftMoney from '../MicrosoftMoney';
import { CARRY_ROWS } from '../microsoftMoneyRows';
import StripeService from '../../services/stripeService';
import { TRIAL_DAYS } from '../../utils/subscriptionLive';

/**
 * EVERY CLAIM ON THIS PAGE IS LITERALLY TRUE TODAY, AND THESE HOLD IT THERE.
 *
 * The page was written from an audit of the Money importer (30 Nov 2026) that
 * found "in part" or "no" for a good deal of a Money file. The owner's ruling
 * was to publish that as it is. What follows pins the rows a copy edit would
 * find easiest to improve into something untrue, and the sentences the audit
 * said must not be written at all.
 *
 * When the importer closes a gap, the row moves and its test moves with it, in
 * the same change. A test here failing is the page being asked whether it is
 * still telling the truth.
 */

vi.mock('@clerk/clerk-react', () => ({
  SignInButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SignUpButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const renderPage = (): void => {
  render(
    <MemoryRouter initialEntries={['/microsoft-money']}>
      <MicrosoftMoney />
    </MemoryRouter>
  );
};

const markOf = (what: string): string => {
  const row = CARRY_ROWS.find(candidate => candidate.what === what);
  if (!row) throw new Error(`no row called "${what}"`);
  return row.mark;
};

describe('what the table says comes across', () => {
  it('draws every audited row, under the heading for its mark', () => {
    renderPage();
    const table = screen.getByRole('table');
    for (const row of CARRY_ROWS) {
      expect(within(table).getByText(row.what)).toBeInTheDocument();
    }
    expect(within(table).getByRole('rowgroup', { name: 'Comes across' })).toBeInTheDocument();
    expect(within(table).getByRole('rowgroup', { name: 'Comes across in part' })).toBeInTheDocument();
    expect(within(table).getByRole('rowgroup', { name: 'Does not come across' })).toBeInTheDocument();
  });

  it('claims in full only what the importer carries in full', () => {
    for (const what of [
      'Accounts, open and closed',
      'Opening balances',
      'Transactions',
      'Splits',
      'Transfers',
      'Categories',
      'Cleared and reconciled marks',
      'Cheque numbers',
      'Investment accounts',
    ]) {
      expect(markOf(what)).toBe('+');
    }
  });

  it('says "in part" where it is in part', () => {
    // Trades and prices are a second import on the web edition; a payee is a
    // name on a transaction; bank and cash all arrive as current (a loan now
    // arrives as a loan, which is why the row no longer mentions one); no
    // exchange rates are read.
    for (const what of ['Investment trades and prices', 'Payees', 'Account types', 'Currencies']) {
      expect(markOf(what)).toBe('·');
    }
  });

  it('names what is left behind of the payees, and promises no list the app does not have', () => {
    // The app keeps no payee table for anybody: its Payees screen is drawn
    // from the names on transactions, so a payee a transaction uses is already
    // there after an import. What the file holds and the importer never reads
    // is the payee no transaction uses, and the address.
    const row = CARRY_ROWS.find(r => r.what === 'Payees');
    expect(row?.how).toMatch(/Payees screen is built from those/);
    expect(row?.how).toMatch(/no transaction uses/);
    expect(row?.how).toMatch(/addresses/);
    expect(row?.how).not.toMatch(/list is not built/);
  });

  it('says "no" where it is no', () => {
    for (const what of [
      'Budgets and scheduled bills',
      'Loan schedules, attachments, saved reports',
      'Classifications and void marks',
      'Password-protected files',
    ]) {
      expect(markOf(what)).toBe('−');
    }
  });
});

describe('rows dated after today (owner, 1-2 Dec 2026)', () => {
  it('says the import leaves them out and lists them, for transactions and for trades', () => {
    const transactions = CARRY_ROWS.find(r => r.what === 'Transactions')?.how;
    expect(transactions).toMatch(/up to today\. A row dated after today is not a transaction yet: it is left out and the import lists it\./);
    // Owner, 2 Dec 2026: "keep the past side". The page must not say a
    // transfer goes whole any more.
    expect(transactions).toMatch(/the side that has happened is imported, as a transfer whose other side is not in yet\./);
    expect(transactions).not.toMatch(/with the other side of any transfer/);
    expect(CARRY_ROWS.find(r => r.what === 'Investment trades and prices')?.how).toMatch(/A trade dated after today is left out and listed\./);
    expect(CARRY_ROWS.find(r => r.what === 'Opening balances')?.how).toMatch(/the transactions imported\./);
  });
});

describe('the rows that have moved', () => {
  it('no longer says a loan arrives as "other", or that savings arrive as current', () => {
    renderPage();
    expect(screen.queryByText(/arrives as “other”/)).not.toBeInTheDocument();
    expect(screen.queryByText(/savings included/)).not.toBeInTheDocument();
    expect(screen.getByText(/Current and savings accounts, credit cards, loans, assets, liabilities and investment accounts keep their type/)).toBeInTheDocument();
  });

  it('still says account types come across in part, and names the part that does not', () => {
    renderPage();
    // Money's cash accounts are filed as current accounts. Until that changes
    // the row stays where it is.
    expect(markOf('Account types')).toBe('·');
    expect(screen.getByText(/A cash account arrives as a current account\./)).toBeInTheDocument();
  });

  it('says where a cheque number lands', () => {
    renderPage();
    expect(screen.getByText(/added to its transaction’s notes, on a line of its own/)).toBeInTheDocument();
  });
});

describe('what the page must not say', () => {
  it('never claims the balances were checked against Money', () => {
    renderPage();
    // They are REBUILT from opening balances and transactions; nothing
    // compares the result with a figure Money showed.
    expect(screen.getByText(/rebuilt from the opening balance and the transactions/)).toBeInTheDocument();
    expect(screen.queryByText(/verified against/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/matches? Money/i)).not.toBeInTheDocument();
  });

  it('never says investments are included, without the second import', () => {
    renderPage();
    expect(screen.queryByText(/investments included/i)).not.toBeInTheDocument();
    expect(screen.getByText(/come in as a second import, in the web edition/)).toBeInTheDocument();
  });

  it('does not offer an offline program as something Money lacked', () => {
    renderPage();
    // Money WAS a program bought once and kept on your own machine (owner,
    // 30 Nov 2026). The desktop edition is LIKE Money in that.
    const newSince = screen.getByRole('heading', { name: 'What the years since have added' }).closest('section');
    if (!newSince) throw new Error('the "what has changed since" section is missing');
    expect(within(newSince).queryByText(/desktop|offline/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Like Money, it keeps your ledger in a file on your own machine/)).toBeInTheDocument();
  });

  it('does not say Money never had bank downloads, because it did', () => {
    renderPage();
    // Money's online services connected to banks until Microsoft switched
    // them off in January 2011, and it imported statement files. The page
    // says what Money had before it says what is here now.
    expect(screen.queryByText(/Money never had/i)).not.toBeInTheDocument();
    expect(screen.getByText(/until Microsoft switched its online services off in 2011/)).toBeInTheDocument();
    expect(screen.getByText(/OFX, QIF and CSV all work, as they did in Money/)).toBeInTheDocument();
  });

  it('sells no desktop edition that cannot be bought yet', () => {
    renderPage();
    // In testing, and "will be sold": nothing a visitor could try to buy today.
    expect(screen.getByText(/A desktop edition is in testing/)).toBeInTheDocument();
    expect(screen.getByText(/one payment for a version that is yours to keep, with no subscription and no bank feeds/)).toBeInTheDocument();
  });

  it('says the desktop edition is sold by version, and how far back fixes go', () => {
    renderPage();
    // Owner, 30 Nov 2026: sold as Money was. Fixes to a version are free, but
    // only while it is the current one or the one before; "free fixes" with
    // no limit would promise them for ever. Future tense throughout, because
    // no per-version update channel exists yet.
    const card = screen.getByText(/A desktop edition is in testing/);
    expect(card).toHaveTextContent('Fixes to your version will be free, for as long as it is the current one or the one before.');
    expect(card).toHaveTextContent('A later version will be a new purchase, and only if you want it.');
    expect(card).not.toHaveTextContent(/lifetime|for ever|forever|all future/i);
  });

  it('opens with what the app does, and says nothing about what a QIF export loses', () => {
    renderPage();
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Reckley opens your Microsoft Money file.');
    expect(heading).toHaveTextContent('No export to QIF first.');
    // Nobody measured a QIF export against the file, so the page compares
    // nothing with it. The only mention is that no export is asked for.
    expect(screen.getAllByText(/QIF/).filter(node => /los|drop|missing/i.test(node.textContent ?? ''))).toHaveLength(0);
  });

  it('says the import replaces what is there, and asks for a backup first', () => {
    renderPage();
    expect(screen.getByText(/replaces whatever the account already holds/)).toBeInTheDocument();
    expect(screen.getByText(/The file itself is never uploaded/)).toBeInTheDocument();
  });
});

describe('what it costs', () => {
  it('quotes the prices checkout charges, read from the plan catalogue', () => {
    renderPage();
    const plans = StripeService.getSubscriptionPlans();
    const premium = plans.find(plan => plan.tier === 'premium');
    const pro = plans.find(plan => plan.tier === 'pro');
    if (!premium || !pro) throw new Error('the catalogue has lost a plan');

    const costs = screen.getByRole('heading', { name: new RegExp(`Two plans, and ${TRIAL_DAYS} days`) }).closest('section');
    if (!costs) throw new Error('the cost section is missing');
    expect(costs).toHaveTextContent(`Premium is £${premium.price} a month or £${premium.yearlyPrice} a year`);
    expect(costs).toHaveTextContent(`Pro is £${pro.price} a month or £${pro.yearlyPrice} a year`);
  });

  it('names no price and no plan inside the iPhone app, which sells nothing', () => {
    window.Capacitor = { isNativePlatform: () => true };
    try {
      renderPage();
      expect(document.body).not.toHaveTextContent('£');
      expect(screen.queryByText(/What it costs/)).not.toBeInTheDocument();
      // The rest of the page is information, and stays.
      expect(screen.getByRole('table')).toBeInTheDocument();
    } finally {
      delete window.Capacitor;
    }
  });

  it('states the trial as it is, and that an ended plan deletes nothing', () => {
    renderPage();
    expect(screen.getAllByText(new RegExp(`${TRIAL_DAYS} days`)).length).toBeGreaterThan(0);
    expect(screen.getByText(/nothing is deleted: your ledger stays readable and exportable/)).toBeInTheDocument();
  });
});

describe('the page itself', () => {
  it('has one way home and the two account actions, and no app chrome', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Reckley home' })).toHaveAttribute('href', '/');
    expect(screen.getAllByRole('button', { name: 'Sign in' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /dashboard/i })).not.toBeInTheDocument();
  });

  it('names itself in the tab', () => {
    renderPage();
    expect(document.title).toBe('Reckley for Microsoft Money users');
  });
});
