//! TS-I7 / TS-I6 — "is this statement row already in the register?"
//!
//! Port of `src/utils/statementDuplicates.ts`, the one rule the three statement
//! importers (OFX, QIF, CSV) share since the owner's ruling of 2 Dec 2026.
//! Nothing here writes anything and nothing here decides anything either: it
//! reports three tiers, and the caller chooses.
//!
//! # Three tiers, because they are not equally certain
//!
//! A file row is compared only with held rows IN THE SAME ACCOUNT.
//!
//! 1. **certain**: FITID on both sides, the bank's own per-transaction id
//!    saying "this is the same transaction". Proof, and TS-I6 says it is never
//!    overridable by an "import anyway" tick.
//! 2. **close**: the same amount to the exact penny, dates 0 or 1 calendar day
//!    apart ([`CLOSE_MATCH_DAYS`]), whatever the words say. A duplicate.
//! 3. **possible**: the same amount to the exact penny, dates 2 or 3 calendar
//!    days apart ([`POSSIBLE_MATCH_DAYS`]). For a person to decide.
//!
//! The FITID pass runs first and claims its rows first, so a pairing the bank
//! named can never be broken up by the weaker rule.
//!
//! # A held row entered from an expected item (owner, 2 Dec 2026)
//!
//! A held row whose `origin` is `expected` was entered with "Enter it now" on
//! a date the person chose, so the bank's row for the same money may sit a few
//! days from it. For such a row only, between the next-day pass and the
//! two-day pass ([`EXPECTED_ENTRY_MATCH_DAYS`]):
//!
//! * the same amount 2 to 5 days apart, with no other reading (this file row
//!   has no other such entered row and no ordinary row 2 or 3 days away at the
//!   same amount, and the entered row has no other such file row), is `close`,
//!   basis [`MatchBasis::ExpectedEntry`];
//! * anything less certain, and the same words with the amount out by pennies
//!   (up to [`EXPECTED_ENTRY_PENNIES`]), is `possible`, basis
//!   [`MatchBasis::ExpectedDoubt`], which the importers import unless the
//!   person leaves it out.
//!
//! Rows of any other origin keep the rule above exactly.
//!
//! # Paired across the whole file, nearest date first
//!
//! The amount rule runs as four passes, one per day gap (0, 1, 2, 3), each over
//! the WHOLE file and only over what earlier passes left unclaimed. Within a
//! pass the pairs whose wording agrees best are taken first
//! ([`wording_affinity`], ordered exactly; see [`super::text::Score`] for why
//! that order is the TypeScript's float order, ties included), and ties go to
//! file order, then register order. A row-at-a-time pairing let a fee listed
//! first claim the held row its neighbour actually was; this is the fix the
//! TypeScript's header records.
//!
//! # Why description cannot be a gate, and is not
//!
//! The two sides of a real pair look like this (shapes, not anyone's statement):
//!
//! ```text
//! already held                     | in the file
//! ---------------------------------+-------------------------------------
//! Sweep Transfer from account 5566 | Sweep Transfer from account 55667788
//! Direct Debit - STREAMCO          | Direct Debit - STREAMCO  0011002233
//! Nadia                            | Immediate Faster Payment (Online) to…
//! ```
//!
//! Held descriptions are truncated by whatever wrote them, and users rename
//! payees to something they will recognise a year later. The third row shares
//! not one token with its own other half. Requiring the descriptions to agree —
//! or merely to be similar — misses most true duplicates, so similarity RANKS
//! and never gates.
//!
//! # Why genuine same-day same-amount pairs survive
//!
//! Two £20 cash withdrawals on one day is a real thing. Matching is strictly
//! 1:1: each held row is claimed by at most one file row and each file row
//! claims at most one held row. If the register holds ONE £20
//! withdrawal and the file carries TWO, exactly one is flagged and the other
//! imports. The count of flagged rows can never exceed the count of held rows
//! that could account for them.
//!
//! # What the port changes, and it is one thing
//!
//! `exactPence` disappears. In the TypeScript it is a defence —
//! `toDecimal(amount).times(100).round().toNumber()` — because `amount` is a
//! double and `===` on two doubles is not a comparison of two amounts of money.
//! Here the amount is a [`Money`], which is already an `i64` count of minor
//! units, so the defence has nothing to defend against and the comparison is
//! `==` on two integers. A defence replaced by a type is the only kind of
//! simplification this port is allowed to make.
//!
//! It has a visible edge, and it is DECLARED rather than hidden: `exactPence`
//! *rounds* a three-decimal amount (`-12.345` → `-1235` minor, half away from
//! zero) and [`Money::parse`](crate::money::Money::parse) *refuses* it. So a
//! statement quoting sub-penny amounts is deduplicated by the TypeScript and
//! refused outright by this port. That is the same divergence
//! `crate::money` already declares against both Postgres and the TypeScript
//! money boundary, arriving at a third site; the differential lane pins both
//! sides of it.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use super::day::Day;
use super::text::{description_similarity, wording_affinity, Score};
use crate::money::Money;

