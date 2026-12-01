export type FeedbackStatus = 'new' | 'read' | 'done';

export declare const FEEDBACK_STATUSES: readonly FeedbackStatus[];

export declare function statusChange(
  current: string,
  wanted: unknown,
  now: Date
): { status: FeedbackStatus; status_at: string };

export declare function summarise(
  messages: ReadonlyArray<{ status: string }>
): { all: number; new: number; read: number; done: number };
