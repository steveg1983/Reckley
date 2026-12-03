import { describe, expect, it } from 'vitest';
import {
  asksOwedDirection,
  directionOfBalance,
  openingBalanceLabel,
  owedFlipWords,
  signedOpeningBalance,
  takesUnsignedAmount,
  withoutSign
} from './owedDirection';

describe('owedDirection: which way round a new account opens', () => {
  it('asks the direction of a loan only, and takes an unsigned amount for a loan or a liability', () => {
    expect(asksOwedDirection('loan')).toBe(true);
    expect(asksOwedDirection('liability')).toBe(false);
    expect(takesUnsignedAmount('loan')).toBe(true);
    expect(takesUnsignedAmount('liability')).toBe(true);
    for (const type of ['current', 'savings', 'credit', 'investment', 'assets', 'other']) {
      expect(asksOwedDirection(type)).toBe(false);
      expect(takesUnsignedAmount(type)).toBe(false);
    }
  });

  it('stores a loan you owe as negative and a loan you are owed as positive, whatever sign arrives', () => {
    expect(signedOpeningBalance('loan', 'owe', 60000)).toBe(-60000);
    expect(signedOpeningBalance('loan', 'owe', -60000)).toBe(-60000);
    expect(signedOpeningBalance('loan', 'owed', 60000)).toBe(60000);
    expect(signedOpeningBalance('loan', 'owed', -60000)).toBe(60000);
  });

  it('stores a liability as owed whichever direction is held', () => {
    expect(signedOpeningBalance('liability', 'owed', 250)).toBe(-250);
    expect(signedOpeningBalance('liability', 'owe', 250)).toBe(-250);
  });

  it('keeps zero as plain zero', () => {
    expect(Object.is(signedOpeningBalance('loan', 'owe', 0), 0)).toBe(true);
  });

  it('leaves every other type as typed', () => {
    expect(signedOpeningBalance('credit', 'owe', 120)).toBe(120);
    expect(signedOpeningBalance('current', 'owed', -40)).toBe(-40);
  });

  it('takes a sign off a typed amount', () => {
    expect(withoutSign('-60000')).toBe('60000');
    expect(withoutSign(' - 12.50')).toBe('12.50');
    expect(withoutSign('75')).toBe('75');
  });

  it('labels the field by what the amount is', () => {
    expect(openingBalanceLabel('loan', 'owe')).toBe('Amount you owe');
    expect(openingBalanceLabel('loan', 'owed')).toBe('Amount you are owed');
    expect(openingBalanceLabel('liability', 'owed')).toBe('Amount you owe');
    expect(openingBalanceLabel('current', 'owe')).toBe('Opening balance');
  });

  it('reads the direction from a stored balance, with zero as owed by you', () => {
    expect(directionOfBalance(-10)).toBe('owe');
    expect(directionOfBalance(0)).toBe('owe');
    expect(directionOfBalance(10)).toBe('owed');
  });

  it('says what a change of side does, and nothing when no side changes', () => {
    const money = (amount: number) => `£${amount.toFixed(2)}`;
    expect(owedFlipWords(60000, -60000, money)).toBe(
      "This changes the opening balance from £60000.00 you are owed to £60000.00 you owe. The account's balance will move by £120000.00."
    );
    expect(owedFlipWords(-0.1, 0.2, money)).toBe(
      "This changes the opening balance from £0.10 you owe to £0.20 you are owed. The account's balance will move by £0.30."
    );
    expect(owedFlipWords(-500, -700, money)).toBeNull();
    expect(owedFlipWords(0, -700, money)).toBeNull();
    expect(owedFlipWords(-700, 0, money)).toBeNull();
  });
});
