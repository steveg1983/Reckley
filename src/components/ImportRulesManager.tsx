import React, { useCallback, useState, useEffect } from 'react';
import { useApp } from '../contexts/AppContextSupabase';
import { importRulesService } from '../services/importRulesService';
import MoneyInput from './common/MoneyInput';
import AccountSelector from './common/AccountSelector';
import { parseMoneyInput } from '../utils/decimal';
import { 
  PlusIcon, 
  EditIcon, 
  DeleteIcon, 
  CheckIcon, 
  XIcon, 
  PlayIcon,
  MagicWandIcon,
  ArrowUpIcon,
  ArrowDownIcon
} from './icons';
import type { ImportRule, ImportRuleCondition, ImportRuleAction } from '../types/importRules';
import { isFeedSafeAction, hasActionAFeedIgnores } from '../services/banking/feedRules';
import type { Category, Account } from '../types';
import { isTransferFiling } from '../utils/transferCoherence';
import { askToConfirm, tellUser } from '../utils/askUser';

const CONDITION_FIELDS: ReadonlyArray<ImportRuleCondition['field']> = ['description', 'amount', 'accountId', 'date'];
const AMOUNT_OPERATORS: ReadonlyArray<ImportRuleCondition['operator']> = ['equals', 'greaterThan', 'lessThan', 'between'];
const TEXT_OPERATORS: ReadonlyArray<ImportRuleCondition['operator']> = ['contains', 'equals', 'startsWith', 'endsWith', 'regex'];
const ACTION_TYPES: ReadonlyArray<ImportRuleAction['type']> = ['setCategory', 'addTag', 'modifyDescription', 'setAccount', 'skip'];
const MODIFICATION_TYPES: ReadonlyArray<NonNullable<ImportRuleAction['modification']>> = ['replace', 'prepend', 'append', 'regex'];

const isConditionField = (value: string): value is ImportRuleCondition['field'] => (
  (CONDITION_FIELDS as readonly string[]).includes(value)
);

const isConditionOperator = (value: string): value is ImportRuleCondition['operator'] => (
  ([...AMOUNT_OPERATORS, ...TEXT_OPERATORS] as readonly string[]).includes(value)
);

const isActionType = (value: string): value is ImportRuleAction['type'] => (
  (ACTION_TYPES as readonly string[]).includes(value)
);

const isModificationType = (value: string): value is NonNullable<ImportRuleAction['modification']> => (
  (MODIFICATION_TYPES as readonly string[]).includes(value)
);

