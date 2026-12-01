/**
 * THE SHOWCASE LEDGER, as a function.
 *
 * Ten invented years of a comfortable financial life. The story, the owner's
 * rulings on it and every calibration are told at the top of
 * `scripts/seedShowcaseUser.mts`, which was the only caller until 1 Dec 2026
 * and held this code inline. It moved here, unchanged, the day the public demo
 * needed the same ledger in a visitor's browser: one generator, two writers
 * (the seeder writes database rows, `demo/showcaseSeed` writes the browser's
 * store), so the demo cannot drift from the account the screenshots are taken
 * of.
 *
 * What changed in the move, and nothing else:
 *  - `today` is the caller's. The seeder passes its fixed date, so two runs
 *    are still byte-identical; the demo passes the visitor's day, so the
 *    current month is always a month in progress.
 *  - ids come from the caller. The seeder's must be random (they are primary
 *    keys in a shared table); the browser has no such constraint.
 *  - it throws where the script aborted, and returns the count it used to
 *    print.
 *
 * The seeder's dry run prints a fingerprint of every row. It read
 * 1762db22ffa7d71b before the move and after it. It moves with the seeder's
 * TODAY and with the ledger: 9c3a7ff7739bf56a for 1 Dec 2026, once the salary
 * was dated the 1st (see the simulation).
 *
 * EVERY figure, payee, price and institution is invented or a public market
 * approximation.
 */

export interface ShowcaseLedgerOptions {
  /** The day the ledger ends on, as YYYY-MM-DD. Nothing is dated after it. */
  today: string;
  /** A fresh id for each transaction. */
  newId: () => string;
}

export type ShowcaseLedger = ReturnType<typeof buildShowcaseLedger>;

