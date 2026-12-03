import { describe, it, expect } from 'vitest';
import {
  MAX_PER_RUN,
  REMOVE_BATCH,
  UNFINISHED_AFTER_MS,
  sweepAttachments,
  type AttachmentSweepDeps,
  type QueuedRemoval
} from '../../../api/_lib/attachment-sweep';

/** A queue and a storage held in memory, recording the order things happen. */
function world(queue: QueuedRemoval[], options: { failRemoveOnCall?: number; unfinished?: number } = {}) {
  const log: string[] = [];
  let removeCalls = 0;
  let remaining = [...queue];
  const deps: AttachmentSweepDeps = {
    clearUnfinished: async createdBeforeIso => {
      log.push(`clearUnfinished ${createdBeforeIso}`);
      return options.unfinished ?? 0;
    },
    readQueue: async limit => {
      log.push(`readQueue ${limit}`);
      return remaining.slice(0, limit);
    },
    removeObjects: async objectNames => {
      removeCalls += 1;
      if (options.failRemoveOnCall === removeCalls) throw new Error('storage is down');
      log.push(`remove ${objectNames.length}`);
    },
    clearQueue: async ids => {
      log.push(`clear ${ids.length}`);
      remaining = remaining.filter(entry => !ids.includes(entry.id));
    }
  };
  return { deps, log, left: () => remaining };
}

const entries = (count: number): QueuedRemoval[] =>
  Array.from({ length: count }, (_, index) => ({ id: index + 1, objectName: `owner/file-${index + 1}` }));

describe('sweepAttachments', () => {
  const now = new Date('2026-12-03T12:00:00.000Z');

  it('clears uploads unfinished for a day before it reads the queue', async () => {
    const { deps, log } = world([], { unfinished: 3 });

    const result = await sweepAttachments(deps, now);

    expect(log).toEqual([
      `clearUnfinished ${new Date(now.getTime() - UNFINISHED_AFTER_MS).toISOString()}`,
      `readQueue ${MAX_PER_RUN}`
    ]);
    expect(result).toEqual({ removed: 0, unfinishedCleared: 3 });
  });

  it('removes each batch from storage and only then forgets it', async () => {
    const { deps, log, left } = world(entries(REMOVE_BATCH + 5));

    const result = await sweepAttachments(deps, now);

    expect(log.slice(2)).toEqual([`remove ${REMOVE_BATCH}`, `clear ${REMOVE_BATCH}`, 'remove 5', 'clear 5']);
    expect(result.removed).toBe(REMOVE_BATCH + 5);
    expect(left()).toEqual([]);
  });

  it('leaves in the queue everything storage did not answer for', async () => {
    const { deps, left } = world(entries(REMOVE_BATCH + 5), { failRemoveOnCall: 2 });

    await expect(sweepAttachments(deps, now)).rejects.toThrow('storage is down');

    // The first batch went and was forgotten; the second is still queued.
    expect(left().map(entry => entry.id)).toEqual(
      Array.from({ length: 5 }, (_, index) => REMOVE_BATCH + index + 1)
    );
  });
});
