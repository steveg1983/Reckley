/** Renaming and deleting a tag, on the transactions that carry it. Every figure invented. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AskUserHost from '../../../components/common/AskUserHost';
import { PreferencesProvider } from '../../../contexts/PreferencesContext';
import { ToastProvider } from '../../../contexts/ToastContext';
import { importRulesService } from '../../../services/importRulesService';
import { __resetAppContextValue, __setAppContextValue } from '../../../test/mocks/AppContextSupabase';
import Tags from '../Tags';
import type { Transaction } from '../../../types';

const txn = (id: string, tags: string[]): Transaction => ({
  id, date: new Date('2026-02-01'), description: id, amount: -12.5, type: 'expense',
  accountId: 'acct-1', category: '', tags,
});
const transactions = [txn('t-1', ['Trips', 'Work']), txn('t-2', ['Trips']), txn('t-3', ['Work'])];

const updateTransaction = vi.fn();
const addTag = vi.fn();
const updateTag = vi.fn();
const deleteTag = vi.fn();
const saveCustomReport = vi.fn();

const report = {
  id: 'r-1', name: 'Trips report', description: '', components: [],
  filters: { dateRange: 'all', tags: ['Trips'] },
  createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
};

beforeEach(() => {
  vi.clearAllMocks();
  updateTransaction.mockResolvedValue(undefined);
  saveCustomReport.mockResolvedValue(undefined);
  __setAppContextValue({
    accounts: [], categories: [], transactionSplits: [], transactions,
    tags: ['Trips', 'Work', 'Unused'].map(name => ({ id: name, name, color: '#6B7280' })),
    getTagUsageCount: (name: string) => transactions.filter(t => t.tags?.includes(name)).length,
    customReports: [report], saveCustomReport, updateTransaction, addTag, updateTag, deleteTag,
  });
  render(
    <MemoryRouter>
      <PreferencesProvider>
        <ToastProvider>
          <Tags />
          <AskUserHost />
        </ToastProvider>
      </PreferencesProvider>
    </MemoryRouter>
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  __resetAppContextValue();
});

const rename = (from: string, to: string): void => {
  fireEvent.click(screen.getByRole('button', { name: `Edit ${from}` }));
  fireEvent.change(screen.getByPlaceholderText('Enter tag name'), { target: { value: to } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Tag' }));
};

const deleteAndAnswer = async (name: string, answer: string): Promise<string> => {
  fireEvent.click(screen.getByRole('button', { name: `Delete ${name}` }));
  const question = await screen.findByRole('alertdialog');
  const asked = question.textContent ?? '';
  fireEvent.click(within(question).getByRole('button', { name: answer }));
  return asked;
};

describe('renaming a tag', () => {
  it('renames it on its transactions, and in the rules and reports that use it', async () => {
    const rule = importRulesService.addRule({
      name: 'Tag trips', enabled: true, priority: 1, conditions: [],
      actions: [{ type: 'addTag', value: 'Trips' }],
    });
    rename('Trips', 'Holidays');

    await waitFor(() => expect(saveCustomReport).toHaveBeenCalled());
    expect(updateTransaction.mock.calls).toEqual([
      ['t-1', { tags: ['Holidays', 'Work'] }],
      ['t-2', { tags: ['Holidays'] }],
    ]);
    expect(updateTag).toHaveBeenCalledWith('Trips', expect.objectContaining({ name: 'Holidays' }));
    expect(saveCustomReport.mock.calls[0][0].filters.tags).toEqual(['Holidays']);
    expect(importRulesService.getRule(rule.id)?.actions).toEqual([{ type: 'addTag', value: 'Holidays' }]);
    importRulesService.deleteRule(rule.id);
  });

  it('names a saved report that could not be changed', async () => {
    saveCustomReport.mockRejectedValueOnce(new Error('refused'));
    rename('Trips', 'Holidays');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/The tag was renamed\. These saved reports still look for “Trips”/);
  });

  it('keeps both names, and says so, when a transaction could not be changed', async () => {
    updateTransaction.mockRejectedValueOnce(new Error('refused'));
    rename('Trips', 'Holidays');

    expect(await screen.findByRole('alertdialog')).toHaveTextContent('1 could not be changed and still carry “Trips”');
    expect(addTag).toHaveBeenCalledWith(expect.objectContaining({ name: 'Holidays' }));
    expect(updateTag).not.toHaveBeenCalled();
    expect(saveCustomReport).not.toHaveBeenCalled();
  });
});

describe('deleting a tag', () => {
  it('asks first, saying how many transactions it comes off, then takes it off them', async () => {
    expect(await deleteAndAnswer('Trips', 'Delete')).toContain('take it off 2 transactions');
    await waitFor(() => expect(deleteTag).toHaveBeenCalledWith('Trips'));
    expect(updateTransaction.mock.calls).toEqual([['t-1', { tags: ['Work'] }], ['t-2', { tags: [] }]]);
  });

  it('changes nothing when the answer is Cancel', async () => {
    await deleteAndAnswer('Trips', 'Cancel');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(updateTransaction).not.toHaveBeenCalled();
    expect(deleteTag).not.toHaveBeenCalled();
  });

  it('keeps the tag when it could not be taken off everything', async () => {
    updateTransaction.mockRejectedValueOnce(new Error('refused'));
    await deleteAndAnswer('Trips', 'Delete');
    expect(await screen.findByText('The tag is still on some transactions')).toBeInTheDocument();
    expect(deleteTag).not.toHaveBeenCalled();
  });
});