// The return type is the function's own: the ledger's parts are declared
// inside it, where the engine that fills them lives.
export function buildShowcaseLedger(options: ShowcaseLedgerOptions) {
  // ── Deterministic randomness ─────────────────────────────────────────────────
  // mulberry32: tiny, seedable, good enough to jitter grocery bills. The seed is
  // fixed so the ledger is reproducible; change it only to reroll the texture.

  function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(20260829);
  /** Jitter a base amount by ±pct, to 2dp — zero-mean, so totals stay honest. */
  const jitter = (base: number, pct: number): number =>
    Math.round(base * (1 + (rand() * 2 - 1) * pct) * 100) / 100;
  /** A day-of-month spread around `base` (±3), clamped to 1..28. */
  const dayNear = (base: number): number =>
    Math.min(28, Math.max(1, base + Math.floor(rand() * 7) - 3));

  // ── The clock ────────────────────────────────────────────────────────────────

  const START = { y: 2016, m: 9 };            // September 2016
  const TODAY = options.today;                 // the caller's: fixed for the seeder, the visitor's day for the demo
  /** September 2016 to the month TODAY falls in, inclusive: ten years and a little. */
  const MONTHS = (Number(TODAY.slice(0, 4)) * 12 + Number(TODAY.slice(5, 7)) - 1)
    - (START.y * 12 + (START.m - 1)) + 1;
  /** TODAY moved by whole days, as a date string. Noon UTC, so no zone can turn the day. */
  const daysFromToday = (days: number): string => {
    const at = new Date(`${TODAY}T12:00:00Z`);
    at.setUTCDate(at.getUTCDate() + days);
    return at.toISOString().slice(0, 10);
  };
  /** Month index → { y, m } (m is 1-12). */
  const ym = (i: number): { y: number; m: number } => {
    const t = (START.y * 12 + (START.m - 1)) + i;
    return { y: Math.floor(t / 12), m: (t % 12) + 1 };
  };
  const dstr = (y: number, m: number, d: number): string =>
    `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const monthDate = (i: number, d: number): string => { const { y, m } = ym(i); return dstr(y, m, d); };
  /** Linear interpolation across the window. */
  const lerp = (from: number, to: number, i: number): number => from + (to - from) * (i / (MONTHS - 1));
  const pounds = (n: number): number => Math.round(n * 100) / 100;

  /** Month index of a calendar month, from the window's start (Sep 2016 = 0). */
  const mi = (y: number, m: number): number => (y - 2016) * 12 + (m - 9);

  // ── The market: one path, shared by everything that floats ───────────────────
  // Monthly log-returns with the decade's shape — the 2018 wobble, the 2020
  // crash and rebound, the 2022 drawdown — then NORMALISED so the whole path
  // compounds to exactly the target annual TWR. Instruments ride this path with
  // their own beta and drift, so the ISA's trackers, the single stocks and the
  // pension funds all breathe together the way real portfolios do.

  function marketPath(annualTwr: number): number[] {
    // THE DECADE'S ACTUAL SHAPE, month by month (owner, 30 Aug: the net-worth
    // line "looks too straight a line … I want to see some slight downticks
    // because of market volatility"). The first cut had shocks so shallow that
    // steady contributions ironed them flat.
    //
    // These follow the real sequence of events an equity investor lived
    // through — the Q4 2018 selloff, the Covid crash and its V, the grinding
    // 2022 bear, the August 2024 unwind, a 2025 correction — at roughly their
    // real DEPTHS. What is not real is the average: the S&P returned about
    // 13% a year over this window and the owner set 4.5%, so the whole series
    // is normalised down afterwards. Keeping the drawdowns at full depth and
    // taking the difference out of the good months is the honest way to do
    // that, and it is what a balanced portfolio with bonds in it actually
    // looks like: real falls, gentler recoveries.
    //
    // Month indices are from September 2016 = 0, so `mi` reads them by date.
    const shocks = new Map<number, number>([
      [mi(2018, 10), -0.052], [mi(2018, 11), -0.031], [mi(2018, 12), -0.061], // Q4 2018
      [mi(2019, 1), 0.068],                                                   // and its snap-back
      [mi(2020, 2), -0.085], [mi(2020, 3), -0.152],                           // Covid
      [mi(2020, 4), 0.108], [mi(2020, 5), 0.045], [mi(2020, 6), 0.028],       // the V
      [mi(2022, 1), -0.048], [mi(2022, 2), -0.031],                           // 2022, the long one
      [mi(2022, 4), -0.079], [mi(2022, 6), -0.076], [mi(2022, 9), -0.088],
      [mi(2022, 10), 0.071], [mi(2023, 1), 0.055],
      [mi(2024, 8), -0.049], [mi(2024, 9), 0.038],                            // the August unwind
      [mi(2025, 4), -0.087], [mi(2025, 5), 0.052],                            // a 2025 correction
      [mi(2026, 2), -0.037],                                                  // and a wobble since
    ]);
    const r = mulberry32(65537);
    const raw: number[] = [];
    for (let i = 0; i < MONTHS; i += 1) {
      const noise = (r() * 2 - 1) * 0.02;
      raw.push(0.005 + noise + (shocks.get(i) ?? 0));
    }
    // Normalise: scale additively in log-space so Π(1+r) = (1+twr)^(years).
    const targetLog = Math.log(1 + annualTwr) * (MONTHS / 12);
    const currentLog = raw.reduce((s, x) => s + Math.log(1 + x), 0);
    const adjust = (targetLog - currentLog) / MONTHS;
    return raw.map(x => Math.exp(Math.log(1 + x) + adjust) - 1);
  }

  // The pension's specified TWR — 4.5% since the owner's tweak of 29 Aug
  // (first cut ran at his original 6.5% and compounded the whole ledger to
  // nearly twice the aspiration).
  const MARKET = marketPath(0.045);

  /** An instrument's own monthly path: the market, leveraged by beta, plus its own story. */
  function instrumentPath(beta: number, annualAlpha: number, seed: number): number[] {
    const r = mulberry32(seed);
    const alpha = Math.log(1 + annualAlpha) / 12;
    return MARKET.map(m => Math.exp(Math.log(1 + m) * beta + alpha + (r() * 2 - 1) * 0.01) - 1);
  }

  // ── Instruments ──────────────────────────────────────────────────────────────
  // Real tickers carry approximations of their public decade (a demo must rhyme
  // with reality to be believable); the funds are invented. All GBP.

  interface Instrument {
    symbol: string; name: string; assetType: 'etf' | 'mutual_fund' | 'stock';
    startPrice: number; beta: number; alpha: number; seed: number;
    /** Share of each deployment this instrument takes, per account. */
    weight: number;
  }

  const ISA_INSTRUMENTS: Instrument[] = [
    { symbol: 'HLUK100', name: 'UK 100 Index Fund Acc', assetType: 'mutual_fund', startPrice: 1.82, beta: 0.85, alpha: -0.005, seed: 11, weight: 0.30 },
    { symbol: 'HLSP500', name: 'US 500 Index Fund Acc', assetType: 'mutual_fund', startPrice: 2.41, beta: 1.15, alpha: 0.045, seed: 12, weight: 0.40 },
    { symbol: 'AAPL', name: 'Apple Inc', assetType: 'stock', startPrice: 21.5, beta: 1.3, alpha: 0.09, seed: 13, weight: 0.06 },
    { symbol: 'GOOGL', name: 'Alphabet Inc', assetType: 'stock', startPrice: 31.0, beta: 1.25, alpha: 0.05, seed: 14, weight: 0.05 },
    { symbol: 'MSFT', name: 'Microsoft Corp', assetType: 'stock', startPrice: 44.0, beta: 1.2, alpha: 0.08, seed: 15, weight: 0.06 },
    { symbol: 'RR.L', name: 'Rolls-Royce Holdings', assetType: 'stock', startPrice: 7.4, beta: 1.6, alpha: 0.0, seed: 16, weight: 0.04 },
    { symbol: 'SHEL.L', name: 'Shell plc', assetType: 'stock', startPrice: 19.2, beta: 0.9, alpha: 0.01, seed: 17, weight: 0.05 },
    { symbol: 'RIO.L', name: 'Rio Tinto plc', assetType: 'stock', startPrice: 24.8, beta: 1.0, alpha: 0.02, seed: 18, weight: 0.04 },
  ];

  const PENSION_INSTRUMENTS: Instrument[] = [
    { symbol: 'PENGEQ', name: 'Global Equity Pension Fund', assetType: 'mutual_fund', startPrice: 3.12, beta: 1.05, alpha: 0.01, seed: 21, weight: 0.60 },
    { symbol: 'PENUKE', name: 'UK Equity Income Pension Fund', assetType: 'mutual_fund', startPrice: 2.05, beta: 0.9, alpha: -0.01, seed: 22, weight: 0.25 },
    { symbol: 'PENBND', name: 'Sterling Bond Pension Fund', assetType: 'mutual_fund', startPrice: 1.48, beta: 0.3, alpha: 0.0, seed: 23, weight: 0.15 },
  ];

  // ── The commitments, and what they cost over ten years ──────────────────────
  //
  // The owner, 29 Aug: the recurring report showed car finance and a coffee
  // shop, where a visitor should recognise their own life — "Netflix, Sky,
  // Council Tax, Amazon Prime, Paramount". Two things follow, and both are
  // about honesty as much as recognition:
  //
  //  * A SUBSCRIPTION HOLDS ITS PRICE. The detector qualifies a pattern on runs
  //    of identical amounts, because that is what tells a subscription from a
  //    supermarket — so a jittered Netflix is invisible to it, and rightly.
  //  * A PRICE THAT NEVER MOVES IS ALSO A LIE. Ten years of streaming is a
  //    decade of increases, so each carries a schedule, and the report's
  //    price-change line — dated, with the annual impact — has something true
  //    to say.
  //
  // Services that did not exist in 2016 START when they launched (Disney+ in
  // March 2020, Paramount+ in June 2022), which is why the schedules are keyed
  // to absolute months rather than offsets. Every figure is a plausible public
  // price, not a bill anybody actually paid.

  type PriceStep = readonly [from: number, price: number];

  /** The price in force in month `i`, or null before the first step. */
  const subscriptionPrice = (steps: readonly PriceStep[], i: number): number | null => {
    let price: number | null = null;
    for (const [from, step] of steps) if (i >= from) price = step;
    return price;
  };

  interface Subscription {
    day: number;
    payee: string;
    category: string;
    account: string;
    steps: readonly PriceStep[];
  }

  const SUBSCRIPTIONS: readonly Subscription[] = [
    // Household direct debits — the council, the water, the licence.
    {
      day: 1, payee: 'ELMBRIDGE BOROUGH COUNCIL', category: 'Council Tax', account: 'current',
      // Rises every April, as a council tax bill does.
      steps: [
        [0, 198.42], [mi(2017, 4), 207.33], [mi(2018, 4), 216.65], [mi(2019, 4), 226.40],
        [mi(2020, 4), 236.58], [mi(2021, 4), 247.23], [mi(2022, 4), 258.35], [mi(2023, 4), 269.98],
        [mi(2024, 4), 282.13], [mi(2025, 4), 294.82], [mi(2026, 4), 308.09],
      ],
    },
    {
      day: 5, payee: 'THAMES WATER', category: 'Water & Sewerage', account: 'current',
      steps: [
        [0, 42.16], [mi(2018, 4), 45.30], [mi(2020, 4), 48.75], [mi(2022, 4), 53.10],
        [mi(2024, 4), 61.40], [mi(2025, 4), 74.85],
      ],
    },
    {
      day: 2, payee: 'TV LICENCE MONTHLY', category: 'Telephone/Broadband/Sky/Tv Licence', account: 'current',
      steps: [
        [0, 12.13], [mi(2017, 4), 12.25], [mi(2018, 4), 12.54], [mi(2019, 4), 12.88],
        [mi(2020, 4), 13.13], [mi(2021, 4), 13.25], [mi(2024, 4), 14.13], [mi(2025, 4), 14.54],
      ],
    },
    // Connectivity.
    {
      day: 7, payee: 'SKY Q TV & BROADBAND', category: 'Telephone/Broadband/Sky/Tv Licence', account: 'current',
      steps: [
        [0, 62.00], [mi(2018, 6), 68.00], [mi(2020, 6), 74.00], [mi(2022, 6), 81.00],
        [mi(2024, 6), 89.00], [mi(2026, 6), 96.00],
      ],
    },
    {
      day: 9, payee: 'EE MOBILE', category: 'Mobile Phone', account: 'current',
      steps: [
        [0, 35.00], [mi(2019, 3), 40.00], [mi(2022, 3), 46.00], [mi(2024, 3), 52.00],
        [mi(2026, 3), 58.00],
      ],
    },
    // Streaming — the recognisable heart of the report, each starting when it
    // actually launched in the UK and rising the way it actually rose.
    {
      day: 13, payee: 'NETFLIX.COM', category: 'Subscriptions', account: 'amex',
      steps: [
        [0, 7.49], [mi(2019, 6), 8.99], [mi(2021, 4), 9.99], [mi(2023, 3), 10.99],
        [mi(2025, 2), 12.99],
      ],
    },
    {
      day: 14, payee: 'SPOTIFY UK', category: 'Subscriptions', account: 'amex',
      steps: [[0, 9.99], [mi(2023, 4), 10.99], [mi(2024, 5), 11.99]],
    },
    {
      day: 16, payee: 'AMAZON PRIME MEMBERSHIP', category: 'Subscriptions', account: 'amex',
      steps: [[0, 7.99], [mi(2022, 9), 8.99]],
    },
    {
      day: 17, payee: 'DISNEY PLUS', category: 'Subscriptions', account: 'amex',
      steps: [[mi(2020, 4), 5.99], [mi(2021, 2), 7.99], [mi(2023, 11), 8.99], [mi(2025, 10), 10.99]],
    },
    {
      day: 18, payee: 'PARAMOUNT PLUS', category: 'Subscriptions', account: 'amex',
      steps: [[mi(2022, 7), 6.99], [mi(2024, 8), 7.99]],
    },
    {
      day: 19, payee: 'APPLE.COM/BILL ICLOUD', category: 'Subscriptions', account: 'amex',
      steps: [[0, 2.49], [mi(2021, 5), 6.99], [mi(2023, 11), 8.99]],
    },
    // The rest of a life.
    {
      day: 15, payee: 'DAVID LLOYD CLUBS', category: 'Subscriptions', account: 'current',
      steps: [
        [0, 85.00], [mi(2018, 9), 95.00], [mi(2021, 9), 110.00], [mi(2023, 9), 128.00],
        [mi(2025, 9), 145.00],
      ],
    },
    {
      day: 11, payee: 'AVIVA HOME INSURANCE', category: 'Insurance', account: 'current',
      // Renews each September, as an annual policy paid monthly does.
      steps: [
        [0, 41.20], [mi(2018, 9), 44.60], [mi(2020, 9), 49.80], [mi(2022, 9), 58.40],
        [mi(2024, 9), 68.90], [mi(2025, 9), 74.20],
      ],
    },
    {
      day: 12, payee: 'ADMIRAL MULTICAR', category: 'Insurance-V', account: 'current',
      steps: [
        [0, 88.50], [mi(2018, 3), 94.20], [mi(2020, 3), 102.60], [mi(2022, 3), 121.40],
        [mi(2024, 3), 148.30], [mi(2026, 3), 162.75],
      ],
    },
    {
      day: 22, payee: 'CANCER RESEARCH UK', category: 'Gifts', account: 'current',
      steps: [[0, 20.00], [mi(2021, 1), 25.00], [mi(2024, 1), 30.00]],
    },
  ];

  // ── The ledger being built ───────────────────────────────────────────────────

  interface Txn {
    id: string; account: string; date: string; description: string;
    amount: number; type: 'income' | 'expense' | 'transfer'; category: string | null;
    needsReview?: boolean; uncleared?: boolean;
  }
  const txns: Txn[] = [];
  const transferPairs: Array<{ out: Txn; into: Txn }> = [];

  const add = (account: string, date: string, description: string, amount: number,
    category: string | null, extra?: Partial<Txn>): Txn => {
    const t: Txn = {
      id: options.newId(), account, date, description, amount: pounds(amount),
      type: amount >= 0 ? 'income' : 'expense', category, ...extra,
    };
    txns.push(t);
    return t;
  };
  const addTransfer = (fromA: string, toA: string, date: string, desc: string, amount: number): void => {
    const out = add(fromA, date, desc, -amount, 'CAT:Transfer Out');
    const into = add(toA, date, desc, amount, 'CAT:Transfer In');
    out.type = 'transfer'; into.type = 'transfer';
    transferPairs.push({ out, into });
  };

  // Category references are by name at build time ('CAT:<name>'), resolved to
  // ids at insert time — the dry run never needs a database.

  // ── Accounts ─────────────────────────────────────────────────────────────────

  interface AccountSeed {
    key: string; name: string; type: string; initial: number; institution: string;
    linked?: boolean;
  }
  const ACCOUNTS: AccountSeed[] = [
    { key: 'current', name: 'Premier Current Account', type: 'checking', initial: 4200, institution: 'HSBC', linked: true },
    { key: 'saver', name: 'Instant Access Saver', type: 'savings', initial: 50000, institution: 'Marcus by Goldman Sachs' },
    { key: 'amex', name: 'Platinum Cashback Card', type: 'credit', initial: 0, institution: 'American Express', linked: true },
    { key: 'visa', name: 'Rewards Visa', type: 'credit', initial: 0, institution: 'Barclaycard', linked: true },
    { key: 'pension', name: 'Personal Pension — SIPP', type: 'investment', initial: 110000, institution: 'Scottish Widows' },
    { key: 'isa', name: 'Stocks & Shares ISA', type: 'investment', initial: 83000, institution: 'Hargreaves Lansdown' },
    { key: 'house', name: 'Home — 14 Orchard Lane', type: 'asset', initial: 450000, institution: 'Property' },
    { key: 'mortgage', name: 'Mortgage — 14 Orchard Lane', type: 'mortgage', initial: -195000, institution: 'Nationwide' },
  ];

  // ── The engine ───────────────────────────────────────────────────────────────

  // Mortgage: £195k at 3%/yr; the payment is solved so ten years of amortisation
  // leaves ~£50k outstanding (the owner's spec) — £1,525/mo does it.
  const MORTGAGE_RATE_M = 0.03 / 12;
  const MORTGAGE_PAYMENT = 1525;

  // School fees per TERM, for two children, one school year per entry — the
  // window's first entry is 2016/17. Rising about 5.5% a year, which is what
  // they have done. Three terms a year: September, January, April.
  const SCHOOL_FEES_PER_TERM = [
    8500, 8950, 9450, 9950, 10500, 11100, 11700, 12400, 13150, 13950, 14800,
  ] as const;

  // Car lease eras — every three years, the payment the owner named.
  const LEASES = [
    { until: 36, amount: 500, payee: 'BMW FINANCIAL SERVICES' },
    { until: 72, amount: 850, payee: 'AUDI FINANCE' },
    { until: 108, amount: 1150, payee: 'MERCEDES-BENZ FINANCE UK' },
    { until: 999, amount: 1500, payee: 'PORSCHE FINANCIAL SERVICES' },
  ];

  // Saver: opening £50k → ~£100k. Interest follows the decade's UK rates; the
  // flat monthly top-up is CALIBRATED below to land the target.
  const SAVER_RATE_M = (i: number): number =>
    (i < 48 ? 0.008 : i < 66 ? 0.004 : i < 78 ? 0.025 : 0.042) / 12;

  function calibrateSaverTopUp(): number {
    const target = 100000;
    let lo = 0; let hi = 800;
    for (let iter = 0; iter < 40; iter += 1) {
      const t = (lo + hi) / 2;
      let bal = 50000;
      for (let i = 0; i < MONTHS; i += 1) bal = bal * (1 + SAVER_RATE_M(i)) + t;
      if (bal > target) hi = t; else lo = t;
    }
    return Math.round(((lo + hi) / 2) / 5) * 5; // a standing order is a round number
  }
  const SAVER_TOPUP = calibrateSaverTopUp();

  // Holdings state, per investment account.
  interface Holding {
    inst: Instrument; qty: number; cost: number; path: number[];
    buys: Array<{ date: string; qty: number; price: number; total: number }>;
  }
  const mkHoldings = (list: Instrument[]): Holding[] =>
    list.map(inst => ({ inst, qty: 0, cost: 0, path: instrumentPath(inst.beta, inst.alpha, inst.seed), buys: [] }));
  const priceAt = (h: Holding, i: number): number => {
    let p = h.inst.startPrice;
    for (let k = 0; k <= i; k += 1) p *= 1 + h.path[k];
    return Math.round(p * 10000) / 10000;
  };

  const isaHoldings = mkHoldings(ISA_INSTRUMENTS);
  const pensionHoldings = mkHoldings(PENSION_INSTRUMENTS);

  /** Deploy `cash` across an account's instruments at month i's prices. */
  function buy(holdings: Holding[], accountKey: string, i: number, cash: number, day: number): number {
    let spent = 0;
    for (const h of holdings) {
      const slice = pounds(cash * h.inst.weight);
      if (slice < 50) continue;
      const price = priceAt(h, i);
      const qty = Math.round((slice / price) * 10000) / 10000;
      const total = pounds(qty * price);
      h.qty += qty; h.cost += total; spent += total;
      h.buys.push({ date: monthDate(i, day), qty, price, total });
    }
    return pounds(spent);
  }

  // ── HOW AN INVESTMENT ACCOUNT IS VALUED, AND THE TRAP IT SETS ────────────────
  //
  // The app splits the job in two (services/investments/investmentValuation):
  //
  //   what the surfaces show = ledger balance + Σ(units × price − pooled cost)
  //                            └ money in/out ┘  └ the unrealised gain ────┘
  //
  // So an investment account's REGISTER carries contributions AT COST, and the
  // holdings plus their price series carry the gain. Writing "Market Value
  // Update" rows into such an account as well counts that gain TWICE — measured
  // on the first seed of this ledger: the app showed £2,036,616 where the
  // balances summed to £1,720,293, and the £316,323.78 difference was exactly
  // Σ(market value − cost basis). The app was right; the data was wrong.
  //
  // Hence: NO revaluation rows for accounts that have holdings. The house keeps
  // its own — a property has no holdings, so there the register IS the only
  // source of its value, and the same arithmetic reads it correctly.
  //
  // The trade history goes to investment_events (what the valuation walks to
  // know what was held WHEN) as well as investment_transactions (the older
  // table the Investments screens read). Without events, a position is treated
  // as held in full since its purchase date, which would lift the early years
  // of the net-worth curve into a shape nobody lived.
  interface InvestState { cash: number; holdings: Holding[]; value: number }
  const isaState: InvestState = { cash: 0, holdings: isaHoldings, value: 0 };
  const pensionState: InvestState = { cash: 0, holdings: pensionHoldings, value: 0 };

  const holdingsValue = (hs: Holding[], i: number): number =>
    pounds(hs.reduce((s, h) => s + h.qty * priceAt(h, i), 0));

  // Opening deployment: the opening balances are already-invested portfolios.
  {
    // "before the window": buy at month-0 prices, cost basis = opening value.
    buy(isaHoldings, 'isa', 0, 83000 * 0.97, 1);
    isaState.cash = pounds(83000 - isaHoldings.reduce((s, h) => s + h.cost, 0));
    buy(pensionHoldings, 'pension', 0, 110000 * 0.98, 1);
    pensionState.cash = pounds(110000 - pensionHoldings.reduce((s, h) => s + h.cost, 0));
    isaState.value = pounds(isaState.cash + holdingsValue(isaHoldings, 0));
    pensionState.value = pounds(pensionState.cash + holdingsValue(pensionHoldings, 0));
  }

  // House path: the decade's shape (steady, a 2020 pause, a 2021-22 surge),
  // normalised to land £1.0m from £600k.
  const HOUSE_PATH = ((): number[] => {
    const raw: number[] = [];
    for (let i = 0; i < MONTHS; i += 1) {
      const yearish = i / 12;
      raw.push(yearish < 3.5 ? 0.004 : yearish < 4.6 ? 0.0 : yearish < 6.2 ? 0.008 : 0.0028);
    }
    const targetLog = Math.log(690000 / 450000);
    const currentLog = raw.reduce((s, x) => s + Math.log(1 + x), 0);
    const adjust = (targetLog - currentLog) / MONTHS;
    return raw.map(x => Math.exp(Math.log(1 + x) + adjust) - 1);
  })();

  // ── Simulate the ten years ───────────────────────────────────────────────────

  let mortgageBal = -195000;
  let houseVal = 450000;
  let saverBal = 50000;
  let currentBal = 4200;
  let amexOwed = 0;   // this month's spending, paid next month
  let visaOwed = 0;
  const yearly: Array<Record<string, number>> = [];
  /** Every month's net worth — what the chart actually draws. */
  const monthlyNetWorth: Array<{ date: string; value: number }> = [];

  // The last weeks stay unfinished on purpose — the Reconciliation and To
  // Review screenshots need work to show.
  // Three weeks uncleared; reconciled to the end of the month before last
  // (day 0 of last month is the last day of the one before it).
  const CLEARED_UP_TO = daysFromToday(-22);
  const RECONCILED_UP_TO = new Date(Date.UTC(
    Number(TODAY.slice(0, 4)), Number(TODAY.slice(5, 7)) - 2, 0, 12,
  )).toISOString().slice(0, 10);

  for (let i = 0; i < MONTHS; i += 1) {
    const { y, m } = ym(i);
    const isCurrentMonth = i === MONTHS - 1;

    // Salary: £12,000 → £20,000 net/month, stepping each April.
    const aprils = Math.floor((i + (START.m - 4 + 12) % 12) / 12);
    const salary = pounds(12000 + (20000 - 12000) * (aprils / 10));
    // Paid on the 1st, ahead of the month's standing orders and bills. It was
    // dated the 25th, after all of them, and the account that produced read
    // five figures overdrawn for most of every month of ten years (measured
    // 1 Dec 2026: below zero in 118 months of 124). Nothing else moved: the
    // month's totals, and so every month-end balance, are what they were.
    add('current', monthDate(i, 1), 'MERIDIAN CAPITAL LLP — SALARY', salary, 'CAT:Net Pay');
    currentBal += salary;

    // Pension: the £2,000 in, then HMRC's £400 — an Account Adjustment, exactly
    // as the owner records his own (value arrived, nothing was earned or spent).
    addTransfer('current', 'pension', monthDate(i, 1), 'STANDING ORDER — SIPP CONTRIBUTION', 2000);
    currentBal -= 2000; pensionState.cash += 2000;
    add('pension', monthDate(i, 3), 'HMRC TAX RELIEF AT SOURCE', 400, 'CAT:Account Adjustment');
    pensionState.cash += 400;

    // ISA: the tax year's full allowance, monthly — £15,240/yr until April
    // 2017, £20,000/yr since (raised at Budget 2017, frozen ever after).
    const isaAllowance = (y < 2017 || (y === 2017 && m < 4)) ? 15240 : 20000;
    const isaIn = pounds(isaAllowance / 12);
    addTransfer('current', 'isa', monthDate(i, 2), 'STANDING ORDER — HL ISA', isaIn);
    currentBal -= isaIn; isaState.cash += isaIn;

    // Saver top-up (calibrated) and monthly interest.
    addTransfer('current', 'saver', monthDate(i, 4), 'STANDING ORDER — INSTANT SAVER', SAVER_TOPUP);
    currentBal -= SAVER_TOPUP;
    const interest = pounds(saverBal * SAVER_RATE_M(i));
    saverBal = pounds(saverBal * (1 + SAVER_RATE_M(i)) + SAVER_TOPUP);
    if (interest > 0) add('saver', monthDate(i, 28), 'INTEREST PAID', interest, 'CAT:Bank Interest');

    // Mortgage: interest charged inside the account, payment transferred in.
    const mInterest = pounds(-mortgageBal * MORTGAGE_RATE_M);
    add('mortgage', monthDate(i, 5), 'INTEREST CHARGED', -mInterest, 'CAT:Loan Interest Paid');
    addTransfer('current', 'mortgage', monthDate(i, 6), 'MORTGAGE PAYMENT — NATIONWIDE', MORTGAGE_PAYMENT);
    mortgageBal = pounds(mortgageBal - mInterest + MORTGAGE_PAYMENT);
    currentBal -= MORTGAGE_PAYMENT;

    // The car of the era.
    const lease = LEASES.find(l => i < l.until) ?? LEASES[3];
    add('current', monthDate(i, 8), lease.payee, -lease.amount, 'CAT:Financing & Leasing Charges');
    currentBal -= lease.amount;

    // House: quarterly revaluation.
    const growth = pounds(houseVal * HOUSE_PATH[i]);
    houseVal = pounds(houseVal + growth);
    if (m % 3 === 0) {
      const quarter = pounds(houseVal - 450000 - txns
        .filter(t => t.account === 'house')
        .reduce((s, t) => s + t.amount, 0));
      const reval = add('house', monthDate(i, 15), 'PROPERTY VALUE UPDATE — LOCAL SOLD PRICES', quarter, 'CAT:Market Value Change');
      reval.type = quarter >= 0 ? 'income' : 'expense';
    }

    // Investment accounts: quarterly deployment of accumulated cash, monthly
    // valuation row derived from the identity (see InvestState).
    for (const [key, st] of [['isa', isaState], ['pension', pensionState]] as const) {
      if (m % 3 === 1 && i > 0 && st.cash > 5000) {
        const spent = buy(st.holdings, key, i, st.cash - 500, 10);
        st.cash = pounds(st.cash - spent);
      }
      // No revaluation row: the holdings carry the gain — see the note above.
      // st.value is tracked as the VALUED figure (cash + market value), which
      // is what the app will show, so the dry run reports what the screenshots
      // will say rather than the at-cost ledger underneath it.
      st.value = pounds(st.cash + holdingsValue(st.holdings, i));
    }

    // ── Bills and life, era-scaled ─────────────────────────────────────────────
    const scale = lerp(1, 1.9, i);            // prices roughly double over the decade
    const post = (day: number, payee: string, amount: number, catName: string, acct: string): void => {
      const amt = -amount;
      add(acct, monthDate(i, day), payee, amt, `CAT:${catName}`);
      if (acct === 'current') currentBal += amt;
      else if (acct === 'amex') amexOwed -= amt;
      else visaOwed -= amt;
    };
    /** Genuinely variable spending: a shop, a tank of fuel, a restaurant. */
    const bill = (day: number, payee: string, base: number, catName: string, acct = 'current'): void =>
      post(day, payee, jitter(base * scale, 0.06), catName, acct);
    /** A commitment at its exact price — see the note by SUBSCRIPTIONS. */
    const fixedBill = (day: number, payee: string, price: number, catName: string, acct = 'current'): void =>
      post(day, payee, price, catName, acct);

    // ── The commitments everybody recognises ───────────────────────────────────
    // Each holds its price TO THE PENNY and steps on a plausible date, because
    // that is both how a subscription behaves and what the detector reads: it
    // qualifies a pattern on runs of identical amounts, which is how it tells a
    // subscription from a supermarket (utils/recurringDetection). Jittering
    // these — as the first cut did — produced a recurring report showing car
    // finance and nothing else, because Netflix never charged the same figure
    // twice. Stepping prices also feed the detector's most useful output: the
    // price CHANGE, dated, with its annual impact.
    for (const s of SUBSCRIPTIONS) {
      const price = subscriptionPrice(s.steps, i);
      if (price === null) continue;   // the service did not exist yet
      fixedBill(s.day, s.payee, price, s.category, s.account);
    }

    // Energy is the honest exception: it genuinely varies by season, and spiked
    // through 2022. Left variable on purpose — a utility that wanders is what
    // the report's Confirm button exists for.
    {
      const { m: month } = ym(i);
      // Cheapest in July, dearest in January; the 2021-23 crisis on top. Posted
      // through `post` rather than `bill` deliberately: `bill` applies the
      // decade's price scale, and this figure already carries its own drift —
      // stacking the two put a £649 energy bill in the ledger.
      const winter = 1 + 0.42 * Math.cos(((month - 1) / 12) * 2 * Math.PI);
      const crisis = i >= mi(2021, 10) && i <= mi(2023, 6) ? 1.75 : 1;
      post(3, 'OCTOPUS ENERGY', jitter(lerp(120, 185, i) * winter * crisis, 0.05),
        'Gas & Electricity', 'current');
    }

    // School fees, three terms a year — the owner's own suggestion (29 Aug)
    // when he caught £53k of clothing: at this income the money goes on the
    // children, not on coats. Two at a Surrey prep, billed each September,
    // January and April, rising the way school fees actually rise. The window
    // opens in September, so the school year IS the twelve months from each
    // year's month 0, and a term is month 0, 4 or 7 within it.
    {
      const termInYear = i % 12;
      if (termInYear === 0 || termInYear === 4 || termInYear === 7) {
        const fee = SCHOOL_FEES_PER_TERM[Math.min(Math.floor(i / 12), SCHOOL_FEES_PER_TERM.length - 1)];
        post(6, 'OAKFIELD PREP SCHOOL — FEES', fee, 'Nursery / Schooling', 'current');
      }
    }

    // Cards: the day-to-day, always on plastic (owner's spec).
    bill(dayNear(4), 'SHELL WEYBRIDGE', 55, 'Fuel Costs', 'amex');
    bill(dayNear(18), 'BP CONNECT COBHAM', 52, 'Fuel Costs', 'amex');
    for (const day of [3, 8, 13, 19, 24]) {
      bill(dayNear(day), rand() < 0.5 ? 'WAITROSE & PARTNERS' : 'M&S SIMPLY FOOD', 68, 'Food Shopping', 'visa');
    }
    for (const day of [6, 12, 21]) {
      bill(dayNear(day), ['THE IVY COBHAM', 'CÔTE BRASSERIE', 'PIZZA EXPRESS', 'THE WHITE HART'][Math.floor(rand() * 4)], 48, 'Dining Out', 'amex');
    }
    for (const day of [2, 9, 16, 23]) {
      bill(dayNear(day), rand() < 0.6 ? 'CAFFÈ NERO' : 'GAIL\'S BAKERY', 4.4, 'Coffee Shops', 'amex');
    }
    bill(dayNear(17), 'DELIVEROO', 18, 'Takeaways', 'visa');
    bill(dayNear(20), 'AMAZON.CO.UK', 24, 'Other/Misc-H', 'visa');
    bill(dayNear(22), 'JOHN LEWIS & PARTNERS', 45, 'Furnishings', 'visa');

    // Seasonal: December gifts, summer holiday, February ski trip most years.
    if (m === 12) bill(dayNear(10), 'JOHN LEWIS & PARTNERS', 260, 'Gifts', 'visa');
    // The family's year away — raised on the owner's instruction of 29 Aug
    // ("increase the holiday spending"), and rising with everything else,
    // because `bill` carries the decade's price scale. Booked where a family
    // books it: flights in the spring, the hotel in the summer, half-terms in
    // February and October, and a long-haul Christmas every third year.
    if (m === 2) bill(dayNear(12), 'CRYSTAL SKI HOLIDAYS', 3400, 'Family Holidays', 'amex');
    if (m === 5) bill(dayNear(6), 'BRITISH AIRWAYS', 2600, 'Family Holidays', 'amex');
    if (m === 7) {
      bill(dayNear(8), 'MARRIOTT RESORTS', 4200, 'Family Holidays', 'amex');
      bill(dayNear(14), 'HERTZ ITALIA', 620, 'Family Holidays', 'amex');
    }
    if (m === 10) bill(dayNear(20), 'CENTER PARCS LONGLEAT', 1750, 'Family Holidays', 'visa');
    if (m === 12 && y % 3 === 0) bill(dayNear(2), 'EMIRATES', 6800, 'Family Holidays', 'amex');
    // The residual spender: whatever the month's committed flows leave behind
    // beyond a modest cushion goes on living (the owner's instruction) — split
    // across the categories a card statement actually carries.
    {
      // Spend the month's surplus down to a believable cushion — the owner's
      // instruction was to work the lifestyle out as the residual and see
      // where it lands. The categories are what a comfortable card statement
      // actually carries; weights jitter so no two months match.
      const cushion = 6000 + (currentBal - 6000) * 0.06; // drift gently toward ~£6k
      let left = pounds(currentBal - amexOwed - visaOwed - cushion);
      if (left > 400) {
        // Each outlet has a MONTHLY CEILING, because a residual that simply
        // divides what is left produces the figure the owner caught on 29 Aug:
        // £53,494 a year on clothing, which nobody spends. Clothing also
        // appeared TWICE in the old list — two shops, one category, a third of
        // the surplus between them. The ceilings are what a household at this
        // income plausibly spends on each thing, in 2016 money; `scale` carries
        // them through the decade. Anything still left when every ceiling is
        // full simply stays in the current account, which is what actually
        // happens to money nobody has a plan for.
        const chunks: Array<{ payee: string; category: string; account: string; ceiling: number }> = [
          { payee: 'SELFRIDGES & CO', category: 'Clothing', account: 'amex', ceiling: 340 },
          { payee: 'MOLLY MAID SURREY', category: 'Cleaning Costs', account: 'current', ceiling: 320 },
          { payee: 'CENTRE COURT GARDEN CO', category: 'Maintenance, Repairs & Gardening', account: 'visa', ceiling: 400 },
          { payee: 'SECRET ESCAPES', category: 'Family Holidays', account: 'amex', ceiling: 180 },
          { payee: 'PC RICHARDSON INTERIORS', category: 'Furnishings', account: 'visa', ceiling: 300 },
          { payee: 'THE PETERSHAM RICHMOND', category: 'Dining Out', account: 'amex', ceiling: 260 },
          { payee: 'APPLE STORE REGENT ST', category: 'Other/Misc-P', account: 'visa', ceiling: 220 },
          { payee: 'SURREY SPORTS CLUB — KIDS', category: 'Days Out', account: 'current', ceiling: 260 },
          { payee: 'WATCHES OF SWITZERLAND', category: 'Gifts', account: 'amex', ceiling: 190 },
          { payee: 'BUPA DENTAL CARE', category: 'Dental', account: 'current', ceiling: 130 },
          { payee: 'HALFORDS AUTOCENTRE', category: 'Servicing, Maintenance & Repairs', account: 'visa', ceiling: 170 },
        ];
        for (const chunk of chunks) {
          if (left < 120) break;
          const ceiling = chunk.ceiling * scale;
          const amt = pounds(Math.min(left * 0.9, jitter(ceiling, 0.28)));
          if (amt < 40) continue;
          bill(dayNear(15), chunk.payee, amt / scale, chunk.category, chunk.account);
          left = pounds(left - amt);
        }
      }
    }

    // Card statements: last month's balance paid in full, always (the spec).
    if (amexOwed > 0 && !isCurrentMonth) {
      addTransfer('current', 'amex', monthDate(i, 24), 'AMEX PAYMENT RECEIVED — THANK YOU', pounds(amexOwed));
      currentBal -= amexOwed; amexOwed = 0;
    }
    if (visaOwed > 0 && !isCurrentMonth) {
      addTransfer('current', 'visa', monthDate(i, 26), 'BARCLAYCARD PAYMENT — THANK YOU', pounds(visaOwed));
      currentBal -= visaOwed; visaOwed = 0;
    }

    {
      const netWorthNow = houseVal + mortgageBal + pensionState.value
        + isaState.value + saverBal + currentBal - amexOwed - visaOwed;
      monthlyNetWorth.push({ date: monthDate(i, 28), value: pounds(netWorthNow) });
    }

    if (m === 12 || isCurrentMonth) {
      const netWorth = houseVal + mortgageBal + pensionState.value
        + isaState.value + saverBal + currentBal - amexOwed - visaOwed;
      yearly.push({
        year: y,
        house: houseVal, mortgage: mortgageBal, pension: pensionState.value,
        isa: isaState.value, saver: saverBal, current: pounds(currentBal),
        netWorth: pounds(netWorth),
      });
    }
  }

  // ── The unfinished edges (the whole point of two of the screenshots) ─────────

  // Recent card arrivals still awaiting review, feed-style.
  const REVIEW_ROWS: Array<[string, number, string, number]> = [
    ['amex', -3, 'PRET A MANGER 441', -6.4],
    ['amex', -2, 'SHELL WEYBRIDGE', -58.2],
    ['visa', -2, 'WAITROSE & PARTNERS 220', -84.15],
    ['current', -1, 'FPS CREDIT R HARRIS', 120.0],
    ['visa', -1, 'AMAZON.CO.UK MKTP', -31.99],
    ['amex', -1, 'TFL TRAVEL CHARGE', -8.4],
  ];
  for (const [acct, daysAgo, desc, amt] of REVIEW_ROWS) {
    add(acct, daysFromToday(daysAgo), desc, amt, null, { needsReview: true, uncleared: true });
  }

  let leftOut = 0;

  // ── Nothing from the future ──────────────────────────────────────────────────
  // The engine above writes each month whole, the current one included. A ledger
  // seeded mid-month would otherwise hold a salary dated the 25th and shopping
  // dated next week. Drop what has not happened yet — both legs of a transfer
  // together — BEFORE anything is reported or written. Every balance below is
  // summed from `txns`, so the registers and their balances still agree to the
  // penny.
  //
  // A PURCHASE THAT HAS NOT HAPPENED GOES TOO. The quarter's cash is invested in
  // its first month, a few days in, so a ledger built in the first nine days of
  // January, April, July or October holds a purchase dated next week. This used
  // to refuse to build on those days. That was right for the seeder, which runs
  // on a day somebody chooses, and wrong for the public demo, which is built on
  // whatever day a visitor arrives: it would have opened empty on forty days of
  // every year, the first of them 1 January 2027 (measured, 1 Dec 2026). A
  // purchase writes no register row (the account is kept at cost), so dropping
  // one leaves the money where it was, waiting in the account, which is where
  // it is on that day.
  {
    const before = txns.length;
    const kept = txns.filter(t => t.date <= TODAY);
    txns.length = 0;
    txns.push(...kept);
    const pairs = transferPairs.filter(pair => pair.out.date <= TODAY && pair.into.date <= TODAY);
    transferPairs.length = 0;
    transferPairs.push(...pairs);
    for (const h of [...isaHoldings, ...pensionHoldings]) {
      const made = h.buys.filter(b => b.date <= TODAY);
      for (const b of h.buys) {
        if (b.date <= TODAY) continue;
        h.qty -= b.qty;
        h.cost -= b.total;
      }
      h.buys.length = 0;
      h.buys.push(...made);
    }
    leftOut = before - txns.length;
  }

  return {
    today: TODAY,
    months: MONTHS,
    accounts: ACCOUNTS,
    transactions: txns,
    transferPairs,
    isaHoldings,
    pensionHoldings,
    priceAt,
    monthDate,
    daysFromToday,
    pounds,
    /** The same stream the ledger was drawn from, for a caller that needs a few more. */
    rand,
    yearly,
    monthlyNetWorth,
    saverTopUp: SAVER_TOPUP,
    clearedUpTo: CLEARED_UP_TO,
    reconciledUpTo: RECONCILED_UP_TO,
    /** Rows the engine wrote for the current month that have not happened yet. */
    leftOut,
  };
}
