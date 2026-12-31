import React, { useMemo, useState } from 'react';
import { tellLeftBehind } from '../../utils/leftBehindByMerge';
import { Modal } from '../common/Modal';
import { useApp } from '../../contexts/AppContextSupabase';
import { useToast } from '../../contexts/ToastContext';
import { useCurrencyDecimal } from '../../hooks/useCurrencyDecimal';
import { formatCount } from '../../utils/localeFormat';
import { getBudgetPeriodLabel } from '../../utils/budgetPeriods';
import {
  KEEP_EVERY_BUDGET,
  budgetClashes,
  childRows,
  groupTargets,
  isAnswered,
  planFrom,
  suggestedChoices,
  unsettledRows,
  type BudgetChoices,
  type ChildChoices
} from '../../utils/categoryGroupMerge';
import type { Category } from '../../types';

interface MergeGroupModalProps {
  source: Category;
  /** Transactions and split lines filed on one category, not on what is inside it. */
  filedCounts: ReadonlyMap<string, number>;
  onClose: () => void;
}

const MOVE_ACROSS = 'move';

const selectClass =
  'w-full px-3 py-2 min-h-[44px] border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white disabled:opacity-50';

const plural = (n: number, one: string, many: string): string => `${formatCount(n)} ${n === 1 ? one : many}`;

/**
 * Merge one category group into another. Everything that will happen is laid
 * out first and can be changed; nothing is written until Merge is pressed, and
 * then all of it is or none of it.
 */
