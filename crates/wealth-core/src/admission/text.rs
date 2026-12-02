//! Description similarity — the one quantity in this crate that is a float, and
//! the reason that is not a contradiction.
//!
//! # It is a ranking signal and never a gate
//!
//! Both modules that use it say so in their own words.
//! `statementDuplicates.ts:39-53`: *"Description is a RANKING signal for tier 2
//! and never a gate"*. `feedOverlap.ts:28-31`: *"Description is a RANKING
//! signal, never a gate. Feed descriptions are the bank's raw strings
//! (`AMZNMktplace …`), Money's are payee names (`Amazon`); requiring them to
//! agree would miss most true duplicates."*
//!
//! The consequence of that sentence is what makes the float acceptable: no
//! amount of money changes hands because this number is 0.57 rather than 0.58.
//! What it decides is which of several rows *already qualifying on account,
//! exact pence and date* is offered as the pairing. Money never touches it —
//! [`crate::money::Money`] is an `i64` and this function cannot see one.
//!
//! `Cargo.toml` denies `clippy::float_arithmetic` for the whole crate. This is
//! the only module it is allowed in, in two small functions (the overlap here
//! and [`Score::to_f64`], which only RENDERS a score), and the allow is
//! deliberately not module-wide. The statement matcher's ORDERING of scores is
//! not float arithmetic at all: [`Score`] compares two counts exactly.
//!
//! # Why the float is copied rather than improved
//!
//! An exact rational would rank better in principle and would be *wrong* here:
//! the port has to break the same ties the same way. The comparison
//! `gap === bestGap && similarity > bestSimilarity` is an IEEE-754 comparison in
//! the TypeScript, so it is an IEEE-754 comparison here. Both sides divide two
//! small integers, which is the case where the two languages cannot disagree —
//! MEASURED: node and rustc print `0.5`, `0.6666666666666666`,
//! `0.5714285714285714`, `0.3333333333333333` and `0.2857142857142857`
//! character for character, because both render an f64 as its shortest
//! round-tripping decimal.

use std::collections::BTreeSet;

/// Alphanumeric word tokens, upper-cased; short noise words dropped.
///
/// The port of `text.toUpperCase().split(/[^A-Z0-9]+/).filter(t => t.length > 2)`.
///
/// The two halves of that expression disagree about Unicode on purpose, and the
/// disagreement is copied: `toUpperCase` is the full Unicode mapping (`é` → `É`,
/// `ß` → `SS`) and the character class is ASCII-only, so an accented letter ends
/// up as a *separator*. `CAFé FIXTURE` yields `{CAF, FIXTURE}` on both sides —
/// which is the same fixture, and the same answer, as the constraint harness's
/// `x1-upper-…` spec.
///
/// A token is ASCII by construction (it survived a filter that admits only
/// `A-Z0-9`), so JavaScript's UTF-16 `length` and Rust's byte `len` count the
/// same thing and the `> 2` threshold means the same thing in both.
fn tokens(text: &str) -> BTreeSet<String> {
    text.to_uppercase()
        .split(|character: char| {
            !(character.is_ascii_uppercase() || character.is_ascii_digit())
        })
        .filter(|token| token.len() > 2)
        .map(ToOwned::to_owned)
        .collect()
}

/// Jaccard overlap of the two token sets — 1 identical, 0 nothing in common.
///
/// Zero when either side has no usable token at all, which is the answer for a
/// blank description and for one made entirely of short words.
#[must_use]
// The one float in the crate. Every operand is a set cardinality bounded by the
// length of a description, so the casts cannot lose a digit and the subtraction
// cannot go negative (`shared` is counted out of `left`, so it is at most
// `min(left, right)` and the union is at least `max(left, right)`).
#[allow(
    clippy::float_arithmetic,
    clippy::cast_precision_loss,
    clippy::arithmetic_side_effects
)]
pub fn description_similarity(left_text: &str, right_text: &str) -> f64 {
    let left = tokens(left_text);
    let right = tokens(right_text);
    if left.is_empty() || right.is_empty() {
        return 0.0;
    }
    let shared = left.iter().filter(|token| right.contains(*token)).count();
    let union = left.len() + right.len() - shared;
    shared as f64 / union as f64
}

