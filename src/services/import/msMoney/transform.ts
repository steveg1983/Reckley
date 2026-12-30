import { toDecimal, type DecimalInstance } from '../../../utils/decimal';
import { isAfterToday, todayIsoDay } from '../../../utils/futureDate';
import { isDeletedAccountTransferCategory } from '../../../utils/moneyCategoryArtefacts';
import type { Account, Category, Transaction, TransactionSplit } from '../../../types';
import { ledgerDate } from '../../../utils/dayKey';

/**
 * Microsoft Money → Reckley transform.
 *
 * Input is the normalised JSON produced by the native .mny reader (Jackcess +
 * Jackcess-Encrypt): every account, transaction, category and payee, with
 * amounts as EXACT decimal strings. This module maps that faithfully onto the
 * app's own model — and it maps cleanly because Money's internal model IS the
 * app's model: transfers as linked pairs, splits as a parent whose children
 * carry the categories, closed-not-deleted accounts, a 3-level category tree,
 * payee-per-transaction.
 *
 * Money is parsed through Decimal (never float) and stored as the app's
 * numeric amount at the boundary, exactly as the rest of the app stores it.
 *
 * The output is the four collections the app persists locally
 * (accounts / categories / transactions / transaction splits), plus a summary
 * of what was imported and what was simplified — so a human can check it.
 */

// ── Input shapes (from the .mny export JSON) ────────────────────────────────

export interface MnyAccount {
  id: number;
  name: string;
  moneyType: 'bank' | 'savings' | 'credit' | 'cash' | 'asset' | 'liability' | 'investment' | 'loan' | string;
  /**
   * ACCT.hacctRel — Money's investment↔cash pairing, set on BOTH sides.
   * The transform nests the cash side under its investment account.
   */
  relatedAccountId?: number | null;
  currencyCode: string | null;
  openingBalance: string;
  reconstructedBalance: string;
  closed: boolean;
  openDate: string | null;
  closeDate: string | null;
  comment: string | null;
}

export interface MnyCategory {
  id: number;
  name: string;
  parentId: number | null;
  level: number; // 0 = INCOME/EXPENSE root, 1 = sub, 2 = detail
  fullPath: string;
  hidden: boolean;
  kind: 'income' | 'expense';
}

export interface MnyPayee {
  id: number;
  name: string;
  parentId: number | null;
  hidden: boolean;
}

export type MnyRole = 'standalone' | 'splitParent' | 'splitChild' | 'transfer';

export interface MnyTransaction {
  id: number;
  accountId: number;
  date: string | null;      // ISO yyyy-MM-dd (extractor already nulled the year-9999 sentinel)
  amount: string;           // signed decimal string, base currency
  categoryId: number | null;
  payeeId: number | null;
  memo: string | null;
  /** The register's "Num" column as Money showed it: the reader has already
   *  taken off the kind flag and padding it is stored behind. */
  ref: string | null;
  /**
   * Money's TRN.cs, verbatim: 0 unreconciled, 1 cleared (C), 2 reconciled (R).
   * Both of the app's flags are derived from it — see `baseFields` below.
   */
  clearedStatus: number;
  linkAccountId: number | null;
  role: MnyRole;
  /**
   * TRN.hsec: the security a row trades, on an investment account's buy, sell
   * and the like. Null on every ordinary row. Read so that a trade and its
   * cash leg are treated as the one event they are (setAsideRowsAfterToday).
   */
  securityId?: number | null;
  splitParentId?: number | null;
  transferPairTxnId?: number | null;
  // v2 enrichments (from the split-anomaly forensics):
  isTransferLine?: boolean;             // a split child that is itself a transfer
  splitChildCount?: number;             // on split parents
  splitChildSum?: string;               // on split parents
  splitUnassignedRemainder?: string;    // on split parents
  splitReconciles?: boolean;            // on split parents
}

export interface MnyExport {
  accounts: MnyAccount[];
  categories: MnyCategory[];
  payees: MnyPayee[];
  transactions: MnyTransaction[];
}

// ── Output ──────────────────────────────────────────────────────────────────

export interface MsMoneyImportResult {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  transactionSplits: TransactionSplit[];
  summary: MsMoneyImportSummary;
}

export interface MsMoneyImportSummary {
  accounts: { total: number; open: number; closed: number; investmentCashPairs: number };
  categories: { subs: number; details: number; hidden: number };
  transactions: {
    imported: number;
    standalone: number;
    transfers: number;
    splitTransactions: number;
    splitLines: number;
  };
  simplifications: string[];
  /**
   * Rows left out because they are dated after today (or, for a trade, its
   * other half is). Never counted in `transactions` above, and never mixed
   * into `simplifications`: a person checking the import must be able to see
   * these apart. See `setAsideRowsAfterToday`.
   */
  leftOutAfterToday: MsMoneyLeftOutRow[];
}