/// Dates this many calendar days apart, or fewer, are a `close` match.
pub const CLOSE_MATCH_DAYS: i64 = 1;

/// Dates more than [`CLOSE_MATCH_DAYS`] and up to this many apart are
/// `possible`. Feeds post on the settlement date while a hand-entered or
/// Money-sourced row carries the transaction date; three days is what
/// `findFeedOverlap` settled on for the same reason.
pub const POSSIBLE_MATCH_DAYS: i64 = 3;

/// How far either side a row entered from an expected item is still the same
/// money.
pub const EXPECTED_ENTRY_MATCH_DAYS: i64 = 5;

/// How many minor units an entered row in the same words may be out by and
/// still be asked about.
pub const EXPECTED_ENTRY_PENNIES: i64 = 99;

/// A row arriving from the file. Identified by its position in the list.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IncomingRow {
    /// The file's date for this row, as text. Unreadable text is a real input.
    #[serde(default)]
    pub date: Option<String>,
    /// Signed amount.
    pub amount: Money,
    /// What the file calls it.
    #[serde(default)]
    pub description: String,
    /// The file's FITID for this row, when it has one.
    #[serde(default)]
    pub fit_id: Option<String>,
}

/// A transaction the register already holds.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HeldRow {
    /// The register's own id.
    pub id: String,
    /// Which account it sits in. Rows outside the destination are never
    /// considered.
    pub account_id: String,
    /// The stored date, as text.
    #[serde(default)]
    pub date: Option<String>,
    /// Signed amount.
    pub amount: Money,
    /// What the register calls it — possibly what the user renamed it to.
    #[serde(default)]
    pub description: String,
    /// The stored notes, which is the ONLY place a FITID can be read back from.
    #[serde(default)]
    pub notes: Option<String>,
    /// Carried through only so the review list can say where the row came from.
    #[serde(default)]
    pub cleared: Option<bool>,
    /// Where the held row came from; only `expected` changes the rule.
    #[serde(default)]
    pub origin: Option<String>,
}

impl HeldRow {
    fn entered(&self) -> bool {
        self.origin.as_deref() == Some("expected")
    }
}

/// How the match was made.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum MatchBasis {
    /// The bank's own id, on both sides. Proof.
    #[serde(rename = "fitid")]
    FitId,
    /// Same account, exact pence, near date. Evidence.
    #[serde(rename = "amount-and-date")]
    AmountAndDate,
    /// Same account, exact pence, 2 to 5 days from a row entered from an
    /// expected item, with no other reading.
    #[serde(rename = "expected-entry")]
    ExpectedEntry,
    /// A match to a row entered from an expected item that is not clear enough
    /// to decide.
    #[serde(rename = "expected-doubt")]
    ExpectedDoubt,
}

/// One file row the register already holds, and the row it holds.
#[derive(Debug, Clone, Serialize)]
pub struct DuplicateMatch {
    /// Index into the `incoming` list — the file row that is already held.
    pub incoming_index: usize,
    /// The file's id for that row, when it has one.
    pub fit_id: Option<String>,
    /// The held row it matches.
    pub held_id: String,
    /// The held row's description, for the review list.
    pub held_description: String,
    /// The held row's day, or `None` when the register's own date is
    /// unreadable — which the FITID tier can reach and the amount tier cannot.
    pub held_date: Option<String>,
    /// The held row's amount.
    pub held_amount: Money,
    /// Whether the held row was already reconciled.
    pub held_cleared: bool,
    /// Which tier this is.
    pub basis: MatchBasis,
    /// Whole days between the two dates (0 = same day).
    pub day_gap: i64,
    /// 0–1 token overlap of the two descriptions. Display only.
    pub description_similarity: f64,
    /// 0–1, see [`wording_affinity`]. What decided this pairing over another;
    /// rendered here as the double the TypeScript holds.
    pub wording_affinity: f64,
}

/// Which rows of an incoming statement the register already holds.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlanStatementDuplicates {
    /// The destination. An empty one matches nothing: an import with no
    /// destination has no register to compare against.
    pub account_id: String,
    /// The file's rows, in file order.
    pub incoming: Vec<IncomingRow>,
    /// What the register holds. May be the whole register; only rows in
    /// `account_id` are ever considered.
    pub held: Vec<HeldRow>,
}

/// The three tiers, reported separately, each in file order.
#[derive(Debug, Clone, Serialize)]
pub struct PlanStatementDuplicatesResult {
    /// Proven duplicates — the bank's own id on both sides.
    pub certain: Vec<DuplicateMatch>,
    /// Same account, exact amount, 0 or 1 day apart. A duplicate.
    pub close: Vec<DuplicateMatch>,
    /// Same account, exact amount, 2 or 3 days apart. For a person to decide.
    pub possible: Vec<DuplicateMatch>,
}

