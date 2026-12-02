/**
 * What an OFX row is CALLED, and what goes in its notes.
 *
 * The owner's HSBC statement (29 Sep 2026): the file's NAME is the payee the
 * bank prints — "PAYPAL PAYMENT", "PIZZA FEDERICCI" — and its MEMO is the
 * channel or the place — "DD", "SEVENOAKS )))". The importer read
 * `memo || name`, so the register showed a column of "DD"s, and every row's
 * notes began with a 31-digit FITID nobody asked for.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { ofxImportService, memoWorthKeeping, investecPayee, noteFromMemo } from '../ofxImportService';
import type { Account } from '../../types';

// The statements below are dated in 2026 and the test setup's clock stands at
// January 2025 (src/test/browserShims.ts). A row dated after today is never
// imported (owner, 1 to 2 Dec 2026; tested in ofxImportDuplicates.test.ts), so
// the clock is put after the fixtures here.
beforeEach(() => {
  vi.setSystemTime(new Date('2027-06-30T12:00:00Z'));
});

const ACCOUNT_ID = 'acc-hsbc';
const accounts: Account[] = [
  { id: ACCOUNT_ID, name: 'HSBC Premier Current Account', type: 'current', balance: 0, currency: 'GBP', lastUpdated: new Date('2026-09-01') }
];

const stmtTrn = (fitId: string, amount: string, name: string | null, memo: string | null): string => `<STMTTRN>
<TRNTYPE>OTHER
<DTPOSTED>20260921000000
<TRNAMT>${amount}
<FITID>${fitId}
${name === null ? '' : `<NAME>${name}`}
${memo === null ? '' : `<MEMO>${memo}`}
</STMTTRN>`;

const ofxFile = (transactions: string[]): string => `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>GBP
<BANKACCTFROM>
<BANKID>401841
<ACCTID>40184182195747
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
${transactions.join('\n')}
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

describe('an OFX row is called by its payee, and its memo is a note', () => {
  it('NAME is the description; a bare type-code memo is dropped, a reference is kept, the FITID is nowhere', async () => {
    const file = ofxFile([
      stmtTrn('2026092122026261025354760470000', '-44.99', 'PAYPAL PAYMENT', 'DD'),
      stmtTrn('2026092132026264145447039600000', '-90.00', 'Giant Ventures Gro', '83 SAG BP'),
      stmtTrn('2026091832026261160244400010000', '-15.50', 'PIZZA FEDERICCI', 'SEVENOAKS )))')
    ]);
    const result = await ofxImportService.importTransactions(file, accounts, [], { accountId: ACCOUNT_ID, autoCategorize: false });

    const byDescription = new Map(result.transactions.map(t => [t.description, t.notes ?? '']));
    expect([...byDescription.keys()]).toEqual(['PAYPAL PAYMENT', 'Giant Ventures Gro', 'PIZZA FEDERICCI']);
    expect(byDescription.get('PAYPAL PAYMENT')).toBe('');
    expect(byDescription.get('Giant Ventures Gro')).toBe('83 SAG BP');
    expect(byDescription.get('PIZZA FEDERICCI')).toBe('SEVENOAKS )))');
    for (const notes of byDescription.values()) expect(notes).not.toMatch(/FITID/);
  });

  it('a row with no NAME is called by its memo, and never "Unknown" while a memo exists', async () => {
    const file = ofxFile([stmtTrn('f1', '-5.00', null, 'CASH BNKM SEP26'), stmtTrn('f2', '-6.00', null, null)]);
    const result = await ofxImportService.importTransactions(file, accounts, [], { accountId: ACCOUNT_ID, autoCategorize: false });
    expect(result.transactions.map(t => t.description)).toEqual(['CASH BNKM SEP26', 'Unknown']);
    // The memo that became the description is not repeated as a note.
    expect(result.transactions[0].notes ?? '').toBe('');
  });

  it('memoWorthKeeping: repeats and bare codes are not notes; references and places are', () => {
    expect(memoWorthKeeping('DD', 'PAYPAL PAYMENT')).toBe(false);
    expect(memoWorthKeeping('CR', 'ALLWYN ENT LTD')).toBe(false);
    expect(memoWorthKeeping('VIS', 'SCOTTISH POWER')).toBe(false);
    expect(memoWorthKeeping('paypal payment', 'PAYPAL PAYMENT')).toBe(false);
    expect(memoWorthKeeping(undefined, 'X')).toBe(false);
    expect(memoWorthKeeping('   ', 'X')).toBe(false);
    expect(memoWorthKeeping('Loan BP', 'Gemma Green')).toBe(true);
    expect(memoWorthKeeping('S GREEN CR', 'GREEN STEVEN')).toBe(true);
    expect(memoWorthKeeping('PLYMOUTH VIS', 'WWW.ARC-LED.CO.UK')).toBe(true);
    expect(memoWorthKeeping('SHELL GODSTO@13:27 ATM', 'CASH BNKM    SEP26')).toBe(true);
  });

  /**
   * Owner, 30 Nov 2026, of a Coutts and an Investec statement: the note
   * "pretty much replicates what is in the description, and then I have to
   * manually delete it". The shapes below are those two banks', with invented
   * names and numbers.
   */
  it('memoWorthKeeping: a memo that opens with the whole description is a repeat, whatever the bank appends', () => {
    // The name, then the bank's serial and the payment reference.
    expect(
      memoWorthKeeping(
        'Immediate Faster Payment (Online) to MR A SAMPLE 01-JAN-2026 1234567890 - REF',
        'Immediate Faster Payment (Online) to MR A SAMPLE 01-JAN-2026',
      ),
    ).toBe(false);
    // The name is the memo cut off at thirty-two characters.
    expect(memoWorthKeeping('Electronic payment ABC1234567890003 A Sample Ltd 000000 00000000', 'Electronic payment ABC1234567890')).toBe(false);
    // Spacing and case are not what makes two fields different.
    expect(memoWorthKeeping('faster  payment ABC123 SAMPLE', 'Faster Payment ABC123')).toBe(false);
    // A memo that merely shares a first word still says something of its own.
    expect(memoWorthKeeping('SAMPLE ROAD GARAGE', 'SAMPLE STORES')).toBe(true);
  });

  it('a statement whose memos repeat the description arrives with empty notes', async () => {
    const file = ofxFile([
      stmtTrn('r1', '-10.00', 'Faster Payment (Online) to A SAMPLE 01-JAN-2026', 'Faster Payment (Online) to A SAMPLE 01-JAN-2026 1234567890 - REF'),
      stmtTrn('r2', '-11.00', 'Electronic payment ABC1234567890', 'Electronic payment ABC1234567890003 A Sample Ltd 000000 00000000'),
    ]);
    const result = await ofxImportService.importTransactions(file, accounts, [], { accountId: ACCOUNT_ID, autoCategorize: false });
    // The first row's memo ends with a reference the person typed; that is kept.
    expect(result.transactions.map(t => t.notes ?? '')).toEqual(['REF', '']);
  });

  /** Owner, 30 Nov 2026: "Keep my references". */
  it('noteFromMemo: of a repeat, only the reference the person typed is kept', () => {
    const name = 'Faster Payment (Online) to A SAMPLE 01-JAN-2026';
    expect(noteFromMemo(`${name} 1234567890 - INV: 356`, name)).toBe('INV: 356');
    expect(noteFromMemo(`${name}  1234567890 -  LOAN REPAY - to A`, name)).toBe('LOAN REPAY - to A');
    // A repeat with nothing typed after it, and a bare repeat, leave no note.
    expect(noteFromMemo(`${name} 1234567890`, name)).toBeNull();
    expect(noteFromMemo(name, name)).toBeNull();
    expect(noteFromMemo(undefined, name)).toBeNull();
    // Words after the name that are not "serial - reference" are not guessed at.
    expect(noteFromMemo('Electronic payment ABC1234567890003 A Sample Ltd 000000 00000000', 'Electronic payment ABC1234567890')).toBeNull();
    // A memo that was always worth keeping is still kept whole.
    expect(noteFromMemo('83 REF BP', 'Sample Ventures')).toBe('83 REF BP');
  });
});