export default function MergeGroupModal({ source, filedCounts, onClose }: MergeGroupModalProps): React.JSX.Element {
  const { categories, budgets, mergeCategoryGroup } = useApp();
  const { showSuccess, showError } = useToast();
  const { formatCurrency } = useCurrencyDecimal();
  const [targetId, setTargetId] = useState('');
  const [choices, setChoices] = useState<ChildChoices>({});
  const [kept, setKept] = useState<BudgetChoices>({});
  const [isMerging, setIsMerging] = useState(false);

  const targets = useMemo(() => groupTargets(categories, source), [categories, source]);
  const target = targets.find(c => c.id === targetId);
  const rows = useMemo(() => (targetId ? childRows(categories, source.id, targetId) : []), [categories, source.id, targetId]);
  const clashes = useMemo(
    () => (targetId ? budgetClashes(categories, budgets, source.id, targetId, choices) : []),
    [categories, budgets, source.id, targetId, choices]
  );
  const unsettled = unsettledRows(rows, choices);
  const ready = target !== undefined && unsettled.length === 0 && clashes.every(clash => isAnswered(clash, kept));
  const onTheGroup = filedCounts.get(source.id) ?? 0;

  const chooseTarget = (id: string): void => {
    setTargetId(id);
    setChoices(id ? suggestedChoices(childRows(categories, source.id, id)) : {});
    setKept({});
  };

  const merge = async (): Promise<void> => {
    if (!target || !ready || isMerging) return;
    setIsMerging(true);
    try {
      const result = await mergeCategoryGroup(source.id, target.id, planFrom(rows, choices, clashes, kept));
      const parts = [
        result.categoriesJoined > 0 ? `${plural(result.categoriesJoined, 'category', 'categories')} joined` : '',
        result.categoriesMoved > 0 ? `${plural(result.categoriesMoved, 'category', 'categories')} moved across` : '',
        result.transactions > 0 ? `${plural(result.transactions, 'transaction', 'transactions')} re-filed` : '',
        result.splitLines > 0 ? `${plural(result.splitLines, 'split line', 'split lines')} re-filed` : '',
        result.budgetsDropped > 0 ? `${plural(result.budgetsDropped, 'budget', 'budgets')} removed` : ''
      ].filter(part => part !== '');
      showSuccess(
        `"${source.name}" is now part of "${target.name}"${parts.length > 0 ? `: ${parts.join(', ')}` : ''}.`,
        'Groups merged'
      );
      onClose();
      tellLeftBehind(result);
    } catch (error) {
      showError(error);
      setIsMerging(false);
    }
  };

  return (
    <Modal isOpen onClose={() => { if (!isMerging) onClose(); }} title={`Merge "${source.name}"`} size="lg" closeOnBackdrop={false}>
      <div className="p-6 space-y-6">
        <div>
          <label htmlFor="merge-group-target" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Merge this group into
          </label>
          <select
            id="merge-group-target"
            value={targetId}
            onChange={event => chooseTarget(event.target.value)}
            disabled={isMerging}
            className={selectClass}
          >
            <option value="">Choose a group…</option>
            {targets.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {targets.length === 0 && (
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              There is no other {source.type === 'income' ? 'income' : 'expense'} group to merge it into.
            </p>
          )}
        </div>

        {target && (
          <>
            {rows.length > 0 && (
              <div>
                <h3 className="text-sm font-medium text-gray-900 dark:text-white">What is inside it</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  Categories with the same name are joined. The others move across as they are. Change any of them here.
                </p>
                <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                  {rows.map(row => {
                    const joinId = choices[row.category.id] ?? null;
                    const filed = filedCounts.get(row.category.id) ?? 0;
                    const joinFiled = joinId === null ? 0 : filedCounts.get(joinId) ?? 0;
                    const stuck = unsettled.includes(row);
                    return (
                      <li key={row.category.id} className="py-3 grid gap-2 sm:grid-cols-2 sm:items-center">
                        <div className="min-w-0">
                          <span className="text-gray-900 dark:text-white break-words">{row.category.name}</span>
                          <span className="block text-sm text-gray-500 dark:text-gray-400">
                            {plural(filed, 'transaction', 'transactions')}
                          </span>
                        </div>
                        <div>
                          <select
                            aria-label={`What happens to ${row.category.name}`}
                            value={joinId ?? (stuck ? '' : MOVE_ACROSS)}
                            onChange={event => {
                              const value = event.target.value;
                              setChoices(prev => ({ ...prev, [row.category.id]: value === MOVE_ACROSS || value === '' ? null : value }));
                            }}
                            disabled={isMerging || (row.joinable.length === 0 && !stuck)}
                            className={selectClass}
                          >
                            {row.nameTaken
                              ? <option value="">Choose what it joins…</option>
                              : <option value={MOVE_ACROSS}>Move it across as it is</option>}
                            {row.joinable.map(c => <option key={c.id} value={c.id}>Join {c.name}</option>)}
                          </select>
                          {joinId !== null && (
                            <span className="block mt-1 text-sm text-gray-500 dark:text-gray-400">
                              which has {plural(joinFiled, 'transaction', 'transactions')}
                            </span>
                          )}
                          {stuck && (
                            <span className="block mt-1 text-sm text-gray-700 dark:text-gray-300">
                              {target.name} already has a category called {row.category.name}, so this one has to join something.
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {clashes.length > 0 && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-medium text-gray-900 dark:text-white">Which budget to keep</h3>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    These would each have more than one. A budget you do not keep is deleted.
                  </p>
                </div>
                {clashes.map(clash => (
                  <fieldset key={clash.categoryId} disabled={isMerging}>
                    <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">{clash.categoryName}</legend>
                    {clash.budgets.map(({ budget, from }) => (
                      <label key={budget.id} className="flex items-center gap-3 min-h-[44px] text-gray-900 dark:text-white">
                        <input
                          type="radio"
                          name={`keep-${clash.categoryId}`}
                          checked={kept[clash.categoryId] === budget.id}
                          onChange={() => setKept(prev => ({ ...prev, [clash.categoryId]: budget.id }))}
                        />
                        <span>{formatCurrency(budget.amount)} {getBudgetPeriodLabel(budget.period, budget).toLowerCase()}, from {from}</span>
                      </label>
                    ))}
                    <label className="flex items-center gap-3 min-h-[44px] text-gray-900 dark:text-white">
                      <input
                        type="radio"
                        name={`keep-${clash.categoryId}`}
                        checked={kept[clash.categoryId] === KEEP_EVERY_BUDGET}
                        onChange={() => setKept(prev => ({ ...prev, [clash.categoryId]: KEEP_EVERY_BUDGET }))}
                      />
                      <span>Keep them all</span>
                    </label>
                  </fieldset>
                ))}
              </div>
            )}

            <p className="text-sm text-gray-600 dark:text-gray-400">
              {onTheGroup > 0 && (
                <>{plural(onTheGroup, 'transaction', 'transactions')} filed on {source.name} itself {onTheGroup === 1 ? 'moves' : 'move'} to {target.name} itself. </>
              )}
              Budgets, import rules, saved reports and expected items follow. {source.name} is then removed.
              No amount or balance changes. This cannot be undone.
            </p>
          </>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isMerging}
            className="flex-1 justify-center px-4 py-2 min-h-[44px] border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => { void merge(); }}
            disabled={!ready || isMerging}
            className="flex-1 justify-center px-4 py-2 min-h-[44px] bg-[#1a2332] text-white rounded-lg hover:bg-secondary disabled:opacity-50"
          >
            {isMerging ? 'Merging…' : 'Merge groups'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
