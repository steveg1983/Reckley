import { describe, it, expect } from 'vitest';
import {
  descriptionSimilarity,
  findStatementDuplicates,
  possibleDuplicateSentence,
  readFitId,
  wordingAffinity,
  type HeldTransactionRow,
  type IncomingStatementRow
} from './statementDuplicates';

const ACCOUNT = 'current-account';
const OTHER_ACCOUNT = 'savings';

const held = (overrides: Partial<HeldTransactionRow> & Pick<HeldTransactionRow, 'id' | 'amount'>): HeldTransactionRow => ({
  accountId: ACCOUNT,
  date: '2027-02-07',
  description: '',
  ...overrides
});

const incoming = (
  overrides: Partial<IncomingStatementRow> & Pick<IncomingStatementRow, 'amount'>
): IncomingStatementRow => ({
  date: '2027-02-07',
  description: '',
  fitId: null,
  ...overrides
});

/**
 * The five shapes a re-imported statement produced in production, with invented
 * names and figures. Every row is the same transaction on both sides, and not
 * one has the same description twice: three were truncated by whatever imported
 * them, one is written by a different system entirely, and one was renamed by
 * hand to something the user would recognise later.
 */
const PAIR_SHAPES = [
  {
    heldDescription: 'Sweep Transfer from account 5566',
    fileDescription: 'Sweep Transfer from account 55667788',
    amount: 9876.54
  },
  {
    heldDescription: 'Direct Debit - STREAMCO',
    fileDescription: 'Direct Debit - STREAMCO  00110022330044',
    amount: -63.2
  },
  {
    heldDescription: 'SAMPLE PERSON A',
    fileDescription: 'Standing Order to MISS A SAMPLE - A SAMPLE',
    amount: -2500
  },
  {
    heldDescription: 'Nadia',
    fileDescription: 'Immediate Faster Payment (Online) to B EXAMPLE 07-FEB-2027',
    amount: -410
  },
  {
    heldDescription: 'Direct Debit - TELCO LTD  447',
    fileDescription: 'Direct Debit - TELCO LTD  447221900-00007',
    amount: -77.45
  }
];

describe('readFitId', () => {
  it('reads the id the OFX importer writes, and only a whole one', () => {
    expect(readFitId('FITID: 2026060401\nCheck #: 1234')).toBe('2026060401');
    expect(readFitId('Ref: 99\nFITID: ABC-123')).toBe('ABC-123');
    // Anchored: a longer id must not answer to a shorter query, or every
    // transaction in a bank's sequential range would match its neighbours.
    expect(readFitId('FITID: 12345')).not.toBe('1234');
    expect(readFitId('paid the FITID: 7 invoice')).toBeNull();
    expect(readFitId(undefined)).toBeNull();
    expect(readFitId('')).toBeNull();
  });
});

