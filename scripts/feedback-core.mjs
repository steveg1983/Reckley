/**
 * THE FEEDBACK DESK'S DECISIONS: what a message's status may become, and how
 * a list of them is counted. Kept apart from the desk's server
 * (`feedback-desk.mjs`) so they can be stated as tests
 * (`src/test/feedbackCore.test.ts`), which the server, being a program that
 * opens a port and a browser, cannot be.
 */

/** The three a message can be in, as the table's own constraint lists them. */
export const FEEDBACK_STATUSES = ['new', 'read', 'done'];

/**
 * The columns to write to move a message to `wanted`.
 *
 * Any of the three may follow any other: "Reopen" takes a done message back
 * to read, and nothing is gained by forbidding a route between two labels on
 * the owner's own desk. What is refused is a status the table does not have,
 * because the database would refuse it next and less clearly.
 */
export function statusChange(current, wanted, now) {
  if (!FEEDBACK_STATUSES.includes(wanted)) {
    throw new Error(`a message cannot be marked "${String(wanted)}".`);
  }
  if (!FEEDBACK_STATUSES.includes(current)) {
    throw new Error('this message has a status the desk does not know.');
  }
  return { status: wanted, status_at: now.toISOString() };
}

/** How many messages there are under each status, and in all. */
export function summarise(messages) {
  const summary = { all: messages.length, new: 0, read: 0, done: 0 };
  for (const message of messages) {
    if (message.status === 'new' || message.status === 'read' || message.status === 'done') {
      summary[message.status] += 1;
    }
  }
  return summary;
}
