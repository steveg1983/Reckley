import React, { useState } from 'react';
import { useApp } from '../../contexts/AppContextSupabase';
import { useToast } from '../../contexts/ToastContext';
import { ResponsiveModal } from '../ResponsiveModal';
import AccountSelector from '../common/AccountSelector';
import DatePicker from '../common/DatePicker';
import MoneyInput from '../common/MoneyInput';
import CategorySelector from '../CategorySelector';
import ExpectedRepeatFields from './ExpectedRepeatFields';
import { expectedDraftFrom, penniesFromInput } from '../../utils/expectedDraft';
import { crossedCurrencies } from '../../utils/crossCurrencyTransfer';
import { toDecimal } from '../../utils/decimal';
import type { ExpectedPlanItem, ExpectedRepeat } from '../../types';

/**
 * Edit an expected item made by hand, whole (owner, 2 Dec 2026). The same
 * fields the add forms saved it from, read by the same rule
 * (utils/expectedDraft). Its first date may be any day: an item that has been
 * repeating for months has a first date in the past, and moving it does not
 * make it a transaction. Says about single dates stay with their dates.
 */
export interface ExpectedItemModalProps {
  plan: ExpectedPlanItem;
  onClose: () => void;
}

type FieldErrors = Partial<Record<'account' | 'description' | 'amount' | 'otherAmount' | 'category' | 'ends' | 'form', string>>;

const fieldClass =
  'w-full px-3 py-3 sm:py-2 text-base sm:text-sm bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-500 rounded-lg dark:text-white min-h-[48px] sm:min-h-[auto]';
const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';

