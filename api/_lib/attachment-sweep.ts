import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Removing attached files from storage, which only the server does.
 *
 * A browser deletes an attachment's ROW; a trigger leaves the object's name in
 * `attachment_removals` (supabase/migrations/20261203180000_attachments.sql),
 * however the row went: by hand, with its transaction, in "delete all my
 * data", or with the whole account. This reads that queue and removes each
 * object through the storage API, which is the only way that also removes
 * the bytes: deleting the storage table's row by SQL would leave them.
 *
 * It also clears uploads that were started and never finished: a row a day
 * old with no confirmed file. Deleting such a row queues its object like any
 * other, and the queue is read after the clearing, so the same run removes
 * whatever part of it reached storage.
 *
 * A queue entry is deleted only after storage has answered for its object.
 * A failure leaves the entry for the next run, and removing an object that
 * is already gone is not a failure, so a run can always be repeated.
 */

const BUCKET = 'attachments';

/** Storage's remove takes a list; this many names a call. */
export const REMOVE_BATCH = 100;

/** The most queue entries one run takes, so a run always ends inside its time. */
export const MAX_PER_RUN = 1000;

/** How long an upload may stay unfinished before its row is cleared. */
export const UNFINISHED_AFTER_MS = 24 * 60 * 60 * 1000;

export interface AttachmentSweepResult {
  /** Queue entries whose object storage has now answered for. */
  removed: number;
  /** Unfinished uploads whose rows were cleared. */
  unfinishedCleared: number;
}

export interface QueuedRemoval {
  id: number;
  objectName: string;
}

/** What the sweep needs of the outside world, so its order can be tested. */
export interface AttachmentSweepDeps {
  /** Delete unconfirmed rows created before the cutoff; how many went. */
  clearUnfinished: (createdBeforeIso: string) => Promise<number>;
  /** The oldest queue entries, at most `limit`. */
  readQueue: (limit: number) => Promise<QueuedRemoval[]>;
  /** Remove these objects from storage. Already-gone is not a failure. */
  removeObjects: (objectNames: string[]) => Promise<void>;
  /** Delete these queue entries. */
  clearQueue: (ids: number[]) => Promise<void>;
}

const isQueueRow = (row: unknown): row is { id: number; object_name: string } =>
  typeof row === 'object' &&
  row !== null &&
  'id' in row &&
  typeof row.id === 'number' &&
  'object_name' in row &&
  typeof row.object_name === 'string';

export function attachmentSweepDeps(supabase: SupabaseClient): AttachmentSweepDeps {
  return {
    clearUnfinished: async createdBeforeIso => {
      const { data, error } = await supabase
        .from('attachments')
        .delete()
        .is('uploaded_at', null)
        .lt('created_at', createdBeforeIso)
        .select('id');
      if (error) throw new Error(`unfinished uploads could not be cleared: ${error.message}`);
      return (data ?? []).length;
    },
    readQueue: async limit => {
      const { data, error } = await supabase
        .from('attachment_removals')
        .select('id, object_name')
        .order('id', { ascending: true })
        .limit(limit);
      if (error) throw new Error(`the removal queue could not be read: ${error.message}`);
      return (data ?? []).filter(isQueueRow).map(row => ({ id: row.id, objectName: row.object_name }));
    },
    removeObjects: async objectNames => {
      const { error } = await supabase.storage.from(BUCKET).remove(objectNames);
      if (error) throw new Error(`storage would not remove a batch of files: ${error.message}`);
    },
    clearQueue: async ids => {
      const { error } = await supabase.from('attachment_removals').delete().in('id', ids);
      if (error) throw new Error(`the removal queue could not be cleared: ${error.message}`);
    }
  };
}

export async function sweepAttachments(
  deps: AttachmentSweepDeps,
  now: Date = new Date()
): Promise<AttachmentSweepResult> {
  // Unfinished uploads first, so their objects are in the queue read below.
  const unfinishedCleared = await deps.clearUnfinished(new Date(now.getTime() - UNFINISHED_AFTER_MS).toISOString());

  const queue = await deps.readQueue(MAX_PER_RUN);
  let removed = 0;
  for (let start = 0; start < queue.length; start += REMOVE_BATCH) {
    const batch = queue.slice(start, start + REMOVE_BATCH);
    // Storage first. An entry is forgotten only once its object is answered
    // for, so a failure between the two leaves the entry for the next run.
    await deps.removeObjects(batch.map(entry => entry.objectName));
    await deps.clearQueue(batch.map(entry => entry.id));
    removed += batch.length;
  }

  return { removed, unfinishedCleared };
}