/**
 * Owner, 30 Nov 2026, of an Investec statement: "I cannot see the payee but
 * more like a transaction reference". The file below is that statement's
 * layout exactly (one line, closed tags, NAME = the first thirty-two
 * characters of MEMO, trailing space and all) with invented parties.
 */
describe('an Investec row is called by who was paid, not by the bank\'s reference', () => {
  const row = (fitId: string, amount: string, name: string, memo: string): string =>
    `<STMTTRN><TRNTYPE>${amount.startsWith('-') ? 'DEBIT' : 'CREDIT'}</TRNTYPE><DTPOSTED>20260103020322</DTPOSTED><TRNAMT>${amount}</TRNAMT><FITID>${fitId}</FITID><NAME>${name}</NAME><MEMO>${memo}</MEMO></STMTTRN>`;
  const statement = (org: string, rows: string[]): string =>
    `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>${org}</ORG><FID>1</FID></FI></SONRS></SIGNONMSGSRSV1><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>GBP</CURDEF><BANKACCTFROM><BANKID>1</BANKID><ACCTID>00000001Sample</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM><BANKTRANLIST>${rows.join('')}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

  const rows = [
    row('i1', '-10.00', 'Electronic payment IPB2601030000', 'Electronic payment IPB2601030000215 A Sample 000000 00000000'),
    row('i2', '-11.00', 'Electronic payment IPB2601030001', 'Electronic payment IPB2601030001573 S &amp; S Valeting 000000 00000001'),
    row('i3', '-12.00', 'DIRECT DEBIT SAMPLE CARD CO 3700', 'DIRECT DEBIT SAMPLE CARD CO 37000000000'),
    row('i4', '13.00', 'Faster Payment IPBINB4000000001 ', 'Faster Payment IPBINB4000000001 SAMPLE PARTNER REF'),
    row('i5', '14.00', 'Faster Payment IPBINB4000000002 ', 'Faster Payment IPBINB4000000002 SAMPLE A REF /ROC/REF'),
    row('i6', '-15.00', 'ACCOUNT FEE', 'ACCOUNT FEE'),
    row('i8', '17.00', 'CHAPS-INTL Payment IPBINB4000000', 'CHAPS-INTL Payment IPBINB4000000098 SAMPLE INDEX LIMITED'),
    row('i7', '-16.00', 'Some new kind of row the bank ad', 'Some new kind of row the bank added later'),
  ];

  it('the payee is lifted out of the sentence, the numbering is left behind, and nothing is repeated in notes', async () => {
    const result = await ofxImportService.importTransactions(statement('Investec (UK)', rows), accounts, [], { accountId: ACCOUNT_ID, autoCategorize: false });
    expect(result.transactions.map(t => t.description)).toEqual([
      'A Sample',
      'S & S Valeting',
      'SAMPLE CARD CO',
      'SAMPLE PARTNER REF',
      'SAMPLE A REF',
      'ACCOUNT FEE',
      'SAMPLE INDEX LIMITED',
      // A shape nobody has seen yet is used whole, never cut at thirty-two.
      'Some new kind of row the bank added later',
    ]);
    expect(result.transactions.map(t => t.notes ?? '')).toEqual(['', '', '', '', '', '', '', '']);
  });

  it('another bank\'s file is not read this way, even with the same words in it', async () => {
    const result = await ofxImportService.importTransactions(statement('Some Other Bank', rows.slice(0, 1)), accounts, [], { accountId: ACCOUNT_ID, autoCategorize: false });
    expect(result.transactions[0].description).toBe('Electronic payment IPB2601030000');
  });

  it('investecPayee: a memo that is not the name carried on leaves the name alone', () => {
    expect(investecPayee('A SAMPLE', 'Something else entirely')).toBe('A SAMPLE');
    expect(investecPayee('A SAMPLE', undefined)).toBe('A SAMPLE');
  });
});
