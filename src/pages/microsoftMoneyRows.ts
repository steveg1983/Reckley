/**
 * WHAT A MICROSOFT MONEY FILE CARRIES INTO RECKLEY, row by row.
 *
 * The data behind the table on /microsoft-money (pages/MicrosoftMoney.tsx),
 * in a module of its own so the page file exports only its component and the
 * spec can read the rows directly.
 *
 * Audited against the importer's code on 30 Nov 2026 (services/import/msMoney).
 * Three marks: '+' comes across, '·' comes across in part, '−' does not. A row
 * moves up only in the same change that makes the importer do it.
 *
 * Moved so far, each in the change that taught the importer to do it (all
 * 30 Nov 2026): cheque numbers ('−' to '+'); then two halves of account types,
 * loans and savings. That row is still '·', and for one reason now: Money's
 * cash accounts arrive as current accounts, because no form here offers a
 * cash account to file them under.
 *
 * 2 Dec 2026: rows dated after today are left out and listed (the owner's
 * ruling that a transaction records money that has moved). Transactions stays
 * '+': by that ruling such a row is not yet a transaction, and every row that
 * is one comes across; the row says so in words rather than leave a reader to
 * find a missing post-dated cheque. Opening balances now say "imported",
 * because the balance is rebuilt from the rows written, not every row in the
 * file. Later the same day (owner: "keep the past side"): a transfer's side
 * whose date has come is imported even when its other side is left out, so
 * the row now says so instead of "with the other side of any transfer".
 */

export type Carried = '+' | '·' | '−';

export interface CarryRow {
  mark: Carried;
  what: string;
  how: string;
}

export const CARRY_ROWS: ReadonlyArray<CarryRow> = [
  { mark: '+', what: 'Accounts, open and closed', how: 'Closed accounts are kept and marked closed, with all their history.' },
  { mark: '+', what: 'Opening balances', how: 'Each balance is rebuilt from the opening balance and the transactions imported.' },
  { mark: '+', what: 'Transactions', how: 'Date, amount, payee name and memo, for every year in the file, up to today. A row dated after today is not a transaction yet: it is left out and the import lists it. A split goes whole, and so does a trade with its cash. When only one side of a transfer is dated after today, the side that has happened is imported, as a transfer whose other side is not in yet.' },
  { mark: '+', what: 'Splits', how: 'Kept as splits, each line with its own category and amount.' },
  { mark: '+', what: 'Transfers', how: 'Both sides linked to each other, including a transfer inside a split.' },
  { mark: '+', what: 'Categories', how: 'The whole tree, with income kept apart from expense.' },
  { mark: '+', what: 'Cleared and reconciled marks', how: 'A C arrives as cleared and an R as reconciled.' },
  { mark: '+', what: 'Cheque numbers', how: 'Each one is added to its transaction’s notes, on a line of its own. So is the payment number in a loan account.' },
  { mark: '+', what: 'Investment accounts', how: 'Each one arrives with its cash account nested inside it.' },
  { mark: '·', what: 'Investment trades and prices', how: 'Buys, sells and price history come in as a second import, in the web edition. Reinvestments and share splits are not read. A trade dated after today is left out and listed.' },
  { mark: '·', what: 'Payees', how: 'Each payee’s name arrives on its transactions, and the Payees screen is built from those. Payees that no transaction uses, and payee addresses, are not read.' },
  { mark: '·', what: 'Account types', how: 'Current and savings accounts, credit cards, loans, assets, liabilities and investment accounts keep their type. A cash account arrives as a current account.' },
  { mark: '·', what: 'Currencies', how: 'Each account keeps its own currency. Exchange rates are not read from the file.' },
  { mark: '−', what: 'Budgets and scheduled bills', how: 'Not read. You set these up again here.' },
  { mark: '−', what: 'Loan schedules, attachments, saved reports', how: 'Not read.' },
  { mark: '−', what: 'Classifications and void marks', how: 'Not read.' },
  { mark: '−', what: 'Password-protected files', how: 'Not supported, and nor are files from before Money 2002. Remove the password in Money first.' },
];
