import React from 'react';
import { formatCurrency } from '../utils/currency-decimal';
import { carriesInterestRate } from '../utils/interestRate';
import { formatCount } from '../utils/localeFormat';
import { fixedSumWords } from '../utils/loanPayoffWords';
import {
  asksInterestRate,
  asksLoanTerms,
  draftFigures,
  type InterestMethodChoice,
  type LoanTermsDraft,
} from '../utils/loanTermsForm';

/**
 * A LOAN'S INTEREST FIELDS: how the lender charges interest, the rate, and
 * for interest added at the start the three figures (owner, 3 Dec 2026).
 *
 * One implementation, drawn by the add-account form and by Account Settings
 * alike; what is read and saved from it is utils/loanTermsForm's. Asked of a
 * loan, a mortgage and a liability and of nothing else.
 *
 * Plain text fields, not number inputs: a number input drops a trailing "4."
 * while the person is still typing "4.5". The total to repay is typed INSTEAD
 * of the number of payments when that is what the person knows; it is never
 * stored. The figures it all comes to are shown as the person types, each
 * "about", because a lender's own may differ a little, and in the account's
 * own currency: a form has no display currency to convert into.
 */

export interface LoanTermsFieldsProps {
  /** The account type chosen on the form. */
  type: unknown;
  draft: LoanTermsDraft;
  onChange: (draft: LoanTermsDraft) => void;
  /** Distinguishes the field ids when two forms could be on one page. */
  idPrefix: string;
  /** The account's own currency, which its loan figures are in. */
  currency?: string;
}

const FIELD_CLASS = 'w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300/50 dark:border-gray-600/50 rounded-xl focus:border-transparent dark:text-white';
const LABEL_CLASS = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const NOTE_CLASS = 'mt-1 text-xs text-gray-500 dark:text-gray-400';

const METHOD_OPTIONS: readonly { value: InterestMethodChoice; label: string }[] = [
  { value: '', label: 'Not said' },
  { value: 'reducing', label: 'Added as it goes (most mortgages and bank loans)' },
  { value: 'added', label: 'Added in full at the start (most car finance)' },
];

export default function LoanTermsFields({ type, draft, onChange, idPrefix, currency }: LoanTermsFieldsProps): React.JSX.Element | null {
  if (!carriesInterestRate(type)) return null;

  const set = (field: keyof LoanTermsDraft, value: string): void => onChange({ ...draft, [field]: value });
  const isMethod = (value: string): value is InterestMethodChoice => value === '' || value === 'reducing' || value === 'added';
  const figures = asksLoanTerms(type, draft.interestMethod) ? draftFigures(draft) : null;
  const id = (name: string): string => `${idPrefix}-${name}`;

  const textField = (name: keyof LoanTermsDraft, label: string, placeholder: string, inputMode: 'decimal' | 'numeric') => (
    <div>
      <label htmlFor={id(name)} className={LABEL_CLASS}>{label}</label>
      <input
        id={id(name)}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        value={draft[name]}
        onChange={(e) => set(name, e.target.value)}
        placeholder={placeholder}
        className={FIELD_CLASS}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={id('interest-method')} className={LABEL_CLASS}>How is interest charged?</label>
        <select
          id={id('interest-method')}
          value={draft.interestMethod}
          onChange={(e) => { if (isMethod(e.target.value)) set('interestMethod', e.target.value); }}
          className={FIELD_CLASS}
        >
          {METHOD_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>

      {asksInterestRate(type, draft.interestMethod) && (
        <div>
          <label htmlFor={id('interest-rate')} className={LABEL_CLASS}>Interest rate (% a year)</label>
          <input
            id={id('interest-rate')}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={draft.interestRate}
            onChange={(e) => set('interestRate', e.target.value)}
            placeholder="e.g. 4.5"
            aria-describedby={id('interest-rate-note')}
            className={FIELD_CLASS}
          />
          <p id={id('interest-rate-note')} className={NOTE_CLASS}>
            Used to estimate when this will be paid off and what the
            interest will come to. No interest is added to the account
            from it. Leave it blank if you would rather not say.
          </p>
        </div>
      )}

      {asksLoanTerms(type, draft.interestMethod) && (
        <div className="space-y-3">
          <p className={NOTE_CLASS}>
            The lender added the interest for the whole loan to what you
            borrowed, so the balance already includes it. Enter what you
            borrowed and the monthly payment, then either the number of
            payments or the total to repay, and the rest is worked out. Used
            only for estimates: nothing is added to the account from these.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {textField('borrowed', 'Amount borrowed', 'e.g. 12,000', 'decimal')}
            {textField('monthlyPayment', 'Monthly payment', 'e.g. 250', 'decimal')}
            {textField('termMonths', 'Number of monthly payments', 'e.g. 48', 'numeric')}
            {textField('totalToRepay', 'Or the total to repay', 'e.g. 13,500', 'decimal')}
          </div>
          {figures && (
            <div data-testid={id('loan-figures')} className={NOTE_CLASS}>
              {fixedSumWords(figures, { money: amount => formatCurrency(amount, currency), count: formatCount })
                .map(sentence => <p key={sentence}>{sentence}</p>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