/**
 * One register row the import left out for its date, as a person would find
 * it in Money: the day, the account, who was paid, and the signed amount.
 * Split lines are not listed apart; they went with their split.
 */
export interface MsMoneyLeftOutRow {
  date: string;
  account: string;
  payee: string;
  /** Signed decimal string, exactly as Money held it. */
  amount: string;
  /** The account's currency, so the amount can be shown as money. */
  currency: string;
  /**
   * 'own-date': this row (or its split) is dated after today. 'joined': its
   * own date has come, but it is half of a TRADE (the security row and its
   * cash leg) whose other half is dated after today, and holdings cannot hold
   * half a trade.
   */
  reason: 'own-date' | 'joined';
  /**
   * When this row is one side of a transfer whose OTHER side has happened and
   * was imported, that side's account. The kept side arrives as a transfer
   * with no other side yet. Transfer Links counts it; when this side is in the
   * register (added by hand, a feed, or a later import), filing it under the
   * kept account's To/From offers the kept side as the match.
   */
  otherSideImportedIn?: string;
}

// Stable, traceable ids so a re-run is idempotent and rows are debuggable.
const acctId = (h: number): string => `mny-acct-${h}`;
const catId = (h: number): string => `mny-cat-${h}`;
const txnId = (h: number): string => `mny-txn-${h}`;
const splitId = (parentH: number, seq: number): string => `mny-split-${parentH}-${seq}`;
// The per-account "To/From <account>" transfer category, mirroring the app's
// native account-managed transfer categories.
const transferCatId = (h: number): string => `mny-tofrom-${h}`;

const TYPE_ID: Record<'income' | 'expense', string> = {
  income: 'type-income',
  expense: 'type-expense',
};

// The uncategorised remainder of a partial Money split gets its own detail
// category, so a partial split still visually sums to its total (Money itself
// left that portion uncategorised in some months).
const UNASSIGNED_CAT_ID = 'mny-unassigned';

/**
 * What counts as a cheque number in Money's "Num" column: digits only, and no
 * more of them than a cheque book prints. A UK cheque number is six digits;
 * eight leaves room for other countries' and stays well short of the ten to
 * twelve a bank's own statement reference runs to.
 */
const CHEQUE_NUMBER_MAX_DIGITS = 8;
const CHEQUE_NUMBER = new RegExp(`^\\d{1,${CHEQUE_NUMBER_MAX_DIGITS}}$`);

/** Money's account super-type → the app's account type. */
const mapAccountType = (moneyType: string): Account['type'] => {
  switch (moneyType) {
    case 'bank': return 'current';
    case 'savings': return 'savings';
    case 'credit': return 'credit';
    case 'cash': return 'current';
    case 'asset': return 'asset';
    case 'liability': return 'liability';
    case 'loan': return 'loan';
    case 'investment': return 'investment';
    default: return 'other';
  }
};

const toNumber = (decimalString: string): number => toDecimal(decimalString).toNumber();

const isoToDate = (iso: string): Date => ledgerDate(iso);

// ── Accounts ─────────────────────────────────────────────────────────────────

function transformAccounts(
  mny: MnyAccount[],
  nowIso: string,
  // accountId → earliest ISO transaction date, used to date opening balances
  // whose Money dtOpen is null (see below).
  firstTxnByAccount: Map<number, string>
): { accounts: Account[]; cashPairs: number } {
  // Money's hacctRel pairing is bidirectional; the CHILD of the pair is the
  // non-investment (cash) side, nested under its investment account. Any other
  // hacctRel combination (it only ever links investment↔cash in practice) is
  // left unpaired rather than guessed at.
  const byId = new Map<number, MnyAccount>(mny.map(a => [a.id, a]));
  const parentOf = (a: MnyAccount): number | null => {
    if (a.relatedAccountId == null || a.moneyType === 'investment') return null;
    const related = byId.get(a.relatedAccountId);
    return related && related.moneyType === 'investment' ? related.id : null;
  };
  let cashPairs = 0;

  const accounts = mny.map((a): Account => {
    // The app computes running balance as openingBalance + Σtransactions — the
    // SAME invariant Money uses. Money's opening is authoritative; its stored
    // "current" balance is a dead cache (uninitialised memory) so we never use
    // it. The reconstructed balance rides along as the display `balance`; the
    // ledger recomputes it from the imported transactions and must agree.
    const parent = parentOf(a);
    if (parent != null) cashPairs++;
    // Money's dtOpen is often null. Rather than let the opening balance seed at
    // the dawn of time (openingDates.ts: an undated lump is projected back to
    // the beginning of history), default its date to the account's earliest
    // transaction — or, for a position account whose money lives in its cash
    // sibling (hacctRel is more reliable than name-matching at import time),
    // that sibling's earliest transaction. An explicit dtOpen wins; the
    // read-time resolver clamps it to the first transaction if it is later.
    const ownFirstIso = firstTxnByAccount.get(a.id);
    const siblingFirstIso = a.relatedAccountId != null ? firstTxnByAccount.get(a.relatedAccountId) : undefined;
    const openIso = a.openDate ?? ownFirstIso ?? siblingFirstIso;
    return {
      id: acctId(a.id),
      name: a.name,
      type: mapAccountType(a.moneyType),
      parentAccountId: parent != null ? acctId(parent) : undefined,
      balance: toNumber(a.reconstructedBalance),
      openingBalance: toNumber(a.openingBalance),
      openingBalanceDate: openIso ? isoToDate(openIso) : undefined,
      currency: a.currencyCode || 'GBP',
      isActive: !a.closed,
      notes: a.comment || undefined,
      lastUpdated: new Date(nowIso),
      createdAt: a.openDate ? isoToDate(a.openDate) : new Date(nowIso),
      updatedAt: new Date(nowIso),
    };
  });
  return { accounts, cashPairs };
}