export default function ImportRulesManager() {
  const { categories, accounts, transactions } = useApp();

  /**
   * What an action's value should SAY, rather than what it stores.
   *
   * A setCategory action holds a category id, and rightly so — an id survives
   * the category being renamed, which a name would not. But the list was
   * printing the id itself, so a rule the owner wrote read
   * `setCategory: "2abe1e51-c5c9-42e0-b40d-9cd2367a4157"` and told him nothing
   * about what it does (28 Aug). The edit dialog had always resolved it; only
   * this summary did not.
   *
   * An id with no matching category is shown as it is. That case means the
   * category was deleted without the rule being re-pointed, and inventing a
   * label like "Unknown" would hide the one detail that makes it fixable.
   */
  const describeActionValue = (action: ImportRuleAction): string => {
    if (action.type !== 'setCategory' || !action.value) return action.value ?? '';

    const category = categories.find(c => c.id === action.value);
    if (!category) return action.value;

    const parent = category.parentId
      ? categories.find(c => c.id === category.parentId)
      : undefined;
    return parent ? `${parent.name} > ${category.name}` : category.name;
  };
  const [rules, setRules] = useState<ImportRule[]>([]);
  const [editingRule, setEditingRule] = useState<ImportRule | null>(null);
  const [showAddRule, setShowAddRule] = useState(false);
  const [testResults, setTestResults] = useState<Map<string, boolean>>(new Map());
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<Partial<ImportRule>[]>([]);

  /** 'failed' when the account's rules could not be read: never "none configured". */
  const [reading, setReading] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);

  const loadRules = (): void => {
    setRules(importRulesService.getRules());
  };

  const readRules = useCallback(async (): Promise<void> => {
    setReading('loading');
    await importRulesService.hydrate();
    setRules(importRulesService.getRules());
    setReading(importRulesService.isUnread() ? 'failed' : 'ready');
  }, []);

  useEffect(() => {
    void readRules();
  }, [readRules]);

  /** Answers whether it was kept, and says so when it was not. */
  const makeChange = async (work: (saves: Promise<boolean>[]) => void): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    const kept = await importRulesService.change(work);
    setSaving(false);
    loadRules();
    if (!kept) {
      tellUser(
        'That was not saved',
        'Your change could not be saved to your account, so your rules are as they were. Check your connection and try again.'
      );
    }
    return kept;
  };

  const handleSaveRule = async (rule: Partial<ImportRule>): Promise<void> => {
    const kept = await makeChange(saves => {
      if (editingRule) {
        importRulesService.updateRule(editingRule.id, rule, saves);
      } else {
        importRulesService.addRule(rule as Omit<ImportRule, 'id' | 'createdAt' | 'updatedAt'>, saves);
      }
    });
    // Left open when it was not kept, so what was typed is still there.
    if (!kept) return;
    setEditingRule(null);
    setShowAddRule(false);
  };

  const handleDeleteRule = async (id: string): Promise<void> => {
    const confirmed = await askToConfirm({
      title: 'Delete rule',
      body: `Delete the rule “${rules.find(rule => rule.id === id)?.name ?? ''}”? Transactions it has already changed stay as they are.`,
      confirmLabel: 'Delete',
      destructive: true
    });
    if (!confirmed) return;
    await makeChange(saves => importRulesService.deleteRule(id, saves));
  };

  const handleToggleRule = (id: string, enabled: boolean) => {
    void makeChange(saves => importRulesService.updateRule(id, { enabled }, saves));
  };

  const handleChangePriority = (id: string, direction: 'up' | 'down') => {
    const index = rules.findIndex(r => r.id === id);
    if (index === -1) return;

    const newPriority = direction === 'up' 
      ? Math.max(1, rules[index].priority - 1)
      : rules[index].priority + 1;

    // Swap priorities with adjacent rule
    const swapIndex = rules.findIndex(r => r.priority === newPriority);
    void makeChange(saves => {
      if (swapIndex !== -1) {
        importRulesService.updateRule(rules[swapIndex].id, { priority: rules[index].priority }, saves);
      }
      importRulesService.updateRule(id, { priority: newPriority }, saves);
    });
  };

  const testRule = (rule: ImportRule) => {
    // Test against recent transactions
    const recentTransactions = transactions.slice(0, 50);
    let matches = 0;
    
    recentTransactions.forEach(t => {
      if (importRulesService.testRule(rule, {
        description: t.description,
        amount: t.amount,
        accountId: t.accountId,
        date: t.date
      })) {
        matches++;
      }
    });

    setTestResults(prev => new Map(prev).set(rule.id, matches > 0));
  };

  const generateSuggestions = () => {
    const suggested = importRulesService.suggestRules(transactions);
    setSuggestions(suggested);
    setShowSuggestions(true);
  };

  const applySuggestion = async (suggestion: Partial<ImportRule>): Promise<void> => {
    const kept = await makeChange(saves => {
      importRulesService.addRule(suggestion as Omit<ImportRule, 'id' | 'createdAt' | 'updatedAt'>, saves);
    });
    if (kept) setShowSuggestions(false);
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold text-theme-heading dark:text-white">Import Rules</h2>
        <div className="flex gap-2">
          <button
            onClick={generateSuggestions}
            disabled={reading !== 'ready'}
            className="disabled:opacity-50 flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            <MagicWandIcon size={16} />
            Suggest Rules
          </button>
          <button
            onClick={() => setShowAddRule(true)}
            disabled={reading !== 'ready'}
            className="disabled:opacity-50 flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-primary-action text-on-primary-action hover:bg-primary-action-hover transition-colors"
          >
            <PlusIcon size={16} />
            Add Rule
          </button>
        </div>
      </div>

      <div className="mb-4 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
        <p className="text-sm text-gray-800 dark:text-gray-200">
          Import rules automatically transform transactions during import. Rules are applied in priority order (lower numbers first).
        </p>
      </div>

      {/* Rules List */}
      {reading === 'loading' ? (
        <p className="text-center py-8 text-gray-600 dark:text-gray-400">Loading your rules…</p>
      ) : reading === 'failed' ? (
        <p role="alert" className="text-center py-8 text-gray-700 dark:text-gray-300">
          Your rules could not be loaded. Nothing has been lost.{' '}
          <button type="button" onClick={() => void readRules()} className="font-semibold underline hover:no-underline">
            Try again
          </button>
        </p>
      ) : rules.length === 0 ? (
        <div className="text-center py-8">
          <p className="text-gray-600 dark:text-gray-400 mb-4">No import rules configured</p>
          <button
            onClick={() => setShowAddRule(true)}
            className="text-primary hover:underline"
          >
            Create your first rule
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className={`p-4 rounded-lg border ${
                rule.enabled
                  ? 'bg-white dark:bg-gray-700 border-gray-200 dark:border-gray-600'
                  : 'bg-gray-50 dark:bg-gray-800 border-gray-300 dark:border-gray-700 opacity-60'
              }`}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="font-medium text-gray-900 dark:text-white">{rule.name}</h3>
                    <span className="text-xs px-2 py-1 bg-gray-200 dark:bg-gray-600 rounded">
                      Priority: {rule.priority}
                    </span>
                    {testResults.get(rule.id) !== undefined && (
                      <span className={`text-xs px-2 py-1 rounded ${
                        testResults.get(rule.id) 
                          ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                          : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                      }`}>
                        {testResults.get(rule.id) ? 'Matches found' : 'No matches'}
                      </span>
                    )}
                  </div>
                  
                  {rule.description && (
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">{rule.description}</p>
                  )}

                  <div className="text-sm">
                    <div className="mb-1">
                      <span className="font-medium text-gray-700 dark:text-gray-300">Conditions:</span>
                      <ul className="ml-4 mt-1">
                        {rule.conditions.map((condition, i) => (
                          <li key={i} className="text-gray-600 dark:text-gray-400">
                            • {condition.field} {condition.operator} "{condition.value}"
                            {condition.value2 && ` and "${condition.value2}"`}
                          </li>
                        ))}
                      </ul>
                    </div>
                    
                    <div>
                      <span className="font-medium text-gray-700 dark:text-gray-300">Actions:</span>
                      <ul className="ml-4 mt-1">
                        {rule.actions.map((action, i) => (
                          <li key={i} className="text-gray-600 dark:text-gray-400">
                            • {action.type}
                            {action.value && `: "${describeActionValue(action)}"`}
                            {!isFeedSafeAction(action) && (
                              <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                                — files only, not bank feeds
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                      {hasActionAFeedIgnores(rule) && (
                        /*
                         * Said on the rule itself, beside the action it is
                         * about, because the alternative is a rule that reads
                         * as enabled and quietly does less than it says on the
                         * path the owner cares most about. Skipping and
                         * re-homing a transaction a bank reported are the two
                         * things a feed refuses — services/banking/feedRules.ts
                         * carries the reasoning.
                         *
                         * Stated plainly rather than as a warning: nothing is
                         * wrong, and a rule doing its other half on a feed is
                         * working as intended.
                         */
                        <p className="ml-4 mt-2 text-xs text-gray-500 dark:text-gray-400">
                          On a bank feed this rule does everything above except the
                          marked steps — a fed transaction is never dropped or moved
                          to another account, so it keeps matching your statement.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-4">
                  <button
                    onClick={() => handleChangePriority(rule.id, 'up')}
                    aria-label={`Move ${rule.name} up`}
                    className="p-1 text-gray-600 dark:text-gray-400 hover:text-primary"
                    disabled={rule.priority === 1}
                  >
                    <ArrowUpIcon size={16} />
                  </button>
                  <button
                    onClick={() => handleChangePriority(rule.id, 'down')}
                    aria-label={`Move ${rule.name} down`}
                    className="p-1 text-gray-600 dark:text-gray-400 hover:text-primary"
                    disabled={rule.priority === rules.length}
                  >
                    <ArrowDownIcon size={16} />
                  </button>
                  <button
                    onClick={() => testRule(rule)}
                    aria-label={`Test ${rule.name}`}
                    className="p-2 text-gray-600 dark:text-gray-400 hover:text-primary"
                    title="Test rule"
                  >
                    <PlayIcon size={16} />
                  </button>
                  <button
                    onClick={() => setEditingRule(rule)}
                    aria-label={`Edit ${rule.name}`}
                    className="p-2 text-gray-600 dark:text-gray-400 hover:text-primary"
                  >
                    <EditIcon size={16} />
                  </button>
                  <button
                    onClick={() => handleToggleRule(rule.id, !rule.enabled)}
                    aria-label={rule.enabled ? `Turn off ${rule.name}` : `Turn on ${rule.name}`}
                    className="p-2 text-gray-600 dark:text-gray-400 hover:text-primary"
                  >
                    {rule.enabled ? <CheckIcon size={16} /> : <XIcon size={16} />}
                  </button>
                  <button
                    onClick={() => handleDeleteRule(rule.id)}
                    aria-label={`Delete ${rule.name}`}
                    className="p-2 text-gray-600 dark:text-gray-400 hover:text-red-600"
                  >
                    <DeleteIcon size={16} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit Rule Modal */}
      {(showAddRule || editingRule) && (
        <RuleFormModal
          rule={editingRule}
          categories={categories}
          accounts={accounts}
          onSave={rule => void handleSaveRule(rule)}
          onClose={() => {
            setShowAddRule(false);
            setEditingRule(null);
          }}
        />
      )}

      {/* Suggestions Modal */}
      {showSuggestions && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden">
            <div className="p-6 border-b border-gray-200 dark:border-gray-700">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  Suggested Rules
                </h3>
                <button
                  onClick={() => setShowSuggestions(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <XIcon size={20} />
                </button>
              </div>
            </div>
            
            <div className="p-6 overflow-y-auto max-h-[60vh]">
              {suggestions.length === 0 ? (
                <p className="text-gray-600 dark:text-gray-400 text-center">
                  No suggestions available. Import more transactions to generate suggestions.
                </p>
              ) : (
                <div className="space-y-3">
                  {suggestions.map((suggestion, i) => (
                    <div key={i} className="p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-medium text-gray-900 dark:text-white">
                            {suggestion.name}
                          </h4>
                          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                            {suggestion.description}
                          </p>
                        </div>
                        <button
                          onClick={() => void applySuggestion(suggestion)}
                          className="px-3 py-1 bg-[#1a2332] text-white rounded hover:bg-secondary text-sm"
                        >
                          Apply
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Rule Form Modal Component
interface RuleFormModalProps {
  rule: ImportRule | null;
  categories: Category[];
  accounts: Account[];
  onSave: (rule: Partial<ImportRule>) => void;
  onClose: () => void;
}

function RuleFormModal({ rule, categories, accounts, onSave, onClose }: RuleFormModalProps) {
  const [formData, setFormData] = useState<Partial<ImportRule>>({
    name: rule?.name || '',
    description: rule?.description || '',
    enabled: rule?.enabled ?? true,
    priority: rule?.priority || 1,
    conditions: rule?.conditions || [{
      field: 'description',
      operator: 'contains',
      value: '',
      caseSensitive: false
    }],
    actions: rule?.actions || [{
      type: 'setCategory',
      value: ''
    }]
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData);
  };

  const addCondition = () => {
    setFormData({
      ...formData,
      conditions: [...(formData.conditions || []), {
        field: 'description',
        operator: 'contains',
        value: '',
        caseSensitive: false
      }]
    });
  };

  const removeCondition = (index: number) => {
    setFormData({
      ...formData,
      conditions: formData.conditions?.filter((_, i) => i !== index) || []
    });
  };

  const updateCondition = (index: number, updates: Partial<ImportRuleCondition>) => {
    const conditions = [...(formData.conditions || [])];
    conditions[index] = { ...conditions[index], ...updates };
    setFormData({ ...formData, conditions });
  };

  const addAction = () => {
    setFormData({
      ...formData,
      actions: [...(formData.actions || []), {
        type: 'setCategory',
        value: ''
      }]
    });
  };

  const removeAction = (index: number) => {
    setFormData({
      ...formData,
      actions: formData.actions?.filter((_, i) => i !== index) || []
    });
  };

  const updateAction = (index: number, updates: Partial<ImportRuleAction>) => {
    const actions = [...(formData.actions || [])];
    actions[index] = { ...actions[index], ...updates };
    setFormData({ ...formData, actions });
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden">
        <form onSubmit={handleSubmit}>
          <div className="p-6 border-b border-gray-200 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              {rule ? 'Edit Rule' : 'New Import Rule'}
            </h3>
          </div>
          
          <div className="p-6 overflow-y-auto max-h-[70vh]">
            {/* Basic Info */}
            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Rule Name
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300/50 dark:border-gray-600/50 rounded-lg focus:border-transparent"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Description (optional)
                </label>
                <input
                  type="text"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300/50 dark:border-gray-600/50 rounded-lg focus:border-transparent"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Priority
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formData.priority}
                    onChange={(e) => setFormData({ ...formData, priority: parseInt(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300/50 dark:border-gray-600/50 rounded-lg focus:border-transparent"
                  />
                </div>

                <div className="flex items-end">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={formData.enabled}
                      onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
                      className="rounded border-gray-300 dark:border-gray-600"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300">Enabled</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Conditions */}
            <div className="mb-6">
              <div className="flex justify-between items-center mb-3">
                <h4 className="font-medium text-gray-900 dark:text-white">
                  Conditions (all must match)
                </h4>
                <button
                  type="button"
                  onClick={addCondition}
                  className="text-sm text-primary hover:underline"
                >
                  Add Condition
                </button>
              </div>

              <div className="space-y-3">
                {formData.conditions?.map((condition, index) => (
                  <div key={index} className="flex gap-2 items-start bg-gray-50 dark:bg-gray-700/50 p-3 rounded-lg">
                    <select
                      value={condition.field}
                      onChange={(e) => {
                        const nextField = e.target.value;
                        if (isConditionField(nextField)) {
                          updateCondition(index, { field: nextField });
                        }
                      }}
                      className="px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    >
                      <option value="description">Description</option>
                      <option value="amount">Amount</option>
                      <option value="accountId">Account</option>
                      <option value="date">Date</option>
                    </select>

                    <select
                      value={condition.operator}
                      onChange={(e) => {
                        const nextOperator = e.target.value;
                        if (isConditionOperator(nextOperator)) {
                          updateCondition(index, { operator: nextOperator });
                        }
                      }}
                      className="px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    >
                      {(condition.field === 'amount' ? AMOUNT_OPERATORS : TEXT_OPERATORS).map((operator) => (
                        <option key={operator} value={operator}>
                          {operator === 'greaterThan' && 'Greater than'}
                          {operator === 'lessThan' && 'Less than'}
                          {operator === 'between' && 'Between'}
                          {operator === 'contains' && 'Contains'}
                          {operator === 'equals' && 'Equals'}
                          {operator === 'startsWith' && 'Starts with'}
                          {operator === 'endsWith' && 'Ends with'}
                          {operator === 'regex' && 'Regex'}
                        </option>
                      ))}
                    </select>

                    {condition.field === 'amount' ? (
                      <MoneyInput
                        // Rules match signed amounts, so a rule for money going
                        // out has to be able to say so.
                        allowNegative
                        value={condition.value}
                        onChange={(value) => updateCondition(index, { value: parseMoneyInput(value) ?? 0 })}
                        placeholder="Value"
                        aria-label={`Condition ${index + 1} amount`}
                        className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                      />
                    ) : (
                      <input
                        type="text"
                        value={condition.value}
                        onChange={(e) => updateCondition(index, { value: e.target.value })}
                        placeholder="Value"
                        className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                      />
                    )}

                    {condition.operator === 'between' && (
                      <MoneyInput
                        allowNegative
                        value={condition.value2 ?? ''}
                        onChange={(value) => updateCondition(index, { value2: parseMoneyInput(value) ?? 0 })}
                        placeholder="Max value"
                        aria-label={`Condition ${index + 1} maximum amount`}
                        className="px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm w-24"
                      />
                    )}

                    {condition.field !== 'amount' && (
                      <label className="flex items-center gap-1 text-sm">
                        <input
                          type="checkbox"
                          checked={condition.caseSensitive}
                          onChange={(e) => updateCondition(index, { caseSensitive: e.target.checked })}
                        />
                        Case
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() => removeCondition(index)}
                      className="text-red-600 hover:text-red-700"
                    >
                      <XIcon size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Actions */}
            <div>
              <div className="flex justify-between items-center mb-3">
                <h4 className="font-medium text-gray-900 dark:text-white">
                  Actions
                </h4>
                <button
                  type="button"
                  onClick={addAction}
                  className="text-sm text-primary hover:underline"
                >
                  Add Action
                </button>
              </div>

              <div className="space-y-3">
                {formData.actions?.map((action, index) => (
                  <div key={index} className="flex gap-2 items-start bg-gray-50 dark:bg-gray-700/50 p-3 rounded-lg">
                    <select
                      value={action.type}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        if (isActionType(nextType)) {
                          updateAction(index, { type: nextType });
                        }
                      }}
                      className="px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                    >
                      {ACTION_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type === 'setCategory' && 'Set Category'}
                          {type === 'addTag' && 'Add Tag'}
                          {type === 'modifyDescription' && 'Modify Description'}
                          {type === 'setAccount' && 'Set Account'}
                          {type === 'skip' && 'Skip Transaction'}
                        </option>
                      ))}
                    </select>

                    {action.type === 'setCategory' && (
                      <select
                        value={action.value}
                        onChange={(e) => updateAction(index, { value: e.target.value })}
                        className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                      >
                        <option value="">Select category</option>
                        {/* Transfer categories are 'both', so they used to be
                            listed here by name ("To/From Savings") — and a rule
                            set to one would stamp a transfer filing on every
                            matching imported row: dropped from every report,
                            never shown in the review band, and with no other
                            side anywhere. A rule cannot create a counterpart
                            (it has no way to know which account, or whether the
                            other row is already in the file), so it must not be
                            able to claim one. */}
                        {categories
                          .filter(c => (c.type === 'expense' || c.type === 'both') && !isTransferFiling(c))
                          .map(cat => (
                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                          ))}
                      </select>
                    )}

                    {action.type === 'addTag' && (
                      <input
                        type="text"
                        value={action.value}
                        onChange={(e) => updateAction(index, { value: e.target.value })}
                        placeholder="Tag name"
                        className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                      />
                    )}

                    {action.type === 'modifyDescription' && (
                      <>
                        <select
                          value={action.modification}
                          onChange={(e) => {
                            const nextModification = e.target.value;
                            if (isModificationType(nextModification)) {
                              updateAction(index, { modification: nextModification });
                            }
                          }}
                          className="px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                        >
                          {MODIFICATION_TYPES.map((modification) => (
                            <option key={modification} value={modification}>
                              {modification === 'replace' && 'Replace'}
                              {modification === 'prepend' && 'Prepend'}
                              {modification === 'append' && 'Append'}
                              {modification === 'regex' && 'Regex Replace'}
                            </option>
                          ))}
                        </select>
                        {action.modification === 'regex' ? (
                          <>
                            <input
                              type="text"
                              value={action.pattern}
                              onChange={(e) => updateAction(index, { pattern: e.target.value })}
                              placeholder="Pattern"
                              className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                            />
                            <input
                              type="text"
                              value={action.replacement}
                              onChange={(e) => updateAction(index, { replacement: e.target.value })}
                              placeholder="Replacement"
                              className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                            />
                          </>
                        ) : (
                          <input
                            type="text"
                            value={action.value}
                            onChange={(e) => updateAction(index, { value: e.target.value })}
                            placeholder="Text"
                            className="flex-1 px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                          />
                        )}
                      </>
                    )}

                    {action.type === 'setAccount' && (
                      // The picker's own box is the flex child's content, so
                      // the row's `flex-1` sits on a wrapper around it.
                      <div className="flex-1 min-w-0">
                        <AccountSelector
                          accounts={accounts}
                          // An action starts with no value at all; '' is the
                          // placeholder the picker shows for it.
                          selectedAccountId={action.value ?? ''}
                          onAccountChange={(accountId) => updateAction(index, { value: accountId })}
                          placeholder="Search or select account…"
                          className="w-full px-2 py-1 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded text-sm"
                          usePortal
                          ariaLabel="Account to set"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => removeAction(index)}
                      className="text-red-600 hover:text-red-700"
                    >
                      <XIcon size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
          
          <div className="p-6 border-t border-gray-200 dark:border-gray-700 flex gap-3 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-secondary"
            >
              {rule ? 'Save Changes' : 'Create Rule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
