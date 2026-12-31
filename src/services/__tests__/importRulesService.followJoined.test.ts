import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ImportRule } from '../../types/importRules';

const store = vi.hoisted(() => ({ list: vi.fn(), insert: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock('@rules-store', () => ({ defaultRulesStore: () => store }));

const { ImportRulesService } = await import('../importRulesService');

const rule: ImportRule = {
  id: 'r-1', name: 'Shop', enabled: true, priority: 1, conditions: [],
  actions: [{ type: 'setCategory', value: 'gone' }], createdAt: new Date(), updatedAt: new Date()
};
const service = () => new ImportRulesService({ storage: { getItem: () => null, setItem: vi.fn() } });
const joined = new Map([['gone', 'kept']]);

/** A rule left behind files later imports under a category that has gone. */
describe('import rules after two categories are joined', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.list.mockResolvedValue([rule]);
    store.update.mockResolvedValue(undefined);
  });

  it('follow, in the account too', async () => {
    await expect(service().followJoinedCategories(joined)).resolves.toBe(true);
    expect(store.update).toHaveBeenCalledWith('r-1', { actions: [{ type: 'setCategory', value: 'kept' }] });
  });

  it('answers false when the account’s rules could not be read', async () => {
    store.list.mockRejectedValue(new Error('offline'));
    await expect(service().followJoinedCategories(joined)).resolves.toBe(false);
  });

  it('answers false when a changed rule could not be saved', async () => {
    store.update.mockRejectedValue(new Error('offline'));
    await expect(service().followJoinedCategories(joined)).resolves.toBe(false);
  });
});