// ── Categories (Money's 3-level tree → the app's type/sub/detail) ───────────

function transformCategories(mny: MnyCategory[]): {
  categories: Category[];
  hiddenCount: number;
  deletedAccountTransfers: number;
} {
  const categories: Category[] = [
    { id: 'type-income', name: 'Income', type: 'income', level: 'type', isSystem: true },
    { id: 'type-expense', name: 'Expense', type: 'expense', level: 'type', isSystem: true },
    { id: 'type-transfer', name: 'Transfer', type: 'both', level: 'type', isSystem: true },
    // Holds the uncategorised remainder of Money's partial splits. Flagged an
    // unassigned bucket so the classifier declassifies its lines back to the
    // review band: a split line cannot be blank by schema, but "the importer had
    // to file it somewhere" is not the same as the user choosing a category, so
    // its money-in lines must not count as income.
    { id: UNASSIGNED_CAT_ID, name: 'Unassigned (MS Money import)', type: 'both', level: 'detail', parentId: 'type-expense', isUnassignedBucket: true },
  ];
  let hiddenCount = 0;
  let deletedAccountTransfers = 0;

  for (const c of mny) {
    if (c.level === 0) continue; // INCOME/EXPENSE roots → the app's system type ids
    if (c.hidden) hiddenCount++;
    // Money's own "Xfer to/from Deleted Account" categories hold transfers whose
    // other side went with the account that was deleted. A transfer with one
    // side missing is an adjustment, not spending or earnings, so the category
    // arrives flagged and the classifier keeps its rows out of both totals
    // (utils/incomeExpense). Money's typing and tree position are left alone on
    // purpose: the flag is what reports read, and moving the category would
    // hide it from where its owner already knows to look for it.
    const isDeletedAccountTransfer = isDeletedAccountTransferCategory(c.name);
    if (isDeletedAccountTransfer) deletedAccountTransfers++;
    categories.push({
      id: catId(c.id),
      name: c.name,
      type: c.kind,
      level: c.level === 1 ? 'sub' : 'detail',
      parentId: c.level === 1 ? TYPE_ID[c.kind] : catId(c.parentId as number),
      // Money "hidden" ≈ the app's inactive: kept for existing transactions,
      // hidden from the category pickers.
      isActive: !c.hidden,
      ...(isDeletedAccountTransfer ? { isRevaluationCategory: true } : {}),
    });
  }
  return { categories, hiddenCount, deletedAccountTransfers };
}

// ── Transactions ─────────────────────────────────────────────────────────────

