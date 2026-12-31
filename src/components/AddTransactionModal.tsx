import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { PlusIcon } from '../components/icons';
import CategoryCreationModal from './CategoryCreationModal';
import { getCurrencySymbol } from '../utils/currency';
// Import { Modal, ModalBody, ModalFooter } from './common/Modal'; // Unused imports
import { ResponsiveModal } from './ResponsiveModal';
import MoneyInput from './common/MoneyInput';
import AccountSelector from './common/AccountSelector';
import CategorySelector from './CategorySelector';
import DatePicker from './common/DatePicker';
import { useModalForm } from '../hooks/useModalForm';
import { parseMoneyInput, toDecimal } from '../utils/decimal';
import { transferCategoryIdFor } from '../utils/transferRepoint';
import CrossCurrencyTransferDialog from './CrossCurrencyTransferDialog';
import { buildFxRecord } from '../utils/fx';
import {
  crossedCurrencies,
  destinationLegAmount,
  type ConfirmedConversion,
} from '../utils/crossCurrencyTransfer';
import MarkdownEditor from './MarkdownEditor';
import { ValidationService } from '../services/validationService';
import { FUTURE_DATE_MESSAGE, todayIsoDay } from '../utils/futureDate';
import { NewTransactionAttachments } from '@service';
import { useChosenFiles } from '../hooks/useChosenFiles';
import { EXPECTED_DATE_NOTE, dateMakesExpected, expectedDraftFrom } from '../utils/expectedDraft';
import ExpectedRepeatFields from './forecast/ExpectedRepeatFields';
import type { ExpectedPlanItemDraft, ExpectedRepeat } from '../types';
import { z } from 'zod';
import { LoadingButton } from './loading/LoadingState';
import { useToast } from '../contexts/ToastContext';
import { createScopedLogger } from '../loggers/scopedLogger';
import { ledgerDate } from '../utils/dayKey';

interface AddTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The account the form opens on. Omit it (the app-wide add, from the header
   * or the mobile +) and the picker starts empty, exactly as it always has.
   *
   * The account register passes its own account, so a transaction started from
   * a register lands in the register the user is looking at rather than making
   * them name the account they are already inside. The field stays EDITABLE:
   * it is a starting point, not a lock — an account picked here still wins.
   *
   * ─ THE ONE CONSTRAINT ─────────────────────────────────────────────────────
   * Read once, when this component MOUNTS: useModalForm freezes its initial
   * state (see its useState initialiser), so changing this prop on an
   * already-mounted modal does nothing. Every call site therefore MOUNTS the
   * modal when it opens and unmounts it when it closes — `{open && <Add… />}`
   * — which is what Layout and the register both do, and which is also what
   * gives each add a clean form rather than the last one's leftovers.
   */
  initialAccountId?: string;
}


/**
 * A draft the form has already refused AND explained, at the field that caused
 * it. Thrown rather than returned so useModalForm keeps the modal open (a clean
 * return is its success signal); caught without adding a second message.
 */
class DraftRefused extends Error {}

/**
 * Not a refusal — a QUESTION. The draft is good and nothing is wrong with it,
 * but it crosses a currency boundary and the figure that lands in the other
 * account is not one this form can know.
 *
 * Thrown for the same mechanical reason as {@link DraftRefused}: useModalForm
 * reads a clean return as success and would close the modal and discard the
 * draft, which is exactly what must not happen while a dialog is asking about
 * it. The draft is stashed first; the dialog's confirm handler finishes the
 * write. Nothing has been written to the ledger at this point — the question is
 * asked BEFORE the first row exists, so cancelling costs nothing and leaves
 * nothing behind.
 */
class ConversionPending extends Error {}

/** A validated draft, held while the dialog asks what the other side is worth. */
interface PendingConversion {
  description: string;
  /** The source leg's SIGNED amount — negative, a transfer leaves. */
  amount: number;
  accountId: string;
  targetAccountId: string;
  date: string;
  notes: string | undefined;
  from: string;
  to: string;
  /** Set when the date is after today: confirming saves this, and no row. */
  expected?: ExpectedPlanItemDraft;
}

interface FormData {
  description: string;
  amount: string;
  type: 'income' | 'expense' | 'transfer';
  category: string;
  accountId: string;
  date: string;
  notes: string;
  /** How an expected item repeats: read only when the date is after today. */
  repeats: ExpectedRepeat;
  endsOn: string;
}

