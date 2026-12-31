import { useEffect, useSyncExternalStore } from 'react';
import type { Attachment, AttachmentStore } from './attachmentPlace';

const NONE: ReadonlySet<string> = new Set();

/**
 * Which transactions have a file, for the paperclip on their rows.
 *
 * Asked once for a login or a ledger, when the first row wants to know, and
 * kept true afterwards by the store that adds and removes. A list that could
 * not be read draws no paperclips and says nothing: the mark is a hint, and
 * the screens that show the files themselves say when a read failed.
 */
export interface AttachmentMarks {
  useMarks(): ReadonlySet<string>;
  /** The same store, telling these marks what it does. */
  watch(store: AttachmentStore): AttachmentStore;
}

export function createAttachmentMarks(
  /** Whose files these are, or null when there is nobody to ask for. */
  whose: () => string | null,
  read: () => Promise<Attachment[]>
): AttachmentMarks {
  let asked: string | null = null;
  let files = new Map<string, string>();
  let marks = NONE;
  const listeners = new Set<() => void>();

  const publish = (): void => {
    marks = new Set(files.values());
    listeners.forEach(listener => listener());
  };
  const set = (attachments: readonly Attachment[]): void => {
    files = new Map(attachments.map(item => [item.id, item.transactionId]));
    publish();
  };

  const ask = (): void => {
    const owner = whose();
    if (owner === asked) return;
    asked = owner;
    if (files.size > 0) set([]);
    if (owner === null) return;
    read().then(
      attachments => {
        if (asked === owner) set(attachments);
      },
      () => {
        // The next screen that wants to know asks again.
        if (asked === owner) asked = null;
      }
    );
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    useMarks() {
      useEffect(ask, []);
      return useSyncExternalStore(subscribe, () => marks);
    },
    watch: store => ({
      ...store,
      async list() {
        const attachments = await store.list();
        set(attachments);
        return attachments;
      },
      async attach(transactionId, file) {
        const attachment = await store.attach(transactionId, file);
        files.set(attachment.id, attachment.transactionId);
        publish();
        return attachment;
      },
      async remove(attachmentId) {
        await store.remove(attachmentId);
        if (files.delete(attachmentId)) publish();
      }
    })
  };
}