function transformTransactions(
  exp: MnyExport,
  // hacct → the "To/From <account>" category id, so each transfer leg is filed
  // under the OTHER account's transfer category (the app's native model).
  toFromByAccount: Map<number, string>,
  // Split LINES whose transfer partner was left out for its date. Each is
  // written as the app's unmatched split leg: it names the account its money
  // went to and links to nothing (see setAsideRowsAfterToday).
  oneSidedLines: ReadonlySet<number> = new Set()
): {
  transactions: Transaction[];
  splits: TransactionSplit[];
  counts: MsMoneyImportSummary['transactions'];
  simplifications: string[];
} {
  const payeeName = new Map<number, string>(exp.payees.map(p => [p.id, p.name]));
  // Only categories the app actually emits (Money levels 1/2) are valid
  // targets; a line categorised at a Money ROOT (INCOME/EXPENSE) has no app
  // equivalent and becomes uncategorised.
  const emittedCatIds = new Set<number>(exp.categories.filter(c => c.level >= 1).map(c => c.id));

  // Split children grouped under their parent, and the set of all split-child
  // ids (a transfer whose partner is a split child needs special handling).
  const childrenByParent = new Map<number, MnyTransaction[]>();
  const splitChildIds = new Set<number>();
  for (const t of exp.transactions) {
    if (t.role === 'splitChild' && t.splitParentId != null) {
      splitChildIds.add(t.id);
      const list = childrenByParent.get(t.splitParentId);
      if (list) list.push(t);
      else childrenByParent.set(t.splitParentId, [t]);
    }
  }

  // A transfer whose partner is a split LINE links to that line, so the line
  // ids (and each child's parent) are fixed up front — same numbering the
  // emitting loop uses (children in encounter order, 1-based).
  const splitLineIdByChild = new Map<number, string>();
  const splitParentByChild = new Map<number, number>();
  for (const [parentId, kids] of childrenByParent) {
    kids.forEach((k, i) => {
      splitLineIdByChild.set(k.id, splitId(parentId, i + 1));
      splitParentByChild.set(k.id, parentId);
    });
  }

  const transactions: Transaction[] = [];
  const splits: TransactionSplit[] = [];
  const counts = { imported: 0, standalone: 0, transfers: 0, splitTransactions: 0, splitLines: 0 };
  let remainderLines = 0;    // "Unassigned" lines added to genuinely-partial splits
  let signFlipped = 0;       // liability-account splits with inverted child signs
  let splitLegTransfers = 0; // transfer legs whose partner is a line inside a split
  let zeroLines = 0;         // split lines Money recorded as worth nothing

  const resolveCategory = (categoryId: number | null): string =>
    categoryId != null && emittedCatIds.has(categoryId) ? catId(categoryId) : '';

  const describe = (t: MnyTransaction): string => {
    const payee = t.payeeId != null ? payeeName.get(t.payeeId) : undefined;
    return (payee && payee.trim()) || (t.memo && t.memo.trim()) || 'Imported transaction';
  };

  // ── A cheque number goes in the notes, on a line of its own ──────────────
  // (owner, 30 Nov 2026). The cloud ledger has no column for Money's "Num"
  // field, so until that day a cheque number was read and then dropped.
  //
  // ONLY a cheque number, which is narrower than "whatever Num held". Measured
  // on a real ledger the same day, 5,164 rows had something in that column and
  // about a hundred of them were cheques:
  //   - words Money or a bank download wrote there ("Debit", "Deposit", "ATM")
  //     say nothing the amount's sign does not;
  //   - twelve-digit numbers on card accounts are a bank's own reference from a
  //     downloaded statement, the noise the OFX importer already keeps out of
  //     notes (#660);
  //   - short numbers on a loan account are Money counting the payments, not
  //     something anybody wrote on a cheque.
  // So: digits only, at most CHEQUE_NUMBER_MAX_DIGITS of them, in a bank or
  // cash account. Everything else stays in `bankReference` and out of notes,
  // with one exception the owner asked for the same day: in a LOAN account the
  // number is which payment this was, and it is kept as "Payment 12". Only in
  // an account Money itself calls a loan. A plain liability's number is left
  // out, because nothing in the file says what it counts.
  const moneyTypeOfAccount = new Map<number, string>(exp.accounts.map(a => [a.id, a.moneyType]));
  const numberLine = (t: MnyTransaction): string | undefined => {
    if (!t.ref || !CHEQUE_NUMBER.test(t.ref)) return undefined;
    switch (moneyTypeOfAccount.get(t.accountId)) {
      case 'bank':
      case 'savings': // a bank account to Money, and some have a cheque book
      case 'cash':
        return `Cheque ${t.ref}`;
      case 'loan':
        return `Payment ${t.ref}`;
      default:
        return undefined;
    }
  };

  // The memo becomes notes only when a distinct payee already supplied the
  // description, so we never duplicate the same text into both fields. The
  // number line follows it, last, so a memo reads as it did in Money.
  const notesOf = (t: MnyTransaction): string | undefined => {
    const payee = t.payeeId != null ? payeeName.get(t.payeeId) : undefined;
    const lines = [payee && t.memo ? t.memo : undefined, numberLine(t)].filter(
      (line): line is string => line !== undefined
    );
    return lines.length > 0 ? lines.join('\n') : undefined;
  };

  const baseFields = (t: MnyTransaction) => ({
    date: isoToDate(t.date as string),
    description: describe(t),
    accountId: acctId(t.accountId),
    // ── Money's cs scale onto the app's TWO flags ────────────────────────────
    // Money kept exactly the two states this app now keeps, so nothing has to
    // be flattened (src/utils/transactionReconciliation.ts states the pair):
    //
    //   cs 0  neither                                → cleared false, reconciled false
    //   cs 1  C — a WORKING mark, ticked off a
    //         statement during a balance that was
    //         never finished                         → cleared TRUE,  reconciled false
    //   cs 2  R — COMMITTED by finishing a balance
    //         against a stated ending balance        → cleared true,  reconciled TRUE
    //
    // `cleared` is therefore "marked at all", C or R: an R row in Money was a
    // C row that got finished, and the app says the same thing about its own
    // pair (`reconciled` implies `cleared`). This was `=== 2` and threw the C
    // rows away — they arrived as plain unmarked rows, and every balance
    // session its owner had left half-done came back as though it had never
    // been started. Money writes 0, 1 or 2 here and nothing else; a value
    // outside that scale is still a mark and still not a commitment.
    cleared: t.clearedStatus >= 1,
    // Stated on EVERY row, the false ones included. An absent `reconciled`
    // means "this row predates the split between marking and committing, so
    // ask `cleared`" — a fallback for history, and an imported row is not
    // history: this importer has read Money's own answer and knows it. Left
    // unsaid, every C row above would be read as committed work its owner
    // never confirmed.
    reconciled: t.clearedStatus === 2,
    notes: notesOf(t),
    bankReference: t.ref || undefined,
  });

  // A split LINE's category: a transfer line → the destination account's
  // To/From category; otherwise its own mapped category.
  //
  // Unlike a transaction, a split line may NOT be blank — transaction_splits
  // requires a non-null, non-empty category, and rightly so: a blank line in a
  // split is money that belongs to no category yet still has to sum to the
  // parent total. Money leaves 128 of these uncategorised, so they land in the
  // same "Unassigned (MS Money import)" bucket the partial-remainder lines use,
  // where they are visible and re-categorisable rather than silently blank.
  const lineCategory = (k: MnyTransaction): string => {
    const resolved =
      k.isTransferLine && k.linkAccountId != null
        ? (toFromByAccount.get(k.linkAccountId) ?? '')
        : resolveCategory(k.categoryId);
    return resolved.trim() ? resolved : UNASSIGNED_CAT_ID;
  };

  for (const t of exp.transactions) {
    if (t.role === 'splitChild') continue; // consumed by their parent below

    if (t.role === 'transfer') {
      const amount = toNumber(t.amount);
      const toFrom = t.linkAccountId != null ? toFromByAccount.get(t.linkAccountId) : undefined;
      // If this transfer's PARTNER is a split line (a transfer recorded inside
      // another account's split), the pair still links fully: this leg points
      // at the split PARENT, and linkedTransferSplitId pins the exact line
      // that is the opposite leg. The line points back (see the split branch).
      const partnerIsSplitLine =
        t.transferPairTxnId != null && splitChildIds.has(t.transferPairTxnId);
      if (partnerIsSplitLine) splitLegTransfers++;
      transactions.push({
        id: txnId(t.id),
        ...baseFields(t),
        amount,
        type: 'transfer',
        category: toFrom ?? '',
        transferAccountId: t.linkAccountId != null ? acctId(t.linkAccountId) : undefined,
        linkedTransferId: partnerIsSplitLine
          ? txnId(splitParentByChild.get(t.transferPairTxnId as number) as number)
          : t.transferPairTxnId != null ? txnId(t.transferPairTxnId) : undefined,
        linkedTransferSplitId: partnerIsSplitLine
          ? splitLineIdByChild.get(t.transferPairTxnId as number)
          : undefined,
      } as Transaction);
      counts.transfers++;
      counts.imported++;
      continue;
    }

    if (t.role === 'splitParent') {
      const kids = childrenByParent.get(t.id) ?? [];
      const parentAmount = toDecimal(t.amount);
      let childAmounts = kids.map(k => toDecimal(k.amount));
      let childSum = childAmounts.reduce((s, a) => s.plus(a), toDecimal(0));

      // Sign-flip artifact (Money liability accounts): children carry the
      // parent's magnitude with inverted sign. Negate them so they sum to the
      // parent — the category breakdown is right, only the sign convention
      // differed.
      if (!childSum.equals(parentAmount) && childSum.equals(parentAmount.negated()) && !parentAmount.isZero()) {
        childAmounts = childAmounts.map(a => a.negated());
        childSum = childSum.negated();
        signFlipped++;
      }

      const parentAppId = txnId(t.id);
      transactions.push({
        id: parentAppId,
        ...baseFields(t),
        amount: toNumber(t.amount),
        type: parentAmount.isNegative() ? 'expense' : 'income',
        category: '',
        isSplit: true,
      } as Transaction);

      let seq = 0;
      kids.forEach((k, i) => {
        // Money sometimes records a split line worth nothing at all. It moves no
        // money, the schema forbids it (transaction_splits_amount_nonzero), and
        // dropping it cannot change what the split sums to — adding zero never
        // did. Counted, not silently swallowed.
        if (childAmounts[i].isZero()) {
          zeroLines++;
          return;
        }
        // A transfer line links to its counterpart transaction — but only when
        // that counterpart is a real top-level row (never another split line).
        const isLinkedLeg =
          k.isTransferLine === true &&
          k.linkAccountId != null &&
          k.transferPairTxnId != null &&
          !splitChildIds.has(k.transferPairTxnId);
        // Its partner was left out for its date: the unmatched-leg shape of
        // 20260720120000, `transferAccountId` with no link, which the Transfer
        // Links sweep offers to match once the other side is in the register.
        const isOneSidedLeg =
          !isLinkedLeg && k.linkAccountId != null && oneSidedLines.has(k.id);
        splits.push({
          id: splitId(t.id, ++seq),
          transactionId: parentAppId,
          category: lineCategory(k),
          amount: childAmounts[i].toNumber(),
          memo: k.memo || undefined,
          sortOrder: seq,
          ...(isLinkedLeg
            ? {
                transferAccountId: acctId(k.linkAccountId as number),
                linkedTransferId: txnId(k.transferPairTxnId as number),
              }
            : isOneSidedLeg
              ? { transferAccountId: acctId(k.linkAccountId as number) }
              : {}),
        });
        counts.splitLines++;
      });

      // Genuine partial split (Money never recorded the rest): add an
      // "Unassigned" line for the remainder so the split still sums to the
      // parent total — nothing invented, just made explicit.
      const remainder = parentAmount.minus(childSum);
      if (!remainder.isZero()) {
        splits.push({
          id: splitId(t.id, ++seq),
          transactionId: parentAppId,
          category: UNASSIGNED_CAT_ID,
          amount: remainder.toNumber(),
          sortOrder: seq,
        });
        counts.splitLines++;
        remainderLines++;
      }

      counts.splitTransactions++;
      counts.imported++;
      continue;
    }

    // standalone
    const amount = toNumber(t.amount);
    transactions.push({
      id: txnId(t.id),
      ...baseFields(t),
      amount,
      type: amount < 0 ? 'expense' : 'income',
      category: resolveCategory(t.categoryId),
    } as Transaction);
    counts.standalone++;
    counts.imported++;
  }

  const simplifications: string[] = [];
  if (remainderLines > 0) {
    simplifications.push(
      `${remainderLines} split(s) that MS Money left partially uncategorised now carry an "Unassigned (MS Money import)" line for the remainder, so every split sums to its exact total.`
    );
  }
  if (signFlipped > 0) {
    simplifications.push(
      `${signFlipped} split(s) in liability accounts had their category-line signs corrected so the lines sum to the parent total.`
    );
  }
  if (splitLegTransfers > 0) {
    simplifications.push(
      `${splitLegTransfers} transfer(s) whose counterpart is a line inside a split are fully linked — the split line and the opposite transaction reference each other bidirectionally.`
    );
  }
  if (zeroLines > 0) {
    simplifications.push(
      `${zeroLines} split line(s) worth £0.00 were dropped — they move no money, so every split still sums to its exact total.`
    );
  }

  return { transactions, splits, counts, simplifications };
}

