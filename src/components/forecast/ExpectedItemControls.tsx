import React, { useId, useState } from 'react';
import { useApp } from '../../contexts/AppContextSupabase';
import { useToast } from '../../contexts/ToastContext';
import MoneyInput from '../common/MoneyInput';
import ExpectedItemModal from './ExpectedItemModal';
import type { ExpectedItem } from '../../utils/expectedItems';
import { sayTargetOf } from '../../utils/expectedSay';
import { penniesFromInput } from '../../utils/expectedDraft';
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
 * a transaction and nothing here touches one.
 */
export interface ExpectedItemControlsProps {
  item: ExpectedItem;
}

const buttonClass =
  'px-2 py-1 min-h-[32px] text-xs rounded-md text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50';

export default function ExpectedItemControls({ item }: ExpectedItemControlsProps): React.JSX.Element | null {
  const { expectedPlans, setExpectedSay, clearExpectedSay, deleteExpectedItem } = useApp();
  const { showError } = useToast();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const target = sayTargetOf(item);
  if (!target) return null;
  const plan = item.itemId === null ? undefined : expectedPlans.items.find(candidate => candidate.id === item.itemId);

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
  const say = async (kind: ExpectedSayKind, amountMinor: number | null): Promise<void> => {
    const done = await run(async () => {
      if (item.say) await clearExpectedSay(item.say.id);
      await setExpectedSay(target, kind, amountMinor);
    });
    if (done) {
      setOpen(false);
      setAmountDraft(null);
    }
  };

  const saveAmount = async (): Promise<void> => {
    const pennies = penniesFromInput(amountDraft ?? '');
    if (pennies === null) {
      setAmountError('Enter an amount above zero.');
      return;
    }
    setAmountError(null);
    await say('amount', pennies);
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

  const dropped = item.state === 'dropped';
  const amountId = `${panelId}-amount`;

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
              onClick={() => setAmountDraft(toDecimal(item.amount).abs().toFixed(2))}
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
                This one&apos;s amount
              </label>
              <MoneyInput
                id={amountId}
                value={amountDraft}
                onChange={value => { setAmountDraft(value); setAmountError(null); }}
                aria-invalid={amountError ? true : undefined}
                aria-describedby={amountError ? `${amountId}-error` : undefined}
                className="w-28 px-2 py-1 text-xs text-right bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md dark:text-white"
              />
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