/// The FITID this importer wrote into a transaction's notes, or nothing.
///
/// Port of `readFitId`, whose regular expression is
/// `/(?:^|\n)FITID:[ \t]*(\S+)[ \t]*(?:\r?$)/m`. Written as a scan rather than
/// with a regex engine because this crate has no regex dependency and does not
/// want one for eleven lines.
///
/// The anchoring is the point and is reproduced exactly: the tag must start a
/// line, and the id must be the whole of the rest of it. Without that,
/// `FITID: 123` would match a row whose id is `1234`, and every transaction in
/// a bank's sequential range would answer to its neighbours' queries.
#[must_use]
pub fn read_fit_id(notes: Option<&str>) -> Option<String> {
    let notes = notes?;
    // `(?:^|\n)` matches at the start of the string or immediately after a
    // newline, which is exactly the start of each `\n`-delimited segment.
    for line in notes.split('\n') {
        let Some(rest) = line.strip_prefix("FITID:") else {
            continue;
        };
        let rest = rest.trim_start_matches([' ', '\t']);
        // `\S+`, greedy but unable to cross whitespace.
        let id: String = rest.chars().take_while(|c| !c.is_whitespace()).collect();
        if id.is_empty() {
            continue;
        }
        let Some(tail) = rest.get(id.len()..) else {
            continue;
        };
        let tail = tail.trim_start_matches([' ', '\t']);
        // `[ \t]*(?:\r?$)` — with the `m` flag `$` sits at the end of the line,
        // so anything else after the id means this line is not a FITID line.
        if tail.is_empty() || tail == "\r" {
            return Some(id);
        }
    }
    None
}

/// A held row that is a candidate on amount, with its day resolved once.
struct Candidate<'a> {
    row: &'a HeldRow,
    day: Day,
}

fn day_of(text: Option<&str>) -> Option<Day> {
    text.and_then(Day::parse)
}

fn to_match(
    incoming_index: usize,
    incoming: &IncomingRow,
    held: &HeldRow,
    basis: MatchBasis,
    day_gap: i64,
) -> DuplicateMatch {
    DuplicateMatch {
        incoming_index,
        fit_id: incoming.fit_id.clone(),
        held_id: held.id.clone(),
        held_description: held.description.clone(),
        held_date: day_of(held.date.as_deref()).map(Day::to_iso),
        held_amount: held.amount,
        held_cleared: held.cleared == Some(true),
        basis,
        day_gap,
        description_similarity: description_similarity(&incoming.description, &held.description),
        wording_affinity: wording_affinity(&incoming.description, &held.description).to_f64(),
    }
}

/// One pairing a pass could take, with the key that orders it.
struct Pairing<'a> {
    index: usize,
    held: &'a HeldRow,
    affinity: Score,
    /// File order, then register order: the loops below run that way.
    order: usize,
}

/// Held rows by the FITID in their notes, in register order.
type ByFitId<'a> = BTreeMap<String, Vec<&'a HeldRow>>;
/// Held rows with a readable date, by exact minor units, in register order.
type ByAmount<'a> = BTreeMap<i64, Vec<Candidate<'a>>>;

/// The destination's held rows, indexed both ways.
fn index_held(command: &PlanStatementDuplicates) -> (ByFitId<'_>, ByAmount<'_>) {
    let mut by_fit_id: ByFitId<'_> = BTreeMap::new();
    let mut by_amount: ByAmount<'_> = BTreeMap::new();
    for row in &command.held {
        if row.account_id != command.account_id {
            continue;
        }
        if let Some(held_fit_id) = read_fit_id(row.notes.as_deref()) {
            by_fit_id.entry(held_fit_id).or_default().push(row);
        }
        // A row whose date cannot be read is a duplicate of nothing on the
        // amount tiers: it has no position on the calendar to compare, and
        // guessing one would pair it with whatever happened to share its
        // amount. It stays indexed by FITID, where the bank has already said
        // the two are the same and the date is not being used as evidence.
        if let Some(day) = day_of(row.date.as_deref()) {
            by_amount
                .entry(row.amount.minor())
                .or_default()
                .push(Candidate { row, day });
        }
    }
    (by_fit_id, by_amount)
}