// ── Rows dated after today ────────────────────────────────────────────────────

/**
 * NO TRANSACTION DATED AFTER TODAY (owner, 1-2 Dec 2026; src/utils/futureDate).
 * Money keeps post-dated cheques and rows its owner entered ahead of time; a
 * transaction here records money that has moved, so such rows are LEFT OUT and
 * listed, exactly as the three statement importers leave theirs out. The cloud
 * database would refuse them anyway (20261202120000): this import writes as
 * the signed-in person, so one post-dated row would fail the whole migration.
 *
 * WHAT IS ONE THING, AND WHAT IS NOT:
 *   * A SPLIT is one transaction with one date: its parent and every line go
 *     or stay together, and it goes if any of them is dated after today.
 *   * A TRADE is one event: the row that buys or sells a security (TRN.hsec)
 *     and the cash leg Money's transfer link joins it to go or stay together,
 *     and the one whose own date has come is listed as 'joined'. Holdings
 *     cannot hold half a trade, and a cash leg with no trade behind it would be
 *     money that left for nothing. In Money both are written by the one
 *     investment form, on its one date, so they should never differ; this
 *     rule is for a file in which somebody made them.
 *   * A TRANSFER is NOT one thing (owner, 2 Dec 2026: "keep the past side").
 *     Its two sides may carry different dates (the app itself pairs legs up to
 *     TRANSFER_MATCH_WINDOW_DAYS apart, utils/transferMatch), a transfer does
 *     not have to be linked, and the side whose date has come is money that
 *     has moved, which the ledger must show. So only the side dated after
 *     today is left out; the other is written as a transfer with no other side
 *     yet: type 'transfer', the other account's To/From category, and its
 *     `transferAccountId`, with no link, the shape every imported one-sided leg
 *     already has. Its link is cut HERE (`transferPairTxnId` cleared), so the
 *     transform below writes no reference to a row that is not there. The left
 *     out side is listed with the account its other half went into.
 *     That holds across a split: a past split whose line is a transfer to a
 *     later row is kept, the line becoming the app's unmatched split leg (its
 *     To/From category and `transferAccountId`, no link: the model of
 *     20260720120000); a later split whose line pairs with a past row goes
 *     whole, and the past row stays, one-sided.
 *
 * EVERYTHING DERIVED FROM THE ROWS FOLLOWS WHAT IS KEPT:
 *   * an account's `reconstructedBalance` (opening + every row, the reader's
 *     sum) loses exactly the rows left out, so the balance written agrees with
 *     the rows written, kept past sides included, instead of quietly holding
 *     money no row explains. The OPENING balance is Money's own figure and is
 *     never touched: it absorbs nothing;
 *   * the earliest-transaction date that dates an opening balance, and the
 *     To/From categories, are worked out from the kept rows only.
 *
 * "Today" is the local day of the import's own instant (`nowIso`), so the
 * transform stays a pure function of its inputs and every engine (cloud,
 * browser store, desktop file) is handed the same plan.
 */