/// A score from 0 to 1 held as the two counts it was divided from, so it can be
/// ORDERED without float arithmetic.
///
/// # Why ordering a ratio here agrees with ordering the TypeScript's double
///
/// `wordingAffinity` in `statementDuplicates.ts` is `Math.max(a / b, c / d)`
/// and its pairs are sorted by `b.affinity - a.affinity`, a float comparison.
/// Here the same two counts are compared by cross-multiplying in `u128`. The
/// two orderings are the same ordering, including which pairs TIE:
///
/// * Equal ratios (`1/2` and `2/4`) are the same real number, and IEEE-754
///   division is correctly rounded, so both sides of the TypeScript produce the
///   same double and compare equal. Here they compare `Equal` too.
/// * Unequal ratios differ by at least `1 / (b * d)`. Both denominators are
///   counts of words in one description, far below 2^26, so that difference is
///   far wider than the spacing of doubles in [0, 1] (at most 2^-53): the two
///   doubles cannot collide, and they order as the ratios do.
///
/// So equality of scores is exact-ratio equality on both sides, decided by
/// division in the TypeScript and by cross-multiplication here.
#[derive(Debug, Clone, Copy)]
pub struct Score {
    numerator: u64,
    denominator: u64,
}

impl Score {
    const ZERO: Self = Self {
        numerator: 0,
        denominator: 1,
    };

    /// `numerator / denominator`; a zero denominator is the zero score.
    fn of(numerator: usize, denominator: usize) -> Self {
        match (u64::try_from(numerator), u64::try_from(denominator)) {
            (Ok(numerator), Ok(denominator)) if denominator > 0 => Self {
                numerator,
                denominator,
            },
            _ => Self::ZERO,
        }
    }

    /// The double the TypeScript holds for this score: the same division of
    /// the same two counts, so the same correctly rounded result.
    #[must_use]
    #[allow(clippy::float_arithmetic, clippy::cast_precision_loss)]
    pub fn to_f64(self) -> f64 {
        self.numerator as f64 / self.denominator as f64
    }

    /// Whether the score is exactly one: every word counted was found. The
    /// TypeScript asks `=== 1` of the same division, which is exact here.
    #[must_use]
    pub const fn is_whole(self) -> bool {
        self.denominator > 0 && self.numerator == self.denominator
    }
}

impl Ord for Score {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        let left = u128::from(self.numerator).saturating_mul(u128::from(other.denominator));
        let right = u128::from(other.numerator).saturating_mul(u128::from(self.denominator));
        left.cmp(&right)
    }
}

impl PartialOrd for Score {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for Score {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}

impl Eq for Score {}

/// How much a file line and a held row SOUND like the same payment: the key
/// that orders pairings within one pass of the statement matcher, never a
/// verdict.
///
/// Port of `wordingAffinity`: the better of the token overlap
/// ([`description_similarity`]) and the share of the held row's words found
/// whole in the file line. Returned as a [`Score`] so the matcher can order it
/// exactly; see there for why that order is the TypeScript's.
#[must_use]
pub fn wording_affinity(file_line: &str, held_description: &str) -> Score {
    let held = tokens(held_description);
    let line = tokens(file_line);
    if held.is_empty() || line.is_empty() {
        // The TypeScript's overlap is 0 here, and the share is 0 out of the
        // held words (or the held words are absent and the overlap answers).
        return Score::ZERO;
    }
    let found = held.iter().filter(|word| line.contains(*word)).count();
    let union = held.len().saturating_add(line.len()).saturating_sub(found);
    let overlap = Score::of(found, union);
    let share = Score::of(found, held.len());
    overlap.max(share)
}

#[cfg(test)]
// `float_cmp` is right about money and wrong here. These assertions compare a
// quotient of two small integers against a value the same division produced —
// which is exactly the case where IEEE-754 equality is total — and comparing
// with an epsilon instead would stop the tests from catching the thing they
// exist for: that node and rustc agree on the answer bit for bit.
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::float_cmp)]
mod tests {
    use super::{description_similarity, tokens, wording_affinity};