/// Report which rows of an incoming statement the register already holds.
///
/// Neither input is mutated and nothing is decided: the caller chooses what to
/// do with each tier.
#[must_use]
pub fn plan_statement_duplicates(
    command: &PlanStatementDuplicates,
) -> PlanStatementDuplicatesResult {
    let mut certain: Vec<DuplicateMatch> = Vec::new();
    if command.account_id.is_empty() {
        return PlanStatementDuplicatesResult {
            certain,
            close: Vec::new(),
            possible: Vec::new(),
        };
    }

    let (by_fit_id, by_amount) = index_held(command);

    // Held ids already accounted for. Each may explain at most one file row.
    let mut claimed: BTreeSet<String> = BTreeSet::new();
    // File rows already explained.
    let mut matched: BTreeSet<usize> = BTreeSet::new();

    // ── The bank's own id, on both sides ────────────────────────────────────
    // First, so a FITID pair can never be broken up by the weaker rule below.
    for (index, row) in command.incoming.iter().enumerate() {
        let Some(fit_id) = row.fit_id.as_deref() else {
            continue;
        };
        // In INSERTION order, and the first unclaimed one: two held rows can
        // carry the same FITID, and which of them answers is part of the 1:1
        // guarantee rather than an accident.
        let Some(held) = by_fit_id
            .get(fit_id)
            .and_then(|rows| rows.iter().find(|held| !claimed.contains(&held.id)))
        else {
            continue;
        };
        claimed.insert(held.id.clone());
        matched.insert(index);
        let gap = match (day_of(row.date.as_deref()), day_of(held.date.as_deref())) {
            (Some(left), Some(right)) => left.gap(right),
            // `Number.isFinite(gap) ? gap : 0` — an unreadable date on either
            // side leaves the gap unstated rather than invented.
            _ => 0,
        };
        certain.push(to_match(index, row, held, MatchBasis::FitId, gap));
    }

    let incoming_days: Vec<Option<Day>> = command
        .incoming
        .iter()
        .map(|row| day_of(row.date.as_deref()))
        .collect();

    // ── Same account, exact pence, one day-gap at a time ───────────────────
    // Same day and next day; then the entered rows' wider match; then two and
    // three days.
    let mut state = PassState {
        claimed,
        matched,
        close: Vec::new(),
        possible: Vec::new(),
    };
    for gap in 0..=CLOSE_MATCH_DAYS {
        amount_pass(command, &by_amount, &incoming_days, gap, &mut state);
    }
    entered_passes(command, &by_amount, &incoming_days, &mut state);
    for gap in (CLOSE_MATCH_DAYS + 1)..=POSSIBLE_MATCH_DAYS {
        amount_pass(command, &by_amount, &incoming_days, gap, &mut state);
    }

    let PassState {
        mut close,
        mut possible,
        ..
    } = state;
    close.sort_by_key(|found| found.incoming_index);
    possible.sort_by_key(|found| found.incoming_index);
    PlanStatementDuplicatesResult {
        certain,
        close,
        possible,
    }
}

/// What the passes after the FITID one share: who is taken, and what was found.
struct PassState {
    claimed: BTreeSet<String>,
    matched: BTreeSet<usize>,
    close: Vec<DuplicateMatch>,
    possible: Vec<DuplicateMatch>,
}

/// One day-gap of the amount rule, over the whole file.
fn amount_pass(
    command: &PlanStatementDuplicates,
    by_amount: &ByAmount<'_>,
    incoming_days: &[Option<Day>],
    gap: i64,
    state: &mut PassState,
) {
    let PassState {
        claimed,
        matched,
        close,
        possible,
    } = state;
    {
        let mut pairings: Vec<Pairing<'_>> = Vec::new();
        for (index, row) in command.incoming.iter().enumerate() {
            if matched.contains(&index) {
                continue;
            }
            let Some(Some(day)) = incoming_days.get(index).copied() else {
                continue;
            };
            for candidate in by_amount.get(&row.amount.minor()).into_iter().flatten() {
                if claimed.contains(&candidate.row.id) || candidate.day.gap(day) != gap {
                    continue;
                }
                let order = pairings.len();
                pairings.push(Pairing {
                    index,
                    held: candidate.row,
                    affinity: wording_affinity(&row.description, &candidate.row.description),
                    order,
                });
            }
        }

        // Best wording first; ties by file order, then register order.
        pairings.sort_by(|left, right| {
            right
                .affinity
                .cmp(&left.affinity)
                .then(left.order.cmp(&right.order))
        });
        for pairing in pairings {
            if matched.contains(&pairing.index) || claimed.contains(&pairing.held.id) {
                continue;
            }
            let Some(row) = command.incoming.get(pairing.index) else {
                continue;
            };
            matched.insert(pairing.index);
            claimed.insert(pairing.held.id.clone());
            let found = to_match(pairing.index, row, pairing.held, MatchBasis::AmountAndDate, gap);
            if gap <= CLOSE_MATCH_DAYS {
                close.push(found);
            } else {
                possible.push(found);
            }
        }
    }
}

/// One file row's pairing with an entered row, and the key that picks the
/// one shown.
struct Edge<'a> {
    index: usize,
    held: &'a HeldRow,
    gap: i64,
    affinity: Score,
    order: usize,
}