function setAsideRowsAfterToday(
  exp: MnyExport,
  today: string
): { kept: MnyExport; leftOut: MsMoneyLeftOutRow[]; oneSidedLines: Set<number> } {
  const byId = new Map<number, MnyTransaction>(exp.transactions.map(t => [t.id, t]));
  const isLater = (t: MnyTransaction): boolean => t.date != null && isAfterToday(t.date, today);

  // Union-find over what is ONE THING: a split with its lines, and a trade
  // with its cash leg. A transfer link alone never joins.
  const parent = new Map<number, number>();
  const find = (id: number): number => {
    let root = id;
    while (parent.has(root) && parent.get(root) !== root) root = parent.get(root) as number;
    parent.set(id, root);
    return root;
  };
  const join = (a: number, b: number): void => {
    if (!byId.has(a) || !byId.has(b)) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const isTrade = (t: MnyTransaction): boolean => t.securityId != null;
  for (const t of exp.transactions) {
    find(t.id);
    if (t.role === 'splitChild' && t.splitParentId != null) join(t.id, t.splitParentId);
    const partner = t.transferPairTxnId != null ? byId.get(t.transferPairTxnId) : undefined;
    if (partner && (isTrade(t) || isTrade(partner))) join(t.id, partner.id);
  }

  const laterGroups = new Set<number>();
  for (const t of exp.transactions) {
    if (isLater(t)) laterGroups.add(find(t.id));
  }
  if (laterGroups.size === 0) return { kept: exp, leftOut: [], oneSidedLines: new Set() };
  const isLeftOut = (id: number): boolean => laterGroups.has(find(id));

  const accountName = new Map<number, string>(exp.accounts.map(a => [a.id, a.name]));
  const accountCurrency = new Map<number, string>(exp.accounts.map(a => [a.id, a.currencyCode || 'GBP']));
  const payeeName = new Map<number, string>(exp.payees.map(p => [p.id, p.name]));
  const nameOfAccount = (id: number): string => accountName.get(id) ?? `Account ${id}`;
  const removedByAccount = new Map<number, DecimalInstance>();
  const leftOut: MsMoneyLeftOutRow[] = [];
  const kept: MnyTransaction[] = [];
  const oneSidedLines = new Set<number>();

  /** The account a left-out row's (or its split lines') KEPT transfer partner is in. */
  const keptPartnerAccount = (t: MnyTransaction): string | undefined => {
    const members = t.role === 'splitParent'
      ? exp.transactions.filter(c => c.role === 'splitChild' && c.splitParentId === t.id)
      : [t];
    for (const m of members) {
      const partner = m.transferPairTxnId != null ? byId.get(m.transferPairTxnId) : undefined;
      if (partner && !isLeftOut(partner.id)) return nameOfAccount(partner.accountId);
    }
    return undefined;
  };

  for (const t of exp.transactions) {
    if (!isLeftOut(t.id)) {
      // Kept. If its transfer partner was left out, the link is cut here so
      // nothing written points at a row that is not there; the row stays a
      // transfer (or a transfer line) with no other side yet.
      const partnerGone = t.transferPairTxnId != null && isLeftOut(t.transferPairTxnId);
      if (partnerGone && t.role === 'splitChild') oneSidedLines.add(t.id);
      kept.push(partnerGone ? { ...t, transferPairTxnId: null } : t);
      continue;
    }
    // A split line's money is inside its parent's amount, which is what the
    // reader summed; so only top-level rows move a balance or are listed.
    if (t.role === 'splitChild') continue;
    removedByAccount.set(
      t.accountId,
      (removedByAccount.get(t.accountId) ?? toDecimal(0)).plus(toDecimal(t.amount))
    );
    const payee = t.payeeId != null ? payeeName.get(t.payeeId) : undefined;
    const otherSide = keptPartnerAccount(t);
    leftOut.push({
      date: t.date ?? '',
      account: nameOfAccount(t.accountId),
      payee: (payee && payee.trim()) || (t.memo && t.memo.trim()) || 'Imported transaction',
      amount: t.amount,
      currency: accountCurrency.get(t.accountId) ?? 'GBP',
      // A split goes because one of its own parts is later; only half of a
      // trade can go for its partner's date.
      reason: isLater(t) || t.role === 'splitParent' ? 'own-date' : 'joined',
      ...(otherSide !== undefined ? { otherSideImportedIn: otherSide } : {}),
    });
  }

  leftOut.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.account < b.account ? -1 : a.account > b.account ? 1 : 0));

  const accounts = exp.accounts.map(a => {
    const removed = removedByAccount.get(a.id);
    return removed === undefined
      ? a
      : { ...a, reconstructedBalance: toDecimal(a.reconstructedBalance).minus(removed).toFixed(2) };
  });

  return { kept: { ...exp, accounts, transactions: kept }, leftOut, oneSidedLines };
}

