import { createScopedLogger } from '../loggers/scopedLogger';

/**
 * The app's own "are you sure?" and "that did not work", in place of the
 * browser's `confirm` and `alert`.
 *
 * They are not a matter of taste. In the desktop edition the shell's dialog
 * plugin replaces `window.confirm` with a function that answers LATER, so
 * `if (confirm(...))` read a promise, which is always true: the thing was
 * deleted without anybody being asked, and no box was ever drawn (found
 * 28 December 2026). `no-alert` in eslint.config.js keeps them out.
 *
 * `components/common/AskUserHost` draws the question. `Layout` mounts one, so
 * every page in both editions has it.
 */

const logger = createScopedLogger('AskUser');

export interface ConfirmQuestion {
  title: string;
  /** What will happen, and what will not. */
  body: string;
  /** The verb on the button that goes ahead: "Delete", never "OK". */
  confirmLabel: string;
  /** Red, for something that cannot be taken back. */
  destructive?: boolean;
}

export interface PendingQuestion {
  title: string;
  body: string;
  confirmLabel: string;
  destructive: boolean;
  /** False for a message there is only one answer to. */
  canDecline: boolean;
  answer: (yes: boolean) => void;
}

let pending: PendingQuestion | null = null;
let hosts = 0;
const listeners = new Set<() => void>();

function show(next: PendingQuestion | null): void {
  pending = next;
  listeners.forEach(listener => listener());
}

function ask(question: Omit<PendingQuestion, 'answer'>): Promise<boolean> {
  if (hosts === 0) {
    // Nobody can be shown this, so nobody has agreed to it.
    logger.error('A question was asked with nothing on screen to show it', question.title);
    return Promise.resolve(false);
  }
  // One at a time. A question that is replaced was never agreed to.
  pending?.answer(false);
  return new Promise(resolve => {
    show({
      ...question,
      answer: yes => {
        show(null);
        resolve(yes);
      }
    });
  });
}

/** True only if the person pressed the button that goes ahead. */
export function askToConfirm({ destructive = false, ...question }: ConfirmQuestion): Promise<boolean> {
  return ask({ ...question, destructive, canDecline: true });
}

/** Something the person has to know now, with one button to put it away. */
export function tellUser(title: string, body: string): void {
  void ask({ title, body, confirmLabel: 'OK', destructive: false, canDecline: false });
}

/**
 * The person has gone to another page, so what was asked about is no longer in
 * front of them: that is a no. A message stays, because it is often the reason
 * they were moved.
 */
export function declineOnLeaving(): void {
  if (pending?.canDecline) pending.answer(false);
}

export function subscribeToQuestions(listener: () => void): () => void {
  listeners.add(listener);
  hosts += 1;
  return () => {
    listeners.delete(listener);
    hosts -= 1;
    // The last screen that could have answered has gone.
    if (hosts === 0) pending?.answer(false);
  };
}

export function currentQuestion(): PendingQuestion | null {
  return pending;
}