/// The wider match for rows entered from an expected item. See the module
/// documentation.
#[allow(clippy::too_many_lines)]
fn entered_passes(
    command: &PlanStatementDuplicates,
    by_amount: &ByAmount<'_>,
    incoming_days: &[Option<Day>],
    state: &mut PassState,
) {
    let PassState {
        claimed,
        matched,
        close,
        possible,
    } = state;

    // The entered rows nobody has claimed, in register order.
    let entered: Vec<Candidate<'_>> = command
        .held
        .iter()
        .filter(|row| row.account_id == command.account_id && row.entered() && !claimed.contains(&row.id))
        .filter_map(|row| day_of(row.date.as_deref()).map(|day| Candidate { row, day }))
        .collect();
    if entered.is_empty() {
        return;
    }

    let mut edges_of: BTreeMap<usize, Vec<Edge<'_>>> = BTreeMap::new();
    let mut suitors: BTreeMap<&str, usize> = BTreeMap::new();
    let mut order = 0_usize;
    for (index, row) in command.incoming.iter().enumerate() {
        if matched.contains(&index) {
            continue;
        }
        let Some(Some(day)) = incoming_days.get(index).copied() else {
            continue;
        };
        for held in &entered {
            if held.row.amount.minor() != row.amount.minor() {
                continue;
            }
            let gap = held.day.gap(day);
            if gap <= CLOSE_MATCH_DAYS || gap > EXPECTED_ENTRY_MATCH_DAYS {
                continue;
            }
            edges_of.entry(index).or_default().push(Edge {
                index,
                held: held.row,
                gap,
                affinity: wording_affinity(&row.description, &held.row.description),
                order,
            });
            order = order.saturating_add(1);
            let count = suitors.entry(held.row.id.as_str()).or_insert(0);
            *count = count.saturating_add(1);
        }
    }

    // An ordinary held row 2 or 3 days away at the same money is a rival reading.
    let has_ordinary_rival = |index: usize, amount: i64| -> bool {
        let Some(Some(day)) = incoming_days.get(index).copied() else {
            return false;
        };
        by_amount.get(&amount).into_iter().flatten().any(|candidate| {
            let gap = candidate.day.gap(day);
            !candidate.row.entered()
                && !claimed.contains(&candidate.row.id)
                && gap > CLOSE_MATCH_DAYS
                && gap <= POSSIBLE_MATCH_DAYS
        })
    };

    // Decided in file order, every one against the same claims.
    let mut decided: Vec<(usize, &HeldRow, i64, MatchBasis)> = Vec::new();
    for (index, edges) in &edges_of {
        let Some(row) = command.incoming.get(*index) else {
            continue;
        };
        let only = edges.len() == 1
            && edges
                .first()
                .is_some_and(|edge| suitors.get(edge.held.id.as_str()).copied() == Some(1))
            && !has_ordinary_rival(*index, row.amount.minor());
        // Shown beside the nearest: nearest date, then the better words, then
        // register order.
        let Some(nearest) = edges.iter().min_by(|left, right| {
            left.gap
                .cmp(&right.gap)
                .then(right.affinity.cmp(&left.affinity))
                .then(left.order.cmp(&right.order))
        }) else {
            continue;
        };
        let basis = if only {
            MatchBasis::ExpectedEntry
        } else {
            MatchBasis::ExpectedDoubt
        };
        decided.push((nearest.index, nearest.held, nearest.gap, basis));
    }
    for (index, held, gap, basis) in decided {
        let Some(row) = command.incoming.get(index) else {
            continue;
        };
        matched.insert(index);
        let found = to_match(index, row, held, basis, gap);
        if basis == MatchBasis::ExpectedEntry {
            close.push(found);
        } else {
            possible.push(found);
        }
    }
    for edges in edges_of.values() {
        for edge in edges {
            claimed.insert(edge.held.id.clone());
        }
    }

    // The same words, an amount out by pennies: asked about, never decided.
    let mut near: Vec<(usize, &HeldRow, i64, usize)> = Vec::new();
    let mut near_order = 0_usize;
    for (index, row) in command.incoming.iter().enumerate() {
        if matched.contains(&index) {
            continue;
        }
        let Some(Some(day)) = incoming_days.get(index).copied() else {
            continue;
        };
        let minor = row.amount.minor();
        for held in &entered {
            if claimed.contains(&held.row.id) {
                continue;
            }
            let held_minor = held.row.amount.minor();
            let off = held_minor.abs_diff(minor);
            if off == 0
                || off > EXPECTED_ENTRY_PENNIES.unsigned_abs()
                || held_minor.signum() != minor.signum()
            {
                continue;
            }
            let gap = held.day.gap(day);
            if gap > EXPECTED_ENTRY_MATCH_DAYS {
                continue;
            }
            if !wording_affinity(&row.description, &held.row.description).is_whole() {
                continue;
            }
            near.push((index, held.row, gap, near_order));
            near_order = near_order.saturating_add(1);
        }
    }
    near.sort_by(|left, right| left.2.cmp(&right.2).then(left.3.cmp(&right.3)));
    for (index, held, gap, _) in near {
        if matched.contains(&index) || claimed.contains(&held.id) {
            continue;
        }
        let Some(row) = command.incoming.get(index) else {
            continue;
        };
        matched.insert(index);
        claimed.insert(held.id.clone());
        possible.push(to_match(index, row, held, MatchBasis::ExpectedDoubt, gap));
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::{plan_statement_duplicates, read_fit_id, PlanStatementDuplicatesResult};

    const ACCOUNT: &str = "current-account";

    /// `(date, amount, description)` file rows and `(id, account, date, amount,
    /// description)` held rows, as the bridge would receive them.
    fn plan(
        incoming: &[(&str, &str, &str)],
        held: &[(&str, &str, &str, &str, &str)],
    ) -> PlanStatementDuplicatesResult {
        let command = serde_json::json!({
            "account_id": ACCOUNT,
            "incoming": incoming.iter().map(|(date, amount, description)| serde_json::json!({
                "date": date, "amount": amount, "description": description,
            })).collect::<Vec<_>>(),
            "held": held.iter().map(|(id, account, date, amount, description)| serde_json::json!({
                "id": id, "account_id": account, "date": date, "amount": amount,
                "description": description,
            })).collect::<Vec<_>>(),
        });
        plan_statement_duplicates(&serde_json::from_value(command).expect("command"))
    }

    fn gaps(found: &[super::DuplicateMatch]) -> Vec<i64> {
        found.iter().map(|found| found.day_gap).collect()
    }

    fn pairs(found: &[super::DuplicateMatch]) -> Vec<(usize, String)> {
        found
            .iter()
            .map(|found| (found.incoming_index, found.held_id.clone()))
            .collect()
    }

    const SHOP: &str = "CARD PAYMENT TO CORNER SHOP";

    #[test]
    fn one_day_apart_is_close_and_two_days_apart_is_possible() {
        let held = [("shop", ACCOUNT, "2027-03-10", "-42.10", "Corner Shop")];
        let one = plan(&[("2027-03-11", "-42.10", SHOP)], &held);
        assert_eq!(gaps(&one.close), vec![1]);
        assert!(one.possible.is_empty());

        let two = plan(&[("2027-03-12", "-42.10", SHOP)], &held);
        assert!(two.close.is_empty());
        assert_eq!(gaps(&two.possible), vec![2]);
    }

    #[test]
    fn three_days_apart_is_possible_and_four_is_nothing() {
        let held = [("shop", ACCOUNT, "2027-03-10", "-42.10", "Corner Shop")];
        assert_eq!(gaps(&plan(&[("2027-03-07", "-42.10", SHOP)], &held).possible), vec![3]);
        let four = plan(&[("2027-03-06", "-42.10", SHOP)], &held);
        assert!(four.close.is_empty() && four.possible.is_empty());
    }

    #[test]
    fn never_matches_a_row_in_a_different_account() {
        let found = plan(
            &[("2027-03-10", "-42.10", SHOP), ("2027-03-12", "-42.10", SHOP)],
            &[
                ("elsewhere-a", "savings", "2027-03-10", "-42.10", "Corner Shop"),
                ("elsewhere-b", "savings", "2027-03-10", "-42.10", "Corner Shop"),
            ],
        );
        assert!(found.certain.is_empty() && found.close.is_empty() && found.possible.is_empty());
    }

    #[test]
    fn a_later_same_day_row_wins_its_match_over_an_earlier_row_a_day_away() {
        let found = plan(
            &[
                ("2027-05-22", "-2.00", "MONTHLY ACCOUNT FEE"),
                ("2027-05-21", "-2.00", "TOWN CAR PARK"),
            ],
            &[("parking", ACCOUNT, "2027-05-21", "-2.00", "Town car park")],
        );
        assert_eq!(pairs(&found.close), vec![(1, "parking".to_owned())]);
        assert_eq!(gaps(&found.close), vec![0]);
    }

    #[test]
    fn the_nearer_date_beats_the_better_words() {
        let found = plan(
            &[
                ("2027-05-23", "-2.00", "TOWN CAR PARK"),
                ("2027-05-22", "-2.00", "MONTHLY ACCOUNT FEE"),
            ],
            &[("parking", ACCOUNT, "2027-05-21", "-2.00", "Town car park")],
        );
        assert_eq!(pairs(&found.close), vec![(1, "parking".to_owned())]);
        assert!(found.possible.is_empty());
    }

    #[test]
    fn five_same_amount_rows_against_three_held_pair_by_their_wording() {
        let found = plan(
            &[
                ("2027-05-05", "10.00", "A WALKER , DINNER , FP 02/05/27"),
                ("2027-05-05", "10.00", "B FINCH , VIA MOBILE - PYMT"),
                ("2027-05-05", "10.00", "DUNN P & Q , HOLIDAY , VIA MOBILE"),
                ("2027-05-05", "10.00", "ROSE TALLIS , THEATRE , FP 02/05/27"),
                ("2027-05-05", "10.00", "IVY MARSH , FOOD , FP 02/05/27 0819"),
            ],
            &[
                ("dunn", ACCOUNT, "2027-05-05", "10.00", "PETRA DUNN"),
                ("tallis", ACCOUNT, "2027-05-05", "10.00", "ROSE TALLIS"),
                ("marsh", ACCOUNT, "2027-05-05", "10.00", "IVY MARSH"),
            ],
        );
        assert_eq!(
            pairs(&found.close),
            vec![
                (2, "dunn".to_owned()),
                (3, "tallis".to_owned()),
                (4, "marsh".to_owned()),
            ]
        );
        assert!(found.possible.is_empty());
    }

    #[test]
    fn ties_go_to_file_order_then_register_order() {
        let found = plan(
            &[("2027-03-10", "-42.10", SHOP), ("2027-03-10", "-42.10", SHOP)],
            &[
                ("first-held", ACCOUNT, "2027-03-10", "-42.10", "Corner Shop"),
                ("second-held", ACCOUNT, "2027-03-10", "-42.10", "Corner Shop"),
            ],
        );
        assert_eq!(
            pairs(&found.close),
            vec![(0, "first-held".to_owned()), (1, "second-held".to_owned())]
        );
    }

    #[test]
    fn equal_ratios_reached_two_ways_tie_and_register_order_breaks_it() {
        // 1 of 2 words against 2 of 4: the same score, so the first held row
        // in register order is taken. A field-by-field comparison of the two
        // counts would rank 2/4 higher and take the second.
        let found = plan(
            &[("2027-03-10", "-30.00", "ALPHA BETA")],
            &[
                ("one-of-two", ACCOUNT, "2027-03-10", "-30.00", "ALPHA GAMMA"),
                ("two-of-four", ACCOUNT, "2027-03-10", "-30.00", "ALPHA BETA GAMMA DELTA"),
            ],
        );
        assert_eq!(pairs(&found.close), vec![(0, "one-of-two".to_owned())]);
    }

    #[test]
    fn counts_one_to_one_across_the_tiers() {
        let found = plan(
            &[
                ("2027-03-10", "-42.10", SHOP),
                ("2027-03-11", "-42.10", SHOP),
                ("2027-03-12", "-42.10", SHOP),
            ],
            &[("shop", ACCOUNT, "2027-03-10", "-42.10", "Corner Shop")],
        );
        assert_eq!(pairs(&found.close), vec![(0, "shop".to_owned())]);
        assert!(found.possible.is_empty());
    }

    #[test]
    fn lists_possible_matches_in_file_order_each_held_row_used_once() {
        let found = plan(
            &[("2027-03-12", "-42.10", SHOP), ("2027-03-20", "-42.10", SHOP)],
            &[
                ("held-0", ACCOUNT, "2027-03-10", "-42.10", "Corner Shop"),
                ("held-1", ACCOUNT, "2027-03-18", "-42.10", "Corner Shop"),
            ],
        );
        assert!(found.close.is_empty());
        assert_eq!(
            pairs(&found.possible),
            vec![(0, "held-0".to_owned()), (1, "held-1".to_owned())]
        );
        assert_eq!(gaps(&found.possible), vec![2, 2]);
    }

    /// As [`plan`], with each held row's origin: `(id, date, amount,
    /// description, origin)`, all in [`ACCOUNT`].
    fn plan_with_origins(
        incoming: &[(&str, &str, &str)],
        held: &[(&str, &str, &str, &str, Option<&str>)],
    ) -> PlanStatementDuplicatesResult {
        let command = serde_json::json!({
            "account_id": ACCOUNT,
            "incoming": incoming.iter().map(|(date, amount, description)| serde_json::json!({
                "date": date, "amount": amount, "description": description,
            })).collect::<Vec<_>>(),
            "held": held.iter().map(|(id, date, amount, description, origin)| serde_json::json!({
                "id": id, "account_id": ACCOUNT, "date": date, "amount": amount,
                "description": description, "origin": origin,
            })).collect::<Vec<_>>(),
        });
        plan_statement_duplicates(&serde_json::from_value(command).expect("command"))
    }

    fn bases(found: &[super::DuplicateMatch]) -> Vec<(usize, String, super::MatchBasis)> {
        found
            .iter()
            .map(|found| (found.incoming_index, found.held_id.clone(), found.basis))
            .collect()
    }

    #[test]
    fn an_entered_row_is_the_same_money_up_to_five_days_away_and_no_further() {
        use super::MatchBasis::ExpectedEntry;
        let held = [("entered", "2027-02-07", "-20.00", "Window cleaner", Some("expected"))];
        let five = plan_with_origins(&[("2027-02-12", "-20.00", "WINDOW CLEANER LTD")], &held);
        assert_eq!(bases(&five.close), vec![(0, "entered".to_owned(), ExpectedEntry)]);
        assert_eq!(gaps(&five.close), vec![5]);
        assert!(five.possible.is_empty());

        let six = plan_with_origins(&[("2027-02-13", "-20.00", "WINDOW CLEANER LTD")], &held);
        assert!(six.close.is_empty() && six.possible.is_empty());

        // Any other origin, or none, keeps the three-day rule.
        let typed = plan_with_origins(
            &[("2027-02-11", "-20.00", "WINDOW CLEANER LTD")],
            &[("typed", "2027-02-07", "-20.00", "Window cleaner", Some("typed"))],
        );
        assert!(typed.close.is_empty() && typed.possible.is_empty());
    }

    #[test]
    fn any_doubt_about_an_entered_row_is_asked_and_never_decided() {
        use super::MatchBasis::ExpectedDoubt;
        // Two file rows for one entered row.
        let two_rows = plan_with_origins(
            &[("2027-02-10", "-20.00", ""), ("2027-02-11", "-20.00", "")],
            &[("entered", "2027-02-07", "-20.00", "Window cleaner", Some("expected"))],
        );
        assert!(two_rows.close.is_empty());
        assert_eq!(
            bases(&two_rows.possible),
            vec![(0, "entered".to_owned(), ExpectedDoubt), (1, "entered".to_owned(), ExpectedDoubt)]
        );

        // Two entered rows for one file row: shown beside the nearer.
        let two_entered = plan_with_origins(
            &[("2027-02-10", "-20.00", "")],
            &[
                ("early", "2027-02-06", "-20.00", "Window cleaner", Some("expected")),
                ("late", "2027-02-13", "-20.00", "Window cleaner", Some("expected")),
            ],
        );
        assert!(two_entered.close.is_empty());
        assert_eq!(bases(&two_entered.possible), vec![(0, "late".to_owned(), ExpectedDoubt)]);

        // An ordinary row two days away is a rival reading.
        let rival = plan_with_origins(
            &[("2027-02-10", "-20.00", "")],
            &[
                ("entered", "2027-02-05", "-20.00", "Window cleaner", Some("expected")),
                ("typed", "2027-02-12", "-20.00", "Window cleaner", None),
            ],
        );
        assert!(rival.close.is_empty());
        assert_eq!(bases(&rival.possible), vec![(0, "entered".to_owned(), ExpectedDoubt)]);
    }

    #[test]
    fn the_same_words_out_by_pennies_is_asked_and_by_a_pound_is_nothing() {
        use super::MatchBasis::ExpectedDoubt;
        let held = [("entered", "2027-02-07", "-20.00", "Window cleaner", Some("expected"))];
        let pennies = plan_with_origins(&[("2027-02-09", "-20.40", "CARD PAYMENT WINDOW CLEANER")], &held);
        assert!(pennies.close.is_empty());
        assert_eq!(bases(&pennies.possible), vec![(0, "entered".to_owned(), ExpectedDoubt)]);

        let pound = plan_with_origins(&[("2027-02-09", "-21.00", "CARD PAYMENT WINDOW CLEANER")], &held);
        assert!(pound.close.is_empty() && pound.possible.is_empty());
        let other_words = plan_with_origins(&[("2027-02-09", "-20.40", "CARD PAYMENT CORNER SHOP")], &held);
        assert!(other_words.close.is_empty() && other_words.possible.is_empty());
    }

    #[test]
    fn reads_the_id_the_ofx_importer_writes_and_only_a_whole_one() {
        assert_eq!(
            read_fit_id(Some("FITID: 2026060401\nCheck #: 1234")).as_deref(),
            Some("2026060401")
        );
        assert_eq!(
            read_fit_id(Some("Ref: 99\nFITID: ABC-123")).as_deref(),
            Some("ABC-123")
        );
        assert_eq!(read_fit_id(Some("FITID:ABC")).as_deref(), Some("ABC"));
        assert_eq!(read_fit_id(Some("FITID: ABC \r")).as_deref(), Some("ABC"));
        // Anchored: a longer id must not answer to a shorter query, or every
        // transaction in a bank's sequential range would match its neighbours.
        assert_ne!(read_fit_id(Some("FITID: 12345")).as_deref(), Some("1234"));
        assert_eq!(read_fit_id(Some("paid the FITID: 7 invoice")), None);
        assert_eq!(read_fit_id(Some("FITID: A B")), None);
        assert_eq!(read_fit_id(Some("FITID:")), None);
        assert_eq!(read_fit_id(Some("FITID:   ")), None);
        assert_eq!(read_fit_id(Some("")), None);
        assert_eq!(read_fit_id(None), None);
    }

    #[test]
    fn the_first_fitid_line_wins_and_a_broken_one_does_not_stop_the_scan() {
        // `.exec` returns the first match; a line that is not a FITID line is
        // skipped rather than ending the search.
        assert_eq!(
            read_fit_id(Some("FITID: A B\nFITID: GOOD")).as_deref(),
            Some("GOOD")
        );
        assert_eq!(
            read_fit_id(Some("FITID: FIRST\nFITID: SECOND")).as_deref(),
            Some("FIRST")
        );
    }
}