// ── Top level ─────────────────────────────────────────────────────────────────

/**
 * A "To/From <account>" transfer category for every account that appears as a
 * transfer counterpart — mirroring the app's account-managed transfer
 * categories, so imported transfers read "To/From <account>" and populate the
 * Transfer Categories section.
 */
function buildTransferCategories(
  mnyAccounts: MnyAccount[],
  transactions: MnyTransaction[]
): { categories: Category[]; byAccount: Map<number, string> } {
  const nameById = new Map<number, MnyAccount>(mnyAccounts.map(a => [a.id, a]));
  const targets = new Set<number>();
  for (const t of transactions) {
    // Targets come from both standalone transfers AND split lines that are
    // themselves transfers — each needs its counterpart's To/From category.
    if (t.linkAccountId != null && (t.role === 'transfer' || (t.role === 'splitChild' && t.isTransferLine))) {
      targets.add(t.linkAccountId);
    }
  }
  const categories: Category[] = [];
  const byAccount = new Map<number, string>();
  for (const hacct of targets) {
    const acct = nameById.get(hacct);
    if (!acct) continue;
    const id = transferCatId(hacct);
    byAccount.set(hacct, id);
    categories.push({
      id,
      name: `To/From ${acct.name}`,
      type: 'both',
      level: 'detail',
      parentId: 'type-transfer',
      isTransferCategory: true,
      accountId: acctId(hacct),
      isActive: !acct.closed,
    });
  }
  return { categories, byAccount };
}

