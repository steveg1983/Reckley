/**
 * THE FEEDBACK DESK (owner, 1 Dec 2026: feedback kept in a table and read
 * from a desk on his own machine). Its decisions, and the facts about the
 * desk's program that keep a stranger's message a stranger's text.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FEEDBACK_STATUSES, statusChange, summarise } from '../../scripts/feedback-core.mjs';

const NOW = new Date('2026-12-01T12:00:00.000Z');

describe('what a message’s status may become', () => {
  it('knows the three the table’s constraint lists', () => {
    const migration = readFileSync('supabase/migrations/20261201120000_feedback.sql', 'utf8');
    expect(FEEDBACK_STATUSES).toEqual(['new', 'read', 'done']);
    expect(migration).toContain("status IN ('new', 'read', 'done')");
  });

  it('moves between any two, stamping when', () => {
    expect(statusChange('new', 'read', NOW)).toEqual({ status: 'read', status_at: '2026-12-01T12:00:00.000Z' });
    expect(statusChange('read', 'done', NOW).status).toBe('done');
    // "Reopen": a done message goes back to read.
    expect(statusChange('done', 'read', NOW).status).toBe('read');
  });

  it('refuses a status the table does not have, in words', () => {
    expect(() => statusChange('new', 'archived', NOW)).toThrow('a message cannot be marked "archived".');
    expect(() => statusChange('new', undefined, NOW)).toThrow('cannot be marked');
    expect(() => statusChange('lost', 'read', NOW)).toThrow('a status the desk does not know');
  });
});

describe('how the desk counts', () => {
  it('counts each status and the whole', () => {
    expect(summarise([{ status: 'new' }, { status: 'new' }, { status: 'read' }, { status: 'done' }]))
      .toEqual({ all: 4, new: 2, read: 1, done: 1 });
    expect(summarise([])).toEqual({ all: 0, new: 0, read: 0, done: 0 });
  });
});

describe('the desk’s program', () => {
  const desk = readFileSync('scripts/feedback-desk.mjs', 'utf8');
  const page = desk.slice(desk.indexOf('const PAGE = `'));

  it('answers localhost only, and takes a write only from its own page', () => {
    expect(desk).toContain("host !== '127.0.0.1' && host !== 'localhost'");
    expect(desk).toContain("server.listen(PORT, '127.0.0.1'");
    expect(desk).toContain(".startsWith('application/json')");
  });

  it('puts every field of a message through esc() before it reaches the page', () => {
    // Every place the page builds markup from a message's own fields.
    expect(page).toContain("'<p class=\"words\">' + esc(message.message) + '</p>'");
    expect(page).toContain("meta.map(function (m) { return '<span>' + esc(m) + '</span>'; })");
    expect(page).toContain("esc(message.browser)");
    expect(page).toContain("var id = esc(message.id);");
    // And the article is built from nothing else: three places take a
    // message's text into markup, and each is one of the lines above.
    const article = page.slice(page.indexOf("return '<article"), page.indexOf("'</article>'"));
    expect(article.match(/esc\(/g)).toHaveLength(4);
    expect(article).not.toMatch(/'\s*\+\s*message\.(message|contact|page|account|browser|appVersion)\s*\+/);
  });

  it('never sends the key to the page or prints it', () => {
    expect(page).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(desk).not.toMatch(/say\([^)]*key/);
    expect(desk).not.toMatch(/console\.log/);
  });

  it('says the table is missing when it is, not that nobody has written', () => {
    expect(desk).toContain('the feedback table does not exist yet');
  });
});
