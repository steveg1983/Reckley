/**
 * A screen that asks for the demo's holdings before the boot has seeded them.
 *
 * Seen on the first preview of step 2 (1 Dec 2026): a page load straight to
 * the Investments page's Portfolio tab said "No holdings recorded for this
 * account" above a list of 41 trades per holding. The page reads its holdings
 * once, when it mounts, and it had mounted before ten years of ledger were
 * built. The valuation behind every net-worth figure reads once too. So the
 * question has to wait for the seed, not be answered "none".
 *
 * A file of its own, because the wait is on a module's first seeding and the
 * other demo tests have long since seeded theirs.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { DataService } from '../services/api/dataService';
import { initializeDemoData } from '../utils/demoSeed';

describe('the demo’s holdings, asked for before the seed has landed', () => {
  afterAll(() => {
    window.history.replaceState({}, '', '/');
  });

  it('waits for the seed, and is then answered in full', async () => {
    window.history.replaceState({}, '', '/investments?demo=true&tab=portfolio');

    let answered = false;
    const holdings = DataService.listInvestments().then((list) => {
      answered = true;
      return list;
    });
    const events = DataService.listAllInvestmentEvents();

    // Long enough for an engine that did not wait to have said "none".
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(answered).toBe(false);

    await initializeDemoData();
    expect(await holdings).toHaveLength(11);
    expect((await events).length).toBeGreaterThan(200);
  });
});