    #[test]
    fn scores_shared_words_and_ignores_case_and_punctuation() {
        assert!(description_similarity("Corner Shop", "CORNER SHOP LTD") > 0.5);
        assert_eq!(description_similarity("Corner Shop", "Fuel Station"), 0.0);
        // Short tokens are noise and are dropped, so an all-short string
        // scores 0 against itself.
        assert_eq!(description_similarity("a b c", "a b c"), 0.0);
    }

    #[test]
    fn a_renamed_payee_shares_nothing_with_the_banks_wording() {
        // The case the whole two-tier rule exists for: requiring the
        // descriptions to agree — or merely to be similar — would have missed
        // this pair and doubled the payment.
        assert_eq!(
            description_similarity(
                "Nadia",
                "Immediate Faster Payment (Online) to B EXAMPLE 07-FEB-2027"
            ),
            0.0
        );
    }

    #[test]
    fn wording_affinity_counts_the_held_words_found_whole_in_the_line() {
        // Token overlap alone dilutes a surname in a long line.
        let line = "DUNN P & Q , HOLIDAY , VIA MOBILE";
        assert!(description_similarity(line, "PETRA DUNN") < 0.5);
        assert_eq!(wording_affinity(line, "PETRA DUNN").to_f64(), 0.5);
        // Whole words only: a fragment is not the word.
        assert_eq!(wording_affinity("DUNNINGTON STORES", "PETRA DUNN").to_f64(), 0.0);
        assert_eq!(
            wording_affinity("Direct Debit - STREAMCO", "Direct Debit - STREAMCO").to_f64(),
            1.0
        );
        assert_eq!(wording_affinity("", "PETRA DUNN").to_f64(), 0.0);
        assert_eq!(wording_affinity("PETRA DUNN", "").to_f64(), 0.0);
    }

    #[test]
    fn equal_ratios_are_equal_scores_however_they_were_reached() {
        // 1 of 2 held words found, against 2 of 4: the same real number, which
        // the TypeScript's correctly rounded division also makes one double.
        let one_of_two = wording_affinity("ALPHA BETA", "ALPHA GAMMA");
        let two_of_four = wording_affinity("ALPHA BETA", "ALPHA BETA GAMMA DELTA");
        assert_eq!(one_of_two, two_of_four);
        assert_eq!(one_of_two.to_f64(), two_of_four.to_f64());
        assert!(wording_affinity("ALPHA BETA", "ALPHA BETA") > one_of_two);
    }

    #[test]
    fn an_accented_letter_splits_the_token_because_the_character_class_is_ascii() {
        let split: Vec<String> = tokens("CAFé FIXTURE").into_iter().collect();
        assert_eq!(split, vec!["CAF".to_owned(), "FIXTURE".to_owned()]);
    }

    #[test]
    fn the_quotients_render_exactly_as_javascript_renders_them() {
        // MEASURED against node 22.17.0 for the three descriptions the
        // statement fixtures actually produce.
        assert_eq!(
            format!("{}", description_similarity("Corner Shop", "CORNER SHOP LTD 4471")),
            "0.5"
        );
        assert_eq!(
            format!(
                "{}",
                description_similarity(
                    "Sweep Transfer from account 5566",
                    "Sweep Transfer from account 55667788"
                )
            ),
            "0.6666666666666666"
        );
        assert_eq!(
            format!(
                "{}",
                description_similarity(
                    "Direct Debit - TELCO LTD  447",
                    "Direct Debit - TELCO LTD  447221900-00007"
                )
            ),
            "0.5714285714285714"
        );
    }
}
