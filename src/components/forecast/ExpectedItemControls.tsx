import React, { useId, useState } from 'react';
import { useApp } from '../../contexts/AppContextSupabase';
import { useToast } from '../../contexts/ToastContext';
import { useHistoricalAccounts } from '../../hooks/useHistoricalAccounts';
import MoneyInput from '../common/MoneyInput';
import DatePicker from '../common/DatePicker';
import ExpectedItemModal from './ExpectedItemModal';
import { canEnterNow, entryDefaults, planEntry, writeEntry } from '../../utils/expectedEntry';
import { todayIsoDay } from '../../utils/futureDate';
import { formatDate } from '../../utils/dateFormatter';
import type { ExpectedItem } from '../../utils/expectedItems';
import { sayTargetOf } from '../../utils/expectedSay';
import { penniesFromInput } from '../../utils/expectedDraft';
import { crossedCurrencies } from '../../utils/crossCurrencyTransfer';
import { toDecimal } from '../../utils/decimal';
import type { ExpectedSayKind } from '../../types';

/**
 * THE OWNER'S SAY ABOUT ONE OCCURRENCE (owner, 2 Dec 2026), and the item made
 * by hand behind it.
 *
 * Skip this one, change this one's amount, or (for one dropped after a week
 * unseen) put it back; undo any of those. Each is stored per occurrence and
 * obeyed by every surface through utils/expectedItems, never by this
 * component. An item made by hand can also be edited or deleted, whole.
 *
 * Folded behind one quiet button per row, because the list it sits in is a
 * faded forecast and must not read as a list of things to do. Nothing here is
 * a transaction and nothing here touches one, with one exception that says
 * what it does: "Enter it now", on an occurrence due today or earlier, writes
 * a NEW real transaction through the ordinary writer, and that row remembers
 * the occurrence it came from (utils/expectedEntry).
 */
export interface ExpectedItemControlsProps {
  item: ExpectedItem;
}

const buttonClass =
  'px-2 py-1 min-h-[32px] text-xs rounded-md text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50';

const amountBoxClass =
  'w-28 px-2 py-1 text-xs text-right bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md dark:text-white';

