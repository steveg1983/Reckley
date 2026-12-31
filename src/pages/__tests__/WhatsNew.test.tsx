import React from 'react';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import WhatsNew from '../WhatsNew';
import { backTarget, fromPath, SITE_LINKS } from '../publicPages';
import { WHATS_NEW } from '../whatsNewEntries';

/**
 * WHAT'S NEW (owner, 1 Dec 2026). The page is evidence that somebody is still
 * working on the app, and it is only worth having if it is true. A test
 * cannot check that an entry is true; it can hold the things that would make
 * the list untrustworthy on sight, and the claims it must never drift into.
 */

const renderAt = (address: string): void => {
  render(
    <MemoryRouter initialEntries={[address]}>
      <WhatsNew />
    </MemoryRouter>
  );
};

describe('the entries', () => {
  it('are newest first, each on a real day', () => {
    const dates = WHATS_NEW.map(entry => entry.date);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const date of dates) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10)).toBe(date);
    }
  });

  it('each say something, once', () => {
    expect(WHATS_NEW.length).toBeGreaterThan(15);
    const titles = WHATS_NEW.map(entry => entry.title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const entry of WHATS_NEW) {
      expect(entry.title.length).toBeGreaterThan(10);
      expect(entry.body.length).toBeGreaterThan(40);
      expect(entry.body.endsWith('.')).toBe(true);
    }
  });

  it('link only to pages this site has', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    for (const entry of WHATS_NEW) {
      if (!entry.link) continue;
      expect([entry.link.to, app.includes(`path="${entry.link.to}"`)]).toEqual([entry.link.to, true]);
    }
  });

  it('quote no price, and sell nothing that is not on sale', () => {
    const words = WHATS_NEW.map(entry => `${entry.title} ${entry.body}`).join(' ');
    // The catalogue is the one place a price is written.
    expect(words).not.toMatch(/£\s?\d/);
    // The desktop edition is in testing; the Money page speaks for it.
    expect(words).not.toMatch(/desktop edition|lifetime/i);
  });

  it('say the iPhone app is in TestFlight wherever they speak of it', () => {
    const phone = WHATS_NEW.filter(entry => entry.area === 'iPhone app');
    expect(phone.length).toBeGreaterThan(0);
    for (const entry of phone) {
      expect([entry.title, entry.body.includes('The iPhone app is in TestFlight.')]).toEqual([entry.title, true]);
    }
  });

  it('never put an amount on a lock screen, in words either', () => {
    const widgets = WHATS_NEW.find(entry => entry.title.includes('widgets'));
    expect(widgets?.body).toContain('percentages only, never an amount');
  });
});

describe('the page', () => {
  it('groups the entries by month under a heading, newest month first', () => {
    renderAt('/whats-new');

    expect(screen.getByRole('heading', { level: 1, name: 'What has changed, as it ships' })).toBeInTheDocument();
    const months = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent);
    const newest = new Date(`${WHATS_NEW[0].date}T12:00:00`);
    expect(months[0]).toBe(newest.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
    expect(new Set(months).size).toBe(months.length);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(WHATS_NEW.length);
  });

  it('enters the demo by a page load, and other pages by the router', () => {
    renderAt('/whats-new');

    const demo = screen.getByRole('link', { name: 'Try the demo' });
    expect(demo).toHaveAttribute('href', '/demo');
    expect(screen.getByRole('link', { name: 'Send feedback' })).toHaveAttribute('href', '/feedback');
  });

  it('lists the site’s pages in its footer', () => {
    renderAt('/whats-new');

    const footer = screen.getByRole('navigation', { name: 'Site' });
    expect(within(footer).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(SITE_LINKS.map(link => link.to));
  });

  it('goes back to the app page it was opened from, or home', () => {
    renderAt('/whats-new?from=%2Faccounts');
    expect(screen.getByRole('link', { name: 'Back to the app' })).toHaveAttribute('href', '/accounts');
  });
});

describe('where "Back" may go', () => {
  it('honours a path of this site and nothing else', () => {
    expect(backTarget('?from=/budget')).toEqual({ to: '/budget', label: 'Back to the app' });
    expect(backTarget('')).toEqual({ to: '/', label: 'Home' });
    for (const hostile of ['https://elsewhere.example', '//elsewhere.example/x', 'javascript:alert(1)', '/a?next=//b', '/a b', '/']) {
      expect([hostile, fromPath(`?from=${encodeURIComponent(hostile)}`)]).toEqual([hostile, null]);
    }
  });
});
