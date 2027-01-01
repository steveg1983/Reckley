import * as z from 'zod/v4';

/** How every tool words its answer: money, order, format and length. */

/** A tool result longer than this is answered with fewer rows (never a cut row). */
export const CHARACTER_LIMIT = 25_000;

/** A code-point order for strings a model reads; the app's locale comparer sits behind a browser-only seam. */
export const byCodePoint = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

export const ResponseFormat = {
  MARKDOWN: 'markdown',
  JSON: 'json',
} as const;

export const responseFormat = z
  .enum([ResponseFormat.MARKDOWN, ResponseFormat.JSON])
  .default(ResponseFormat.MARKDOWN)
  .describe("'markdown' for readable text, 'json' for structured data");

/** "-12.34 GBP": a signed magnitude and the currency code, nothing a locale could misread. */
export const money = (amount: number, currency: string): string => {
  const sign = amount < 0 ? '-' : '';
  return `${sign}${Math.abs(amount).toFixed(2)} ${currency}`;
};

/**
 * Stay under CHARACTER_LIMIT by halving the page until the rendered text
 * fits. `next_offset` then names the first row left out, and the JSON text
 * still matches `structuredContent` because both come from the same render.
 */
export function fitPage<T, R extends { text: string }>(items: T[], render: (page: T[]) => R): R {
  let page = items;
  let result = render(page);
  while (page.length > 1 && result.text.length > CHARACTER_LIMIT) {
    page = page.slice(0, Math.ceil(page.length / 2));
    result = render(page);
  }
  return result;
}

/** What a tool that only reads says of itself. */
export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** What a tool gives back. */
export type Answer = { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

/** Why there is no answer, in words for the person. */
export const refuse = (text: string): Answer => ({ content: [{ type: 'text', text }], isError: true });

/** The body as JSON, or the lines as text, whichever was asked for. */
export const answered = (body: Record<string, unknown>, lines: string[], format: string): Answer & { text: string } => {
  const text = format === ResponseFormat.JSON ? JSON.stringify(body, null, 2) : lines.join('\n');
  return { text, content: [{ type: 'text', text }], ...(format === ResponseFormat.JSON ? { structuredContent: body } : {}) };
};

/** {@link fitPage} measures the text; the answer does not carry it twice. */
export const withoutText = ({ text: _text, ...answer }: Answer & { text: string }): Answer => answer;