export default function ExpectedItemControls({ item }: ExpectedItemControlsProps): React.JSX.Element | null {
  const {
    expectedPlans, setExpectedSay, clearExpectedSay, deleteExpectedItem,
    // The ordinary transaction writer and the two-sided transfer route
    // (utils/expectedEntry).
    accounts, categories, addTransaction, linkTransferPair, deleteTransaction,
  } = useApp();
  // An expected transfer may be with an account closed since.
  const everyAccount = useHistoricalAccounts(accounts);
  const { showError, showSuccess } = useToast();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  /** The other account's side of a change, for a transfer between currencies made by hand. */
  const [otherDraft, setOtherDraft] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [entry, setEntry] = useState<{ date: string; amount: string; otherAmount: string } | null>(null);
  const [entryError, setEntryError] = useState<{ field: string; message: string } | null>(null);

  const target = sayTargetOf(item);
  if (!target) return null;
  const plan = item.itemId === null ? undefined : expectedPlans.items.find(candidate => candidate.id === item.itemId);

  // The two currencies, when this is a transfer between them: each side then
  // has a figure of its own, and both are asked for wherever one is written.
  const crossed = item.counterpartAccountId === null
    ? null
    : crossedCurrencies(everyAccount, item.accountId, item.counterpartAccountId);
  const nameOf = (id: string | null): string => everyAccount.find(account => account.id === id)?.name ?? 'the other account';
  const amountLabel = crossed ? `${nameOf(item.accountId)} (${crossed.from})` : null;
  const otherLabel = crossed ? `${nameOf(item.counterpartAccountId)} (${crossed.to})` : null;
  // A pattern's two sides are spoken about one at a time, each in its account.
  const changesBoth = crossed !== null && item.source === 'hand';

  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      await work();
      return true;
    } catch (error) {
      showError(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** A new say replaces whatever was said before about this occurrence. */
  const say = async (kind: ExpectedSayKind, amountMinor: number | null, otherMinor?: number): Promise<void> => {
    const done = await run(async () => {
      if (item.say) await clearExpectedSay(item.say.id);
      await (otherMinor === undefined
        ? setExpectedSay(target, kind, amountMinor)
        : setExpectedSay(target, kind, amountMinor, otherMinor));
    });
    if (done) {
      setOpen(false);
      setAmountDraft(null);
    }
  };

  const saveAmount = async (): Promise<void> => {
    const pennies = penniesFromInput(amountDraft ?? '');
    const otherPennies = changesBoth ? penniesFromInput(otherDraft) : undefined;
    if (pennies === null || otherPennies === null) {
      setAmountError('Enter an amount above zero.');
      return;
    }
    setAmountError(null);
    await say('amount', pennies, otherPennies);
  };

  const undo = async (): Promise<void> => {
    if (!item.say) return;
    const sayId = item.say.id;
    if (await run(() => clearExpectedSay(sayId))) setOpen(false);
  };

  const removeItem = async (): Promise<void> => {
    if (!plan) return;
    const planId = plan.id;
    if (await run(() => deleteExpectedItem(planId))) {
      setConfirmingDelete(false);
      setOpen(false);
    }
  };

  const today = todayIsoDay();
  const enterable = canEnterNow(item, today);

  const saveEntry = async (): Promise<void> => {
    if (!entry) return;
    const plan = planEntry({
      item, date: entry.date, amount: entry.amount, today: todayIsoDay(), categories,
      ...(crossed ? { otherAmount: entry.otherAmount } : {}),
    });
    if (!plan.ok) {
      setEntryError({ field: plan.field, message: plan.message });
      return;
    }
    setEntryError(null);
    const enteredOn = entry.date;
    const done = await run(() => writeEntry(plan.rows, { addTransaction, linkTransferPair, deleteTransaction }));
    if (done) {
      showSuccess(`${item.label} entered, dated ${formatDate(enteredOn)}. It is no longer expected.`);
      setEntry(null);
      setOpen(false);
    }
  };

  const dropped = item.state === 'dropped';
  const amountId = `${panelId}-amount`;
  const entryDateId = `${panelId}-entry-date`;
  const entryAmountId = `${panelId}-entry-amount`;
  const otherAmountId = `${panelId}-other-amount`;
  const entryOtherId = `${panelId}-entry-other`;
  const entryErrorId = entryError?.field === 'amount' ? `${entryAmountId}-error`
    : entryError?.field === 'otherAmount' ? `${entryOtherId}-error` : `${entryDateId}-error`;

  return (
    <div className="mt-0.5 pl-[6.75rem]">
      <button
        type="button"
        className="text-xs text-gray-500 dark:text-gray-400 underline-offset-2 hover:underline"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(value => !value)}
      >
        {open ? 'Close' : 'Options'}
        <span className="sr-only"> for {item.label}</span>
      </button>

      {open && (
        <div id={panelId} className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label={`What to do about ${item.label}`}>
          {enterable && entry === null && (
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => { setEntry(entryDefaults(item)); setEntryError(null); }}
            >
              Enter it now
            </button>
          )}
          {item.say ? (
            <button type="button" className={buttonClass} disabled={busy} onClick={() => { void undo(); }}>
              Undo
            </button>
          ) : dropped ? (
            <>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => { void say('keep', null); }}>
                Put back
              </button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => { void say('skip', null); }}>
                Skip this one
              </button>
            </>
          ) : (
            <button type="button" className={buttonClass} disabled={busy} onClick={() => { void say('skip', null); }}>
              Skip this one
            </button>
          )}
          {item.say?.say !== 'skip' && amountDraft === null && (
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => {
                setAmountDraft(toDecimal(item.amount).abs().toFixed(2));
                setOtherDraft(entryDefaults(item).otherAmount);
              }}
            >
              Change this one&apos;s amount
            </button>
          )}
          {plan && (
            <>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setEditing(true)}>
                Edit item
              </button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setConfirmingDelete(true)}>
                Delete item
              </button>
            </>
          )}

          {amountDraft !== null && (
            <form
              className="w-full flex flex-wrap items-center gap-2 mt-1"
              onSubmit={event => { event.preventDefault(); void saveAmount(); }}
            >
              <label htmlFor={amountId} className="text-xs text-gray-600 dark:text-gray-300">
                {changesBoth ? amountLabel : <>This one&apos;s amount</>}
              </label>
              <MoneyInput
                id={amountId}
                value={amountDraft}
                onChange={value => { setAmountDraft(value); setAmountError(null); }}
                aria-invalid={amountError ? true : undefined}
                aria-describedby={amountError ? `${amountId}-error` : undefined}
                className={amountBoxClass}
              />
              {changesBoth && (
                <>
                  <label htmlFor={otherAmountId} className="text-xs text-gray-600 dark:text-gray-300">{otherLabel}</label>
                  <MoneyInput
                    id={otherAmountId}
                    value={otherDraft}
                    onChange={value => { setOtherDraft(value); setAmountError(null); }}
                    aria-invalid={amountError ? true : undefined}
                    aria-describedby={amountError ? `${amountId}-error` : undefined}
                    className={amountBoxClass}
                  />
                </>
              )}
              <button type="submit" className={buttonClass} disabled={busy}>Save</button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => { setAmountDraft(null); setAmountError(null); }}>
                Cancel
              </button>
              <span className="w-full text-xs text-gray-500 dark:text-gray-400">
                Only this date changes. The others keep the amount they are expected at.
              </span>
              {amountError && (
                <span id={`${amountId}-error`} role="alert" className="w-full text-xs text-red-600 dark:text-red-400">{amountError}</span>
              )}
            </form>
          )}

          {entry !== null && enterable && (
            <form
              className="w-full flex flex-wrap items-center gap-2 mt-1"
              aria-label={`Enter ${item.label} now`}
              onSubmit={event => { event.preventDefault(); void saveEntry(); }}
            >
              <label htmlFor={entryDateId} className="text-xs text-gray-600 dark:text-gray-300">Date</label>
              <DatePicker
                id={entryDateId}
                value={entry.date}
                onChange={value => { setEntry({ ...entry, date: value }); setEntryError(null); }}
                size="sm"
                aria-invalid={entryError?.field === 'date' ? true : undefined}
                aria-describedby={entryError?.field === 'date' ? `${entryDateId}-error` : undefined}
                className="w-36 text-xs bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md dark:text-white"
              />
              <label htmlFor={entryAmountId} className="text-xs text-gray-600 dark:text-gray-300">{amountLabel ?? 'Amount'}</label>
              <MoneyInput
                id={entryAmountId}
                value={entry.amount}
                onChange={value => { setEntry({ ...entry, amount: value }); setEntryError(null); }}
                aria-invalid={entryError?.field === 'amount' ? true : undefined}
                aria-describedby={entryError?.field === 'amount' ? `${entryAmountId}-error` : undefined}
                className={amountBoxClass}
              />
              {crossed && (
                <>
                  <label htmlFor={entryOtherId} className="text-xs text-gray-600 dark:text-gray-300">{otherLabel}</label>
                  <MoneyInput
                    id={entryOtherId}
                    value={entry.otherAmount}
                    onChange={value => { setEntry({ ...entry, otherAmount: value }); setEntryError(null); }}
                    aria-invalid={entryError?.field === 'otherAmount' ? true : undefined}
                    aria-describedby={entryError?.field === 'otherAmount' ? `${entryOtherId}-error` : undefined}
                    className={amountBoxClass}
                  />
                </>
              )}
              <button type="submit" className={buttonClass} disabled={busy}>Enter</button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => { setEntry(null); setEntryError(null); }}>
                Cancel
              </button>
              <span className="w-full text-xs text-gray-500 dark:text-gray-400">
                {item.kind === 'transfer'
                  ? 'Records the transfer in both accounts, unticked. '
                  : 'Records it as a transaction, unticked. '}
                {crossed
                  ? 'The accounts hold different currencies, so check both amounts against what moved. '
                  : item.about ? 'The amount varies, so this is about what it usually is: change it to what was paid. ' : ''}
                The date can be today or earlier.
              </span>
              {entryError && (
                <span
                  id={entryErrorId}
                  role="alert"
                  className="w-full text-xs text-red-600 dark:text-red-400"
                >
                  {entryError.message}
                </span>
              )}
            </form>
          )}

          {confirmingDelete && plan && (
            <div className="w-full mt-1 text-xs text-gray-700 dark:text-gray-200" role="alertdialog" aria-label="Delete this expected item">
              <p>
                Delete {plan.description}
                {plan.repeats === 'none' ? '' : ' and every date it repeats on'}? It is not a transaction, so no
                balance changes.
              </p>
              <div className="mt-1 flex gap-1">
                <button type="button" className={buttonClass} disabled={busy} onClick={() => { void removeItem(); }}>
                  Delete
                </button>
                <button type="button" className={buttonClass} disabled={busy} onClick={() => setConfirmingDelete(false)}>
                  Keep it
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {editing && plan && (
        <ExpectedItemModal plan={plan} onClose={() => { setEditing(false); setOpen(false); }} />
      )}
    </div>
  );
}