export function transformMsMoneyExport(file: MnyExport, nowIso: string): MsMoneyImportResult {
  // Before anything else reads the rows, so every figure below is worked out
  // from what is actually written. See setAsideRowsAfterToday.
  const { kept: exp, leftOut, oneSidedLines } = setAsideRowsAfterToday(file, todayIsoDay(new Date(nowIso)));

  // Earliest ISO date per account (yyyy-MM-dd sorts lexically = chronologically).
  // Split children share their parent's date and are consumed into it, so they
  // are skipped — matching the transactions the read-time resolver would see.
  const firstTxnByAccount = new Map<number, string>();
  for (const t of exp.transactions) {
    if (t.role === 'splitChild' || t.date == null) continue;
    const existing = firstTxnByAccount.get(t.accountId);
    if (existing === undefined || t.date < existing) firstTxnByAccount.set(t.accountId, t.date);
  }
  const { accounts, cashPairs } = transformAccounts(exp.accounts, nowIso, firstTxnByAccount);
  const { categories, hiddenCount, deletedAccountTransfers } = transformCategories(exp.categories);
  const transfer = buildTransferCategories(exp.accounts, exp.transactions);
  categories.push(...transfer.categories);
  const { transactions, splits, counts, simplifications } = transformTransactions(exp, transfer.byAccount, oneSidedLines);

  // Said out loud rather than done quietly: the flag changes which line of every
  // report these transactions appear on, and the user should learn that here
  // instead of wondering later why a category is missing from their expenses.
  if (deletedAccountTransfers > 0) {
    simplifications.push(
      `${deletedAccountTransfers} Microsoft Money "Xfer to/from Deleted Account" categor${deletedAccountTransfers === 1 ? 'y is' : 'ies are'} filed as adjustments. ` +
      'These hold transfers whose other account was deleted in Money — money that moved but was neither earned nor spent — ' +
      'so they are reported under gains, losses and adjustments instead of counting towards income or expenses.'
    );
  }

  const summary: MsMoneyImportSummary = {
    accounts: {
      total: accounts.length,
      open: accounts.filter(a => a.isActive !== false).length,
      closed: accounts.filter(a => a.isActive === false).length,
      investmentCashPairs: cashPairs,
    },
    categories: {
      subs: categories.filter(c => c.level === 'sub').length,
      details: categories.filter(c => c.level === 'detail').length,
      hidden: hiddenCount,
    },
    transactions: counts,
    simplifications,
    leftOutAfterToday: leftOut,
  };

  return { accounts, categories, transactions, transactionSplits: splits, summary };
}
