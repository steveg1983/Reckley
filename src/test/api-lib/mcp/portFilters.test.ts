/**
 * What the connector's search asks the database for.
 *
 * The fake port the tool tests use answers in TypeScript, so a filter the
 * database reads differently passed there unseen: "done" left out every split
 * and every transfer with no category, and a blank category was compared with
 * two quote marks.
 */
import { describe, expect, it } from 'vitest';
import { createSupabasePort, type TransactionFilter } from '../../../../api/_lib/mcp/port';
import { cappedDatabase } from '../../cappedDatabase';

const PAGE = { limit: 25, offset: 0 };

async function askedFor(filter: TransactionFilter): Promise<URLSearchParams> {
  const { client, asked } = cappedDatabase({ transactions: [] });
  await createSupabasePort(client, 'user-1').searchTransactions(filter, PAGE);
  expect(asked).toHaveLength(1);
  return asked[0].searchParams;
}

describe('the search the connector sends', () => {
  it('finds a split by a line filed under the category', async () => {
    const asked = await askedFor({ categoryId: 'cat-1' });
    expect(asked.get('select')).toContain('filed_lines:transaction_splits!transaction_splits_transaction_id_fkey(id)');
    expect(asked.get('filed_lines.category')).toBe('eq.cat-1');
    expect(asked.getAll('or')).toContain('(category.eq."cat-1",filed_lines.not.is.null)');
    expect(asked.get('category')).toBeNull();
  });

  it('keeps an odd category id inside its quotes', async () => {
    const asked = await askedFor({ categoryId: 'a",type.eq.income' });
    expect(asked.getAll('or')).toContain('(category.eq."a\\",type.eq.income",filed_lines.not.is.null)');
  });

  it('asks for no lines when no category is named', async () => {
    const asked = await askedFor({ text: 'coffee' });
    expect(asked.get('select')).not.toContain('filed_lines');
  });

  it('counts splits and transfers as reviewed though they hold no category', async () => {
    const asked = await askedFor({ review: 'done' });
    expect(asked.getAll('or')).toContain('(and(category.not.is.null,category.neq.""),type.eq.transfer,is_split.is.true)');
    // A filter of its own would drop every row whose category is empty.
    expect(asked.get('category')).toBeNull();
  });

  it('asks for a blank category as PostgREST spells one', async () => {
    const waiting = (await askedFor({ review: 'awaiting' })).getAll('or').join();
    expect(waiting).toContain('category.eq.""');
    expect(waiting).not.toContain("''");
  });
});