export default function AddTransactionModal({ isOpen, onClose, initialAccountId }: AddTransactionModalProps): React.JSX.Element {
  const {
    accounts, categories,
    // The two writes that turn one row into a linked pair, and undo it if the
    // second half cannot be made. See onSubmit.
    createTransferCounterpart, deleteTransaction,
    // The cross-currency route, which mints nothing: two explicit legs joined
    // by the one verb that converts nothing. See confirmConversion.
    linkTransferPair,
    // "The date decides" (owner, 2 Dec 2026): a date after today saves one of
    // these instead of a transaction.
    createExpectedItem,
    addTransaction,
  } = useApp();
  const chosen = useChosenFiles(isOpen);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [createdCategoryId, setCreatedCategoryId] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [pendingConversion, setPendingConversion] = useState<PendingConversion | null>(null);
  const [conversionBusy, setConversionBusy] = useState(false);
  const { showSuccess, showError } = useToast();
  const logger = useMemo(() => createScopedLogger('AddTransactionModal'), []);
  
  const { formData, updateField, handleSubmit, isSubmitting } = useModalForm<FormData>(
    {
      description: '',
      amount: '',
      type: 'expense',
      category: '',
      // Where the caller sent us, or nothing. See initialAccountId: this is
      // the one read of it, and it happens on mount.
      accountId: initialAccountId ?? '',
      // The person's own day. toISOString() is the UTC day, which in British
      // Summer Time is yesterday for the first hour after midnight.
      date: todayIsoDay(),
      notes: '',
      repeats: 'none',
      endsOn: ''
    },
    {
      onSubmit: async (data) => {
        try {
          // Clear previous errors
          setValidationErrors({});

          if (data.type !== 'transfer' && data.category === '') {
            setValidationErrors({ category: 'Choose a category.' });
            throw new DraftRefused();
          }

          /**
           * THE DATE DECIDES (owner, 2 Dec 2026). A date after today is not a
           * transaction: it is saved as an EXPECTED item, never in the ledger
           * and never in a balance. The form has already said so under the
           * date; nothing below this branch runs for it.
           */
          if (dateMakesExpected(data.date)) {
            const built = expectedDraftFrom({
              accountId: data.accountId,
              counterpartAccountId: data.type === 'transfer' ? data.category : '',
              description: data.description,
              amount: data.amount,
              type: data.type,
              categoryId: data.type === 'transfer' ? '' : data.category,
              date: data.date,
              repeats: data.repeats,
              endsOn: data.endsOn,
            });
            if (!built.ok) {
              const field = built.field === 'account' ? 'general' : built.field === 'ends' ? 'endsOn' : built.field;
              setValidationErrors({ [field]: built.message });
              throw new DraftRefused();
            }
            const target = built.draft.counterpartAccountId;
            const crossed = target === null ? null : crossedCurrencies(accounts, built.draft.accountId, target);
            if (target !== null && crossed) {
              // One figure cannot be both sides, so the same dialog asks about the other.
              setPendingConversion({
                description: built.draft.description,
                amount: toDecimal(built.draft.amountMinor).dividedBy(100).negated().toNumber(),
                accountId: built.draft.accountId,
                targetAccountId: target,
                date: data.date,
                notes: undefined,
                from: crossed.from,
                to: crossed.to,
                expected: built.draft,
              });
              throw new ConversionPending();
            }
            await createExpectedItem(built.draft);
            showSuccess('Saved as expected');
            onClose();
            return;
          }

          const isTransfer = data.type === 'transfer';
          /**
           * ON A TRANSFER, `category` HOLDS THE TARGET ACCOUNT.
           *
           * The same convention the register's quick-add dock uses, so the two
           * add surfaces model a transfer the same way. What this form used to
           * do with the Transfer button is worth writing down, because it was
           * the worst version of the bug this batch is about: it wrote ONE row
           * typed 'transfer', with no target account, no counterpart and no
           * link — and signed it POSITIVE, so a transfer OUT read as money in.
           */
          const targetAccountId = isTransfer ? data.category : '';
          if (isTransfer) {
            if (!targetAccountId) {
              setValidationErrors({ category: 'Choose the account the money moved to.' });
              throw new DraftRefused();
            }
            if (targetAccountId === data.accountId) {
              setValidationErrors({
                category: 'A transfer needs two different accounts — pick the account the money went to.',
              });
              throw new DraftRefused();
            }
          }

          // Validate the transaction data
          const validatedData = ValidationService.validateTransaction({
            description: data.description,
            amount: data.amount,
            type: isTransfer ? 'expense' : data.type,
            // A transfer's real category is written by createTransferCounterpart
            // (the target account's own To/From), so nothing category-shaped is
            // validated here — this field is holding an account id.
            category: isTransfer ? '' : data.category,
            accountId: data.accountId,
            date: data.date,
            notes: data.notes || undefined,
          });

          // If validation passes, add the transaction
          // CRITICAL FIX: Ensure amount is negative for expenses
          const amount = parseMoneyInput(validatedData.amount) ?? 0;
          // A transfer LEAVES the account it is entered on, so it is signed like
          // an expense. It used to be signed like income.
          const finalAmount = data.type === 'income' ? Math.abs(amount) : -Math.abs(amount);

          /**
           * THE CURRENCY BOUNDARY, ASKED ABOUT BEFORE ANYTHING IS WRITTEN.
           *
           * This used to be a flat refusal, because `createTransferCounterpart`
           * copies −amount into the other ledger with no conversion and a
           * USD source would have moved a GBP account by the same digits. That
           * guard is right and is untouched; what was wrong was having no other
           * route. Now the person is asked what arrived, and the flow writes
           * BOTH legs explicitly and links them — which needs no mint and so
           * needs no guess.
           *
           * Nothing is in the ledger yet at this point, and that is deliberate:
           * a cancelled dialog leaves no orphan row to clean up.
           */
          const crossed = isTransfer
            ? crossedCurrencies(accounts, validatedData.accountId, targetAccountId)
            : null;
          if (crossed) {
            setPendingConversion({
              description: validatedData.description,
              amount: finalAmount,
              accountId: validatedData.accountId,
              targetAccountId,
              date: validatedData.date,
              notes: validatedData.notes,
              from: crossed.from,
              to: crossed.to,
            });
            throw new ConversionPending();
          }

          // Awaited so a failed write lands in the catch below rather than
          // announcing success for a transaction that was never saved.
          const created = await addTransaction({
            description: validatedData.description,
            amount: finalAmount,
            type: data.type,
            // The target's own To/From category, from the one place the
            // crossover rule is written down. createTransferCounterpart re-files
            // both sides anyway; this matters only if it cannot run and the
            // rollback cannot either — the row left behind then at least names
            // the account it was meant to face.
            category: isTransfer
              ? transferCategoryIdFor(categories, targetAccountId, finalAmount)
              : validatedData.category,
            accountId: validatedData.accountId,
            transferAccountId: isTransfer ? targetAccountId : undefined,
            date: ledgerDate(validatedData.date),
            notes: validatedData.notes,
          });

          // BOTH LEGS, LINKED — or neither. See the same passage in the
          // register's dock: two independent inserts are not a transfer, because
          // neither row carries linkedTransferId and nothing ties them together.
          if (isTransfer) {
            try {
              await createTransferCounterpart(created.id, targetAccountId);
            } catch (counterpartError) {
              await deleteTransaction(created.id, { forGood: true });
              throw counterpartError;
            }
          }

          await chosen.attachTo(created.id);

          // Show success message
          showSuccess(isTransfer ? 'Transfer added — both sides recorded' : 'Transaction added successfully');
          onClose();
        } catch (error) {
          if (error instanceof DraftRefused) {
            // The reason is already printed at the field that caused it. Adding
            // a general message would say the same thing twice, in the wrong
            // place.
          } else if (error instanceof ConversionPending) {
            // Not an error at all — the dialog is now asking. Saying anything
            // here would put a message under a form the user is not looking at.
          } else if (error instanceof z.ZodError) {
            // Show validation errors in the form
            setValidationErrors(ValidationService.formatErrors(error));
            // Also show a toast for the first error
            const firstError = error.issues[0];
            showError(firstError.message);
          } else if (error instanceof Error && error.message === FUTURE_DATE_MESSAGE) {
            // The database's own refusal of the date (date_after_today, mapped
            // to this sentence in handleSupabaseError). Said at the date field
            // and in full on the toast, not as "try again": trying again is
            // the one thing that cannot help.
            showError(error);
            setValidationErrors({ date: error.message });
          } else {
            // Show user-friendly error toast
            showError(error);
            logger.error('Failed to add transaction', error as Error);
            setValidationErrors({ general: 'Unable to save transaction. Please try again.' });
          }
          /**
           * RETHROWN, so the form STAYS OPEN with the draft still in it.
           *
           * useModalForm treats a clean return from onSubmit as success: it
           * resets the fields and closes the modal. Swallowing the error here
           * therefore did the opposite of what the message it had just printed
           * implied — the modal shut, the typing went with it, and the message
           * was set on a component that was already unmounting. A refusal has to
           * leave the user where they can act on it.
           */
          throw error;
        }
      },
      onClose: () => {
        setValidationErrors({});
        onClose();
      }
    }
  );

  /** The field holds a category or, on a transfer, an account: never carried across. */
  const chooseType = (type: FormData['type']): void => {
    if (type === formData.type) return;
    updateField('type', type);
    updateField('category', '');
  };

  // The new category arrives in the list after the box that made it has closed.
  useEffect(() => {
    if (createdCategoryId === null) return;
    const created = categories.find(category => category.id === createdCategoryId);
    if (!created) return;
    // A new group holds categories and is not itself one to file under.
    if (created.level === 'detail') updateField('category', created.id);
    setCreatedCategoryId(null);
  }, [createdCategoryId, categories, updateField]);

  /** The same question answered for a transfer that has not happened: one expected item, no row. */
  const saveExpectedConversion = async (draft: ExpectedPlanItemDraft, conversion: ConfirmedConversion): Promise<void> => {
    setConversionBusy(true);
    try {
      await createExpectedItem({ ...draft, counterpartAmountMinor: conversion.destinationAmount.times(100).toNumber() });
      setPendingConversion(null);
      showSuccess('Saved as expected');
      onClose();
    } catch (error) {
      showError(error);
      logger.error('Failed to save an expected transfer between currencies', error as Error);
    } finally {
      setConversionBusy(false);
    }
  };

  /**
   * Both legs, at the figures the person just confirmed, then the link.
   *
   * ── WHY THREE WRITES AND NOT ONE RPC ────────────────────────────────────
   *
   * `createTransferCounterpart` — the one-call route every same-currency
   * transfer takes — mints the far side by copying −amount, and refuses across
   * a currency boundary for exactly the right reason. So this composes the two
   * verbs that ARE legal here: two ordinary inserts, each into its own account
   * in its own currency, and then `link_transfer_pair`, which is balance-
   * neutral and converts nothing. Nothing in this sequence invents a figure —
   * both came off the dialog.
   *
   * ── ALL THREE, OR NONE ───────────────────────────────────────────────────
   *
   * Two unlinked rows are not a transfer: neither carries `linkedTransferId`
   * and nothing ties them together, so the register would show two mystery
   * entries and the reports would double-count the movement. Each failure
   * therefore unwinds what came before it, in reverse.
   */
  const confirmConversion = async (conversion: ConfirmedConversion): Promise<void> => {
    if (!pendingConversion) return;
    const pending = pendingConversion;
    if (pending.expected) {
      await saveExpectedConversion(pending.expected, conversion);
      return;
    }
    const fx = buildFxRecord(conversion.rate, conversion.source, conversion.asOf);
    const destinationAmount = destinationLegAmount(pending.amount, conversion.destinationAmount);

    setConversionBusy(true);
    let sourceId: string | null = null;
    try {
      // The source leg. `metadata.fx` is written at INSERT rather than patched
      // on afterwards, so no window exists in which a converted row is in the
      // ledger with no record of the rate that made it.
      const source = await addTransaction({
        description: pending.description,
        amount: pending.amount,
        type: 'transfer',
        category: transferCategoryIdFor(categories, pending.targetAccountId, pending.amount),
        accountId: pending.accountId,
        transferAccountId: pending.targetAccountId,
        date: ledgerDate(pending.date),
        notes: pending.notes,
        metadata: { fx },
      });
      sourceId = source.id;

      const destination = await addTransaction({
        description: pending.description,
        // Decimal all the way to the boundary: `toNumber` happens once, here,
        // against a value already rounded to the penny.
        amount: destinationAmount.toNumber(),
        type: 'transfer',
        category: transferCategoryIdFor(categories, pending.accountId, destinationAmount.toNumber()),
        accountId: pending.targetAccountId,
        transferAccountId: pending.accountId,
        date: ledgerDate(pending.date),
        notes: pending.notes,
        metadata: { fx },
      });

      try {
        await linkTransferPair(source.id, destination.id);
      } catch (linkError) {
        await deleteTransaction(destination.id, { forGood: true });
        await deleteTransaction(source.id, { forGood: true });
        throw linkError;
      }

      await chosen.attachTo(source.id);
      setPendingConversion(null);
      showSuccess('Transfer added — both sides recorded at the rate you confirmed');
      onClose();
    } catch (error) {
      if (sourceId) {
        // The destination insert failed; the source is a lone row for a
        // movement that never happened.
        try {
          await deleteTransaction(sourceId, { forGood: true });
        } catch (rollbackError) {
          logger.error('Could not remove the half-written transfer', rollbackError as Error);
        }
      }
      showError(error);
      logger.error('Failed to record a cross-currency transfer', error as Error);
    } finally {
      setConversionBusy(false);
    }
  };

  /**
   * A date after today makes this an expected item's form (owner, 2 Dec 2026),
   * so it is not an error: the note under the date says what will happen.
   * What is left to say about the date is whatever Add reported.
   */
  const asExpected = dateMakesExpected(formData.date);
  const dateError = validationErrors.date || null;

  return (
    <>
      {pendingConversion && (
        <CrossCurrencyTransferDialog
          isOpen
          sourceAmount={pendingConversion.amount}
          sourceCurrency={pendingConversion.from}
          sourceAccountName={accounts.find(a => a.id === pendingConversion.accountId)?.name ?? 'this account'}
          destinationCurrency={pendingConversion.to}
          destinationAccountName={accounts.find(a => a.id === pendingConversion.targetAccountId)?.name ?? 'the other account'}
          busy={conversionBusy}
          expected={pendingConversion.expected !== undefined}
          onConfirm={(conversion) => { void confirmConversion(conversion); }}
          onCancel={() => setPendingConversion(null)}
        />
      )}
      <ResponsiveModal
        isOpen={isOpen}
        onClose={onClose}
        title="Add Transaction"
        size="md"
        mobileSnapPoints={[0.5, 0.9]}
        mobileInitialSnapPoint={1}
      >
        <form onSubmit={handleSubmit}>
          <div className="p-4 md:p-6">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Type
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => chooseType('income')}
                  className={`px-4 py-2 min-h-[44px] rounded-lg font-medium transition-colors ${
                    formData.type === 'income'
                      ? 'bg-green-500 text-white'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                  }`}
                  aria-label="Select income transaction type"
                  aria-pressed={formData.type === 'income'}
                >
                  Income
                </button>
                <button
                  type="button"
                  onClick={() => chooseType('expense')}
                  className={`px-4 py-2 min-h-[44px] rounded-lg font-medium transition-colors ${
                    formData.type === 'expense'
                      ? 'bg-red-500 text-white'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                  }`}
                  aria-label="Select expense transaction type"
                  aria-pressed={formData.type === 'expense'}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => chooseType('transfer')}
                  className={`px-4 py-2 min-h-[44px] rounded-lg font-medium transition-colors ${
                    /* Green and red beside this one are SEMANTIC — the app's own
                       income and expense. Blue was not: a transfer is neither
                       kind and this product has no transfer hue, so the third
                       fill was the stock blue standing in for a decision
                       (stock-blue ruling, 28 Aug 2026). The chosen segment takes
                       the ruled filled-control pair instead, which inverts on
                       dark from one class. */
                    formData.type === 'transfer'
                      ? 'bg-primary-action text-on-primary-action'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                  }`}
                  aria-label="Select transfer transaction type"
                  aria-pressed={formData.type === 'transfer'}
                >
                  Transfer
                </button>
              </div>
            </div>

            <div>
              {/* A combobox is not a labelable element, so the accessible
                  name rides on the control itself — the same pattern every
                  category picker in the app already uses. */}
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Account
              </label>
              <AccountSelector
                accounts={accounts}
                selectedAccountId={formData.accountId}
                onAccountChange={(accountId) => updateField('accountId', accountId)}
                placeholder="Search or select account…"
                formatLabel={(account) => `${account.name} (${account.type})`}
                className="w-full px-3 py-3 sm:py-2 text-base sm:text-sm bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-500 rounded-lg focus:border-transparent dark:text-white min-h-[48px] sm:min-h-[auto]"
                usePortal
                required
                ariaLabel="Select account for transaction"
              />
            </div>

            <div>
              <label htmlFor="description-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Description
              </label>
              <input
                id="description-input"
                type="text"
                value={formData.description}
                onChange={(e) => {
                  updateField('description', e.target.value);
                  if (validationErrors.description) {
                    setValidationErrors(prev => ({ ...prev, description: '' }));
                  }
                }}
                className={`w-full px-3 py-3 sm:py-2 text-base sm:text-sm bg-white dark:bg-gray-700 border-2 ${validationErrors.description ?'border-red-500':'border-gray-300 dark:border-gray-500'} rounded-lg focus:border-transparent dark:text-white min-h-[48px] sm:min-h-[auto]`}
                placeholder="e.g., Grocery shopping"
                maxLength={500}
                required
                aria-label="Transaction description"
                aria-describedby={validationErrors.description ? "description-error" : undefined}
              />
              {validationErrors.description && (
                <p id="description-error" className="mt-1 text-sm text-red-500" role="alert">{validationErrors.description}</p>
              )}
            </div>

            <div>
              <label htmlFor="amount-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Amount {formData.accountId && (() => {
                  const selectedAccount = accounts.find(a => a.id === formData.accountId);
                  return selectedAccount ? `(${getCurrencySymbol(selectedAccount.currency)})` : '(£)';
                })()}
              </label>
              <MoneyInput
                id="amount-input"
                value={formData.amount}
                // The sign comes from the income/expense toggle, so the field
                // itself only ever holds a positive amount.
                onChange={(value) => {
                  updateField('amount', value);
                  if (validationErrors.amount) {
                    setValidationErrors(prev => ({ ...prev, amount: '' }));
                  }
                }}
                className={`w-full px-3 py-3 sm:py-2 text-base sm:text-sm bg-white dark:bg-gray-700 border-2 ${validationErrors.amount ?'border-red-500':'border-gray-300 dark:border-gray-500'} rounded-lg focus:border-transparent dark:text-white min-h-[48px] sm:min-h-[auto]`}
                required
                aria-label="Transaction amount"
                aria-describedby={validationErrors.amount ? "amount-error" : undefined}
              />
              {validationErrors.amount && (
                <p id="amount-error" className="mt-1 text-sm text-red-500" role="alert">{validationErrors.amount}</p>
              )}
            </div>

            {/* Category Selection — or, on a transfer, the OTHER ACCOUNT.
                A transfer is not filed under a category: it is a movement
                between two accounts, and naming the second one is the whole of
                what the form needs to write both sides. The picker takes the
                category selects' place in the same slot, so choosing where the
                money went feels like choosing a category rather than like a
                different form. */}
            {formData.type === 'transfer' ? (
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  To Account
                </label>
                <AccountSelector
                  accounts={accounts}
                  // A transfer from an account to itself moves nothing and has
                  // no other side to create, so it is left out rather than
                  // offered and then refused.
                  excludeIds={formData.accountId ? [formData.accountId] : []}
                  selectedAccountId={formData.category}
                  onAccountChange={(accountId) => {
                    updateField('category', accountId);
                    if (validationErrors.category) {
                      setValidationErrors(prev => ({ ...prev, category: '' }));
                    }
                  }}
                  placeholder="Search or select the account the money moved to…"
                  formatLabel={(account) => `${account.name} (${account.type})`}
                  className="w-full px-3 py-3 sm:py-2 text-base sm:text-sm bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-500 rounded-lg focus:border-transparent dark:text-white min-h-[48px] sm:min-h-[auto]"
                  usePortal
                  required
                  ariaLabel="Select the account to transfer to"
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Both sides are recorded: the money leaves this account and arrives in that one.
                </p>
                {validationErrors.category && (
                  <p className="mt-1 text-sm text-red-500" role="alert">{validationErrors.category}</p>
                )}
              </div>
            ) : (
            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Category
                </span>
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(true)}
                  className="text-sm text-primary hover:text-secondary flex items-center gap-1 p-2 min-h-[44px]"
                >
                  <PlusIcon size={14} />
                  Create new category
                </button>
              </div>
              {/* The picker the edit form uses, which finds the tree by what it
                  is. Two selects here looked for it under the id only the
                  signed-out app's categories carry, so on a real account they
                  offered nothing at all. */}
              <CategorySelector
                selectedCategory={formData.category}
                onCategoryChange={(categoryId) => {
                  updateField('category', categoryId);
                  setValidationErrors(prev => ({ ...prev, category: '' }));
                }}
                transactionType={formData.type}
                placeholder="Search or select category…"
                allowCreate={false}
                showHelperText={false}
                usePortal
                ariaLabel="Select transaction category"
              />
              {validationErrors.category && (
                <p className="mt-1 text-sm text-red-500" role="alert">{validationErrors.category}</p>
              )}
            </div>
            )}

            <div>
              <label htmlFor="date-input" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Date
              </label>
              {/* dd/mm/yyyy everywhere — a native date input renders in the
                  browser's locale, not the app's. */}
              <DatePicker
                id="date-input"
                value={formData.date}
                onChange={(val) => {
                  updateField('date', val);
                  if (validationErrors.date) {
                    setValidationErrors(prev => ({ ...prev, date: '' }));
                  }
                }}
                className="text-base sm:text-sm bg-white dark:bg-gray-700 border-2 border-gray-300 dark:border-gray-500 rounded-lg focus:border-transparent dark:text-white min-h-[48px] sm:min-h-[auto]"
                required
                aria-label="Transaction date"
                aria-invalid={dateError ? true : undefined}
                aria-describedby={dateError ? 'date-error' : undefined}
              />
              {/* Said as soon as the date is chosen, not only on Add: the
                  calendar offers no day after today, but a typed one still
                  arrives here and has to be told why it cannot stand. */}
              {dateError && (
                <p id="date-error" className="mt-1 text-sm text-red-500" role="alert">{dateError}</p>
              )}
              {/* Said before anything is saved, the moment the date is after
                  today: the form now saves an expected item. */}
              {asExpected && (
                <p role="status" data-testid="expected-date-note" className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                  {EXPECTED_DATE_NOTE}
                </p>
              )}
            </div>

            {asExpected && (
              <ExpectedRepeatFields
                idPrefix="add-expected"
                repeats={formData.repeats}
                endsOn={formData.endsOn}
                onRepeatsChange={(repeats) => updateField('repeats', repeats)}
                onEndsOnChange={(endsOn) => {
                  updateField('endsOn', endsOn);
                  if (validationErrors.endsOn) setValidationErrors(prev => ({ ...prev, endsOn: '' }));
                }}
                endsError={validationErrors.endsOn || null}
              />
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Notes (Optional)
              </label>
              <MarkdownEditor
                value={formData.notes}
                onChange={(value) => {
                  // Limit notes length
                  if (value.length <= 1000) {
                    updateField('notes', value);
                  }
                }}
                placeholder="Add any additional notes or details..."
                maxHeight="150px"
                className="w-full"
              />
              {formData.notes.length > 900 && (
                <p className="mt-1 text-sm text-gray-500">
                  {1000 - formData.notes.length} characters remaining
                </p>
              )}
            </div>
            <NewTransactionAttachments files={chosen.files} onChange={chosen.setFiles} />
            {asExpected && chosen.files.length > 0 && (
              <p role="status" className="text-sm text-gray-700 dark:text-gray-300">
                An expected item cannot hold a file, so nothing will be attached. Attach it once the payment has happened.
              </p>
            )}
            {validationErrors.general && (
              <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg">
                {validationErrors.general}
              </div>
            )}
          </div>
          </div>
          <div className="border-t border-gray-200 dark:border-gray-700 p-4 md:p-6">
            <div className="flex gap-3 w-full">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="flex-1 justify-center px-4 py-2 min-h-[44px] text-sm sm:text-base border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </button>
              <LoadingButton
                isLoading={isSubmitting}
                loadingText={asExpected ? 'Saving...' : 'Adding...'}
                className="flex-1 px-4 py-2 min-h-[44px] text-sm sm:text-base bg-[#1a2332] text-white rounded-lg hover:bg-secondary disabled:opacity-50"
              >
                {asExpected ? 'Save as expected' : 'Add Transaction'}
              </LoadingButton>
            </div>
          </div>
        </form>
      </ResponsiveModal>

        {/* Category Creation Modal */}
        <CategoryCreationModal
          isOpen={showCategoryModal}
          onClose={() => setShowCategoryModal(false)}
          initialType={formData.type === 'transfer' ? 'expense' : formData.type}
          onCategoryCreated={(categoryId) => {
            setCreatedCategoryId(categoryId);
            setShowCategoryModal(false);
          }}
        />
    </>
  );
}
