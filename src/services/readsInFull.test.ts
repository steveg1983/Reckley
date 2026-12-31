/** Lists that can pass a thousand rows are read whole. Every row is invented. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cappedDatabase } from '../test/cappedDatabase';

const held = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('./api/supabaseClient', async (original) => ({
  ...await original<typeof import('./api/supabaseClient')>(),
  get supabase() { return held.client; }
}));
vi.mock('./userIdService', () => ({ userIdService: { getCurrentDatabaseUserId: () => 'owner' } }));

const { SuggestionDismissalService } = await import('./api/suggestionDismissalService');
const { listImportRunRows, listImportRuns, listTrash } = await import('./undo/cloudUndoStore');
const { attachmentBytesUsed, listAttachments } = await import('./attachments/attachmentStore');

const many = (count: number, make: (index: number) => Record<string, unknown>) =>
  Array.from({ length: count }, (_, index) => make(index));

const ledgerRow = (index: number) => ({
  id: `t${index}`, user_id: 'owner', account_id: 'acc', amount: -1, date: '2026-03-01',
  description: `Shop ${index}`, type: 'expense', category: 'food', import_run_id: 'run'
});

let asked: URL[] = [];
const open = (tables: Parameters<typeof cappedDatabase>[0]): void => {
  const database = cappedDatabase(tables);
  held.client = database.client;
  asked = database.asked;
};
beforeEach(() => open({}));

describe('a list longer than one answer', () => {
  it('keeps the oldest answers a person gave, a regular payment included', async () => {
    open({
      suggestion_dismissals: many(2300, index => ({
        id: `d${index}`,
        kind: index === 2299 ? 'recurring-confirmed' : 'duplicate',
        subject_key: `key-${index}`,
        subject_ids: [],
        dismissed_at: '2026-03-01T10:00:00Z'
      }))
    });
    const list = await SuggestionDismissalService.list('owner');
    expect(list).toHaveLength(2300);
    expect(list.at(-1)).toMatchObject({ kind: 'recurring-confirmed', subjectKey: 'key-2299' });
    // No ties, or a row can fall between two pages.
    expect(asked[0].searchParams.get('order')).toBe('dismissed_at.desc,id.asc');
  });

  it('offers every row of a long import to be undone, and counts them all', async () => {
    const rows = many(1500, ledgerRow);
    open({
      transactions: rows,
      import_runs: [{ id: 'run', account_id: 'acc', kind: 'csv', file_name: 'a.csv', created_at: '2026-03-01T10:00:00Z', undone_at: null }]
    });
    expect(await listImportRunRows('owner', 'run')).toHaveLength(1500);
    expect(await listImportRuns('owner')).toMatchObject([{ id: 'run', rowsInLedger: 1500, rowsInTrash: 0 }]);
  });

  it('lists everything in the Trash', async () => {
    open({
      deleted_transactions: many(1200, index => ({
        id: `x${index}`, account_id: 'acc', row_data: ledgerRow(index), splits: [],
        counterpart_id: null, import_run_id: null, deleted_at: '2026-03-01T10:00:00Z'
      }))
    });
    expect(await listTrash('owner')).toHaveLength(1200);
  });

  it('lists and adds up every attached file', async () => {
    open({
      attachments: many(1100, index => ({
        id: `a${index}`, transaction_id: `t${index}`, file_name: `${index}.pdf`, mime_type: 'application/pdf',
        trashed_transaction_id: null, size_bytes: 10, uploaded_at: '2026-03-01T10:00:00Z'
      }))
    });
    expect(await listAttachments()).toHaveLength(1100);
    expect(await attachmentBytesUsed()).toEqual({ total: 11000, inTrash: 0 });
  });
});
