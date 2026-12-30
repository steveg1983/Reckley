import { describe, expect, it } from 'vitest';
import { groupAccountsClosedLast } from './accountGrouping';

describe('groupAccountsClosedLast', () => {
  const open = { name: 'Everyday', type: 'current' };
  const shut = { name: 'Old card', type: 'credit', isActive: false };

  it('puts closed accounts in a band of their own at the foot', () => {
    const groups = groupAccountsClosedLast([shut, open]);
    expect(groups.map(g => g.accounts.map(a => a.name))).toEqual([['Everyday'], ['Old card']]);
    expect(groups[1].title).toBe('Closed accounts');
  });

  it('draws no band when none is closed', () => {
    expect(groupAccountsClosedLast([open])).toHaveLength(1);
  });
});