export default function ExpectedItemModal({ plan, onClose }: ExpectedItemModalProps): React.JSX.Element {
  const { accounts, updateExpectedItem } = useApp();
  const { showSuccess } = useToast();
  const [accountId, setAccountId] = useState(plan.accountId);
  const [type, setType] = useState<'income' | 'expense' | 'transfer'>(
    plan.counterpartAccountId !== null ? 'transfer' : plan.direction === 'in' ? 'income' : 'expense'
  );
  const [counterpart, setCounterpart] = useState(plan.counterpartAccountId ?? '');
  const [description, setDescription] = useState(plan.description);
  const [amount, setAmount] = useState(toDecimal(plan.amountMinor).dividedBy(100).toFixed(2));
  const [otherAmount, setOtherAmount] = useState(
    plan.counterpartAmountMinor == null ? '' : toDecimal(plan.counterpartAmountMinor).dividedBy(100).toFixed(2)
  );
  const [categoryId, setCategoryId] = useState(plan.categoryId ?? '');
  const [firstDate, setFirstDate] = useState(plan.firstDate);
  const [repeats, setRepeats] = useState<ExpectedRepeat>(plan.repeats);
  const [endsOn, setEndsOn] = useState(plan.endsOn ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  // A transfer between currencies has a figure of its own on each side.
  const crossed = type === 'transfer' ? crossedCurrencies(accounts, accountId, counterpart) : null;

  const save = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const built = expectedDraftFrom({
      accountId, counterpartAccountId: counterpart, description, amount, type, categoryId, date: firstDate, repeats, endsOn,
    });
    if (!built.ok) {
      setErrors({ [built.field]: built.message });
      return;
    }
    const otherMinor = crossed ? penniesFromInput(otherAmount) : null;
    if (crossed && otherMinor === null) {
      setErrors({ otherAmount: `Enter about how much arrives, in ${crossed.to}.` });
      return;
    }
    // Named when there is one to store, or one stored before to clear.
    const otherSide = otherMinor !== null || plan.counterpartAmountMinor != null
      ? { counterpartAmountMinor: otherMinor }
      : {};
    setSaving(true);
    try {
      await updateExpectedItem(plan.id, { ...built.draft, ...otherSide });
      showSuccess('Expected item saved');
      onClose();
    } catch (error) {
      setErrors({ form: error instanceof Error ? error.message : 'The expected item could not be saved. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const error = (field: keyof FieldErrors): React.JSX.Element | null =>
    errors[field] ? <p role="alert" className="mt-1 text-sm text-red-500">{errors[field]}</p> : null;

  return (
    <ResponsiveModal isOpen onClose={onClose} title="Edit expected item" size="md" mobileSnapPoints={[0.9]}>
      <form onSubmit={event => { void save(event); }}>
        <div className="p-4 md:p-6 space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Expected, not a transaction: it is not in your ledger and not in any balance.
          </p>

          <div role="group" aria-label="Which way the money moves" className="grid grid-cols-3 gap-2">
            {([['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']] as const).map(([value, name]) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => { setType(value); setErrors({}); }}
                className={`px-4 py-2 min-h-[44px] rounded-lg font-medium ${
                  type === value ? 'bg-primary-action text-on-primary-action' : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          <div>
            <span className={labelClass}>Account</span>
            <AccountSelector
              accounts={accounts}
              selectedAccountId={accountId}
              onAccountChange={setAccountId}
              placeholder="Search or select account…"
              usePortal
              ariaLabel="Account the item is expected in"
            />
            {error('account')}
          </div>

          {type === 'transfer' && (
            <div>
              <span className={labelClass}>To Account</span>
              <AccountSelector
                accounts={accounts}
                excludeIds={accountId ? [accountId] : []}
                selectedAccountId={counterpart}
                onAccountChange={setCounterpart}
                placeholder="Search or select the account the money moves to…"
                usePortal
                ariaLabel="Account the expected transfer moves to"
              />
              {error('category')}
            </div>
          )}

          <div>
            <label htmlFor="expected-edit-description" className={labelClass}>Description</label>
            <input
              id="expected-edit-description"
              type="text"
              value={description}
              maxLength={500}
              onChange={event => setDescription(event.target.value)}
              className={fieldClass}
            />
            {error('description')}
          </div>

          <div>
            <label htmlFor="expected-edit-amount" className={labelClass}>
              {crossed ? `Amount leaving (${crossed.from})` : 'Amount'}
            </label>
            <MoneyInput id="expected-edit-amount" value={amount} onChange={setAmount} className={fieldClass} />
            {error('amount')}
          </div>

          {crossed && (
            <div>
              <label htmlFor="expected-edit-other-amount" className={labelClass}>
                About how much arrives ({crossed.to})
              </label>
              <MoneyInput id="expected-edit-other-amount" value={otherAmount} onChange={setOtherAmount} className={fieldClass} />
              {error('otherAmount')}
            </div>
          )}

          {type !== 'transfer' && (
            <div>
              <span className={labelClass}>Category (optional)</span>
              <CategorySelector
                selectedCategory={categoryId}
                onCategoryChange={setCategoryId}
                transactionType={type}
                placeholder="Category..."
                allowCreate={false}
                showHelperText={false}
                usePortal
              />
              {error('category')}
            </div>
          )}

          <div>
            <label htmlFor="expected-edit-first-date" className={labelClass}>
              {repeats === 'none' ? 'Date' : 'First date'}
            </label>
            <DatePicker id="expected-edit-first-date" value={firstDate} onChange={setFirstDate} className={fieldClass} />
          </div>

          <ExpectedRepeatFields
            idPrefix="expected-edit"
            repeats={repeats}
            endsOn={endsOn}
            onRepeatsChange={setRepeats}
            onEndsOnChange={setEndsOn}
            endsError={errors.ends ?? null}
          />

          {errors.form && (
            <div role="alert" className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg">
              {errors.form}
            </div>
          )}
        </div>
        <div className="border-t border-gray-200 dark:border-gray-700 p-4 md:p-6 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex-1 justify-center px-4 py-2 min-h-[44px] text-sm border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 justify-center px-4 py-2 min-h-[44px] text-sm bg-[#1a2332] text-white rounded-lg hover:bg-secondary disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </ResponsiveModal>
  );
}