describe('findStatementDuplicates', () => {
  it('sees through truncated and user-edited descriptions', () => {
    // THE BUG. Every one of these was imported a second time because the only
    // test was "does the held row's notes contain this FITID", and rows that
    // came from anywhere but this importer carry no FITID at all.
    const heldRows = PAIR_SHAPES.map((pair, index) =>
      held({ id: `held-${index}`, amount: pair.amount, description: pair.heldDescription, cleared: true })
    );
    const fileRows = PAIR_SHAPES.map((pair, index) =>
      incoming({ amount: pair.amount, description: pair.fileDescription, fitId: `fit-${index}` })
    );

    const result = findStatementDuplicates(fileRows, heldRows, ACCOUNT);

    expect(result.certain).toHaveLength(0);
    // Same day, same pence: already in this account, whatever the words.
    expect(result.possible).toHaveLength(0);
    expect(result.close.map(match => match.incomingIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(result.close.map(match => match.heldId)).toEqual([
      'held-0', 'held-1', 'held-2', 'held-3', 'held-4'
    ]);
  });

  it('matches a payee the user renamed, which shares not one word with the bank\'s wording', () => {
    // "Nadia" vs "Immediate Faster Payment (Online) to B EXAMPLE": nothing
    // in common. Any rule that required the descriptions to agree — or merely
    // to be similar — would have missed this and doubled the payment.
    expect(descriptionSimilarity('Nadia', 'Immediate Faster Payment (Online) to B EXAMPLE 07-FEB-2027')).toBe(0);

    const result = findStatementDuplicates(
      [incoming({ amount: -410, description: 'Immediate Faster Payment (Online) to B EXAMPLE 07-FEB-2027', fitId: 'fit-1' })],
      [held({ id: 'renamed', amount: -410, description: 'Nadia', cleared: true })],
      ACCOUNT
    );

    expect(result.close).toHaveLength(1);
    expect(result.close[0].heldDescription).toBe('Nadia');
    expect(result.close[0].descriptionSimilarity).toBe(0);
    expect(result.close[0].wordingAffinity).toBe(0);
    expect(result.close[0].heldCleared).toBe(true);
  });

  it('flags only as many rows as the register could actually account for', () => {
    // Two £20 cash withdrawals on one day is a real thing. The register holds
    // ONE; the file carries TWO. Exactly one is a duplicate, and dropping both
    // would lose real spending.
    const result = findStatementDuplicates(
      [
        incoming({ amount: -20, description: 'CASH ATM HIGH ST', fitId: 'fit-1' }),
        incoming({ amount: -20, description: 'CASH ATM HIGH ST', fitId: 'fit-2' })
      ],
      [held({ id: 'withdrawal', amount: -20, description: 'Cash' })],
      ACCOUNT
    );

    expect(result.close).toHaveLength(1);
    expect(result.close[0].incomingIndex).toBe(0);
  });

  it('never pairs a row with a transaction in a different account', () => {
    const result = findStatementDuplicates(
      [incoming({ amount: -77.45, description: 'Direct Debit - TELCO LTD  447221900-00007', fitId: 'fit-1' })],
      [held({ id: 'elsewhere', accountId: OTHER_ACCOUNT, amount: -77.45, description: 'Direct Debit - TELCO LTD  447' })],
      ACCOUNT
    );

    expect(result.close).toHaveLength(0);
    expect(result.possible).toHaveLength(0);
  });

  it('compares amounts as exact pence, not as floats', () => {
    // 0.1 + 0.2 is 0.30000000000000004: `===` says these are different
    // transactions, Decimal says they are the same 30p.
    const same = findStatementDuplicates(
      [incoming({ amount: -(0.1 + 0.2), description: 'Card fee', fitId: 'fit-1' })],
      [held({ id: 'fee', amount: -0.3, description: 'Fee' })],
      ACCOUNT
    );
    expect(same.close).toHaveLength(1);

    // And a penny apart is a different transaction, however close it looks.
    const apart = findStatementDuplicates(
      [incoming({ amount: -77.46, description: 'Direct Debit - TELCO LTD  447221900-00007', fitId: 'fit-1' })],
      [held({ id: 'telco', amount: -77.45, description: 'Direct Debit - TELCO LTD  447' })],
      ACCOUNT
    );
    expect(apart.close).toHaveLength(0);
  });

  it('offers a three-day settlement gap as possible, and stops at four', () => {
    const fileRow = incoming({ date: '2027-02-07', amount: -63.2, description: 'Direct Debit - STREAMCO  00110022330044', fitId: 'fit-1' });

    const withinWindow = findStatementDuplicates(
      [fileRow],
      [held({ id: 'streamco', date: '2027-02-10', amount: -63.2, description: 'Direct Debit - STREAMCO' })],
      ACCOUNT
    );
    expect(withinWindow.possible).toHaveLength(1);
    expect(withinWindow.possible[0].dayGap).toBe(3);

    const outsideWindow = findStatementDuplicates(
      [fileRow],
      [held({ id: 'streamco', date: '2027-02-11', amount: -63.2, description: 'Direct Debit - STREAMCO' })],
      ACCOUNT
    );
    expect(outsideWindow.possible).toHaveLength(0);
  });

  it('prefers the nearest date, and lets the description break a tie', () => {
    const result = findStatementDuplicates(
      [incoming({ date: '2027-02-07', amount: -50, description: 'CARD PAYMENT TO WAITROSE', fitId: 'fit-1' })],
      [
        held({ id: 'far', date: '2027-02-09', amount: -50, description: 'Waitrose' }),
        held({ id: 'near-wrong-words', date: '2027-02-08', amount: -50, description: 'Petrol' }),
        held({ id: 'near-right-words', date: '2027-02-08', amount: -50, description: 'Waitrose' })
      ],
      ACCOUNT
    );

    // One day apart is close; the words choose between the two held rows on it.
    expect(result.close).toHaveLength(1);
    expect(result.close[0].heldId).toBe('near-right-words');
    expect(result.possible).toHaveLength(0);
  });

  it('reports a FITID pair as proof, and does not offer it for review', () => {
    const result = findStatementDuplicates(
      [incoming({ amount: -63.2, description: 'Direct Debit - STREAMCO  00110022330044', fitId: '2026060401' })],
      [held({ id: 'streamco', amount: -63.2, description: 'Sky', notes: 'FITID: 2026060401' })],
      ACCOUNT
    );

    expect(result.certain).toHaveLength(1);
    expect(result.certain[0].basis).toBe('fitid');
    expect(result.close).toHaveLength(0);
    expect(result.possible).toHaveLength(0);
  });

  it('lets the FITID pair claim its row before the weaker rule can take it', () => {
    // Both held rows are -£20 on the day, so the amount rule would happily
    // pair either one. The row the bank names must not be stolen from it.
    const result = findStatementDuplicates(
      [
        incoming({ amount: -20, description: 'CASH', fitId: 'known' }),
        incoming({ amount: -20, description: 'CASH', fitId: 'unknown' })
      ],
      [
        held({ id: 'plain', amount: -20, description: 'Cash' }),
        held({ id: 'identified', amount: -20, description: 'Cash', notes: 'FITID: known' })
      ],
      ACCOUNT
    );

    expect(result.certain.map(match => match.heldId)).toEqual(['identified']);
    expect(result.close.map(match => match.heldId)).toEqual(['plain']);
  });

  it('treats a row with an unreadable date as a duplicate of nothing', () => {
    const unreadable = findStatementDuplicates(
      [incoming({ date: 'not a date', amount: -20, description: 'Cash', fitId: 'fit-1' })],
      [held({ id: 'held', amount: -20, description: 'Cash' })],
      ACCOUNT
    );
    expect(unreadable.close).toHaveLength(0);

    const heldUnreadable = findStatementDuplicates(
      [incoming({ amount: -20, description: 'Cash', fitId: 'fit-1' })],
      [held({ id: 'held', date: 'not a date', amount: -20, description: 'Cash' })],
      ACCOUNT
    );
    expect(heldUnreadable.close).toHaveLength(0);
  });

  it('has nothing to compare against without a destination account', () => {
    const result = findStatementDuplicates(
      [incoming({ amount: -20, description: 'Cash', fitId: 'fit-1' })],
      [held({ id: 'held', amount: -20, description: 'Cash' })],
      ''
    );
    expect(result.certain).toHaveLength(0);
    expect(result.close).toHaveLength(0);
    expect(result.possible).toHaveLength(0);
  });
});

describe('the one rule, three tiers (owner, 2 Dec 2026)', () => {
  const at = (date: string): IncomingStatementRow =>
    incoming({ date, amount: -42.1, description: 'CARD PAYMENT TO CORNER SHOP' });
  const heldOn = (date: string): HeldTransactionRow =>
    held({ id: 'shop', date, amount: -42.1, description: 'Corner Shop' });

  it('one day apart is close; two days apart is possible', () => {
    const oneDay = findStatementDuplicates([at('2027-03-11')], [heldOn('2027-03-10')], ACCOUNT);
    expect(oneDay.close.map(match => match.dayGap)).toEqual([1]);
    expect(oneDay.possible).toHaveLength(0);

    const twoDays = findStatementDuplicates([at('2027-03-12')], [heldOn('2027-03-10')], ACCOUNT);
    expect(twoDays.close).toHaveLength(0);
    expect(twoDays.possible.map(match => match.dayGap)).toEqual([2]);
  });

  it('three days apart is possible; four days apart is nothing', () => {
    const threeDays = findStatementDuplicates([at('2027-03-07')], [heldOn('2027-03-10')], ACCOUNT);
    expect(threeDays.possible.map(match => match.dayGap)).toEqual([3]);

    const fourDays = findStatementDuplicates([at('2027-03-06')], [heldOn('2027-03-10')], ACCOUNT);
    expect(fourDays.close).toHaveLength(0);
    expect(fourDays.possible).toHaveLength(0);
  });

  it('never matches a row in a different account, at any distance', () => {
    const result = findStatementDuplicates(
      [at('2027-03-10'), at('2027-03-12')],
      [
        held({ id: 'elsewhere-a', accountId: OTHER_ACCOUNT, date: '2027-03-10', amount: -42.1, description: 'Corner Shop' }),
        held({ id: 'elsewhere-b', accountId: OTHER_ACCOUNT, date: '2027-03-10', amount: -42.1, description: 'Corner Shop' })
      ],
      ACCOUNT
    );
    expect(result).toEqual({ certain: [], close: [], possible: [] });
  });

  it('pairs across the file: a later same-day row wins its match over an earlier row a day away', () => {
    // A row at a time, the fee listed first would claim the held row (the
    // day either side counts) and the row that IS the held one would import
    // as new.
    const result = findStatementDuplicates(
      [
        incoming({ date: '2027-05-22', amount: -2, description: 'MONTHLY ACCOUNT FEE' }),
        incoming({ date: '2027-05-21', amount: -2, description: 'TOWN CAR PARK' })
      ],
      [held({ id: 'parking', date: '2027-05-21', amount: -2, description: 'Town car park' })],
      ACCOUNT
    );

    expect(result.close).toHaveLength(1);
    expect(result.close[0]).toMatchObject({ incomingIndex: 1, heldId: 'parking', dayGap: 0 });
  });

  it('pairs a close match before a possible one, whatever the words or the file order', () => {
    const result = findStatementDuplicates(
      [
        incoming({ date: '2027-05-23', amount: -2, description: 'TOWN CAR PARK' }),
        incoming({ date: '2027-05-22', amount: -2, description: 'MONTHLY ACCOUNT FEE' })
      ],
      [held({ id: 'parking', date: '2027-05-21', amount: -2, description: 'Town car park' })],
      ACCOUNT
    );

    // The fee is a day from the held row, the car park two: the nearer date
    // wins, although the car park's words are the better match.
    expect(result.close.map(match => match.incomingIndex)).toEqual([1]);
    expect(result.possible).toHaveLength(0);
  });

  it('pairs five same-amount rows against three held ones by their wording', () => {
    const fileRows = [
      'A WALKER , DINNER , FP 02/05/27',
      'B FINCH , VIA MOBILE - PYMT',
      'DUNN P & Q , HOLIDAY , VIA MOBILE',
      'ROSE TALLIS , THEATRE , FP 02/05/27',
      'IVY MARSH , FOOD , FP 02/05/27 0819'
    ].map(description => incoming({ date: '2027-05-05', amount: 10, description }));
    const heldRows = [
      held({ id: 'dunn', date: '2027-05-05', amount: 10, description: 'PETRA DUNN' }),
      held({ id: 'tallis', date: '2027-05-05', amount: 10, description: 'ROSE TALLIS' }),
      held({ id: 'marsh', date: '2027-05-05', amount: 10, description: 'IVY MARSH' })
    ];

    const result = findStatementDuplicates(fileRows, heldRows, ACCOUNT);

    const pairing = new Map(result.close.map(match => [match.heldId, match.incomingIndex]));
    expect(pairing).toEqual(new Map([['dunn', 2], ['tallis', 3], ['marsh', 4]]));
    // The two strangers are left to import.
    expect(result.possible).toHaveLength(0);
  });

  it('gives the same pairing on every run, ties going to file order then register order', () => {
    const fileRows = [at('2027-03-10'), at('2027-03-10')];
    const heldRows = [
      held({ id: 'first-held', date: '2027-03-10', amount: -42.1, description: 'Corner Shop' }),
      held({ id: 'second-held', date: '2027-03-10', amount: -42.1, description: 'Corner Shop' })
    ];

    const first = findStatementDuplicates(fileRows, heldRows, ACCOUNT);
    const second = findStatementDuplicates(fileRows, heldRows, ACCOUNT);

    expect(first.close.map(match => [match.incomingIndex, match.heldId])).toEqual([
      [0, 'first-held'],
      [1, 'second-held']
    ]);
    expect(second).toEqual(first);
  });

  it('counts one to one across the tiers: three file rows against one held row match once', () => {
    const result = findStatementDuplicates(
      [at('2027-03-10'), at('2027-03-11'), at('2027-03-12')],
      [heldOn('2027-03-10')],
      ACCOUNT
    );
    expect(result.close).toHaveLength(1);
    expect(result.close[0].incomingIndex).toBe(0);
    expect(result.possible).toHaveLength(0);
  });

  it('lists possible matches in file order, each held row used once', () => {
    const result = findStatementDuplicates(
      [at('2027-03-12'), at('2027-03-20')],
      [
        held({ id: 'held-0', date: '2027-03-10', amount: -42.1, description: 'Corner Shop' }),
        held({ id: 'held-1', date: '2027-03-18', amount: -42.1, description: 'Corner Shop' })
      ],
      ACCOUNT
    );
    expect(result.close).toHaveLength(0);
    expect(result.possible.map(match => [match.incomingIndex, match.heldId, match.dayGap])).toEqual([
      [0, 'held-0', 2],
      [1, 'held-1', 2]
    ]);
  });
});

describe('wordingAffinity', () => {
  it("counts the held row's words found whole in the file line", () => {
    // Token overlap alone dilutes a surname in a long line.
    expect(descriptionSimilarity('DUNN P & Q , HOLIDAY , VIA MOBILE', 'PETRA DUNN')).toBeLessThan(0.5);
    expect(wordingAffinity('DUNN P & Q , HOLIDAY , VIA MOBILE', 'PETRA DUNN')).toBe(0.5);
    // Whole words only: a fragment is not the word.
    expect(wordingAffinity('DUNNINGTON STORES', 'PETRA DUNN')).toBe(0);
  });

  it('is never below the token overlap', () => {
    expect(wordingAffinity('Direct Debit - STREAMCO', 'Direct Debit - STREAMCO')).toBe(1);
  });
});

describe('possibleDuplicateSentence', () => {
  it('says how far apart the two are, and that the row is left out unless chosen', () => {
    expect(possibleDuplicateSentence(2)).toBe(
      'Possibly already in this account: the same amount, 2 days apart. Left out unless you choose to import it.'
    );
  });
});

describe('a held row entered from an expected item (owner, 2 Dec 2026)', () => {
  const entered = (overrides: Partial<HeldTransactionRow> & Pick<HeldTransactionRow, 'id' | 'amount'>): HeldTransactionRow =>
    held({ origin: 'expected', description: 'Window cleaner', ...overrides });

  it('the same money up to five days away, with no other reading, is already in the ledger', () => {
    const found = findStatementDuplicates(
      [incoming({ date: '2027-02-12', amount: -20, description: 'WINDOW CLEANER LTD' })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    );
    expect(found.close.map(m => [m.heldId, m.basis, m.dayGap])).toEqual([['entered', 'expected-entry', 5]]);
    expect(found.possible).toEqual([]);
  });

  it('six days away is nothing, and an ordinary row keeps its three-day rule', () => {
    expect(findStatementDuplicates(
      [incoming({ date: '2027-02-13', amount: -20 })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    )).toEqual({ certain: [], close: [], possible: [] });

    expect(findStatementDuplicates(
      [incoming({ date: '2027-02-11', amount: -20 })],
      [held({ id: 'typed', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    )).toEqual({ certain: [], close: [], possible: [] });
    const unknown = findStatementDuplicates(
      [incoming({ date: '2027-02-10', amount: -20 })],
      [held({ id: 'typed', date: '2027-02-07', amount: -20, origin: null })],
      ACCOUNT
    );
    expect(unknown.possible.map(m => [m.basis, m.dayGap])).toEqual([['amount-and-date', 3]]);
  });

  it('two file rows for one entered row: neither is left out, both are asked about', () => {
    const found = findStatementDuplicates(
      [incoming({ date: '2027-02-10', amount: -20 }), incoming({ date: '2027-02-11', amount: -20 })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    );
    expect(found.close).toEqual([]);
    expect(found.possible.map(m => [m.incomingIndex, m.heldId, m.basis])).toEqual([
      [0, 'entered', 'expected-doubt'],
      [1, 'entered', 'expected-doubt'],
    ]);
  });

  it('two entered rows for one file row, or an ordinary rival: asked about, never decided', () => {
    const two = findStatementDuplicates(
      [incoming({ date: '2027-02-10', amount: -20 })],
      [entered({ id: 'early', date: '2027-02-06', amount: -20 }), entered({ id: 'late', date: '2027-02-13', amount: -20 })],
      ACCOUNT
    );
    expect(two.close).toEqual([]);
    expect(two.possible.map(m => [m.heldId, m.basis, m.dayGap])).toEqual([['late', 'expected-doubt', 3]]);

    const rival = findStatementDuplicates(
      [incoming({ date: '2027-02-10', amount: -20 })],
      [entered({ id: 'entered', date: '2027-02-05', amount: -20 }), held({ id: 'typed', date: '2027-02-12', amount: -20 })],
      ACCOUNT
    );
    expect(rival.close).toEqual([]);
    expect(rival.possible.map(m => [m.heldId, m.basis])).toEqual([['entered', 'expected-doubt']]);
  });

  it('the same words with the amount out by pennies is asked about; by more, or other words, is nothing', () => {
    const pennies = findStatementDuplicates(
      [incoming({ date: '2027-02-09', amount: -20.4, description: 'CARD PAYMENT WINDOW CLEANER' })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    );
    expect(pennies.close).toEqual([]);
    expect(pennies.possible.map(m => [m.heldId, m.basis, m.dayGap])).toEqual([['entered', 'expected-doubt', 2]]);

    expect(findStatementDuplicates(
      [incoming({ date: '2027-02-09', amount: -21, description: 'CARD PAYMENT WINDOW CLEANER' })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    )).toEqual({ certain: [], close: [], possible: [] });
    expect(findStatementDuplicates(
      [incoming({ date: '2027-02-09', amount: -20.4, description: 'CARD PAYMENT CORNER SHOP' })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    )).toEqual({ certain: [], close: [], possible: [] });
  });

  it('the same day is still the ordinary close match, one to one', () => {
    const found = findStatementDuplicates(
      [incoming({ date: '2027-02-07', amount: -20 }), incoming({ date: '2027-02-07', amount: -20 })],
      [entered({ id: 'entered', date: '2027-02-07', amount: -20 })],
      ACCOUNT
    );
    expect(found.close.map(m => [m.incomingIndex, m.basis])).toEqual([[0, 'amount-and-date']]);
    expect(found.possible).toEqual([]);
  });

  it('never in another account', () => {
    expect(findStatementDuplicates(
      [incoming({ date: '2027-02-10', amount: -20 })],
      [entered({ id: 'entered', accountId: OTHER_ACCOUNT, date: '2027-02-07', amount: -20 })],
      ACCOUNT
    )).toEqual({ certain: [], close: [], possible: [] });
  });
});
