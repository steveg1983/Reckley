//! An account's yearly interest rate: a percentage, and NOT money.
//!
//! # What it is
//!
//! The figure the owner types on a loan or a mortgage in Account Settings: 4.5
//! means 4.5% a year (`supabase/migrations/20261203150000_account_interest_rate.sql`,
//! the owner's "Loans: interest rate, payoff projection"). The app reads it to
//! estimate a payoff; nothing posts interest from it and no balance reads it.
//! `None` is "not said", and zero is a real rate (an interest-free loan), so the
//! two never share a value.
//!
//! # Why a type of its own
//!
//! For the reason [`crate::scaled`] gives one scale out: a [`crate::money::Money`]
//! holding a percentage would be eligible for every arithmetic this crate keeps
//! for amounts. This type has no arithmetic at all; it is parsed, stored, read
//! back and rendered.
//!
//! # Four places, as the cloud's `numeric(7,4)`
//!
//! Stored in `accounts.interest_rate_e4` as ten-thousandths of a percent (4.5%
//! is 45000), parsed and rendered by [`crate::scaled`]'s grammar at four
//! places. The wire form is ALWAYS four places, `"4.5000"`, because that is
//! what `numeric(7,4)::text` prints and the differential harness compares the
//! two engines as text.
//!
//! # Refused, by name, where the cloud rounds or refuses
//!
//! * **A fifth decimal place** is refused (`interest_rate_not_representable`).
//!   `numeric(7,4)` ROUNDS it and says nothing; this is M-1's ruling (refuse
//!   rather than round) at this column's scale, and the harness declares it.
//! * **Below 0 or above 100** is refused (`interest_rate_out_of_range`). The
//!   cloud's CHECK refuses the same figures; here the refusal comes first, so
//!   it names the field rather than a constraint.
//! * **A JSON number** is refused (`interest_rate_must_be_a_string`), for
//!   `Money`'s reason: by the time a parser has read one it is a binary float.

use std::fmt;

use serde::de::{self, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::scaled::{parse_at, render_at, ScaledError};

/// Decimal places a rate is counted in: `numeric(7,4)`.
pub const RATE_DIGITS: usize = 4;

/// 100%, in ten-thousandths: the cloud's `interest_rate <= 100`.
pub const RATE_CEILING: i64 = 1_000_000;

/// Every machine code this boundary can refuse with, recovered from serde's
/// prose by [`crate::command`] the way [`crate::money::BOUNDARY_CODES`] is.
pub const RATE_BOUNDARY_CODES: [&str; 4] = [
    "interest_rate_must_be_a_string",
    "interest_rate_not_representable",
    "interest_rate_out_of_range",
    "interest_rate_malformed",
];

/// A yearly interest rate, in ten-thousandths of a percent.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct InterestRate(i64);

impl InterestRate {
    /// Wrap a count already trusted: a value read back out of the column, or a
    /// literal in a test.
    #[must_use]
    pub const fn from_raw(raw: i64) -> Self {
        Self(raw)
    }

    /// The raw count, for binding straight into SQL.
    #[must_use]
    pub const fn raw(self) -> i64 {
        self.0
    }

    /// Parse a plain decimal percentage, held to four places and to 0..=100.
    ///
    /// # Errors
    /// The machine code and the sentence, ready for a refusal.
    pub fn parse(text: &str) -> Result<Self, (&'static str, String)> {
        let raw = parse_at(text, RATE_DIGITS).map_err(|error| match error {
            ScaledError::Malformed => (
                "interest_rate_malformed",
                format!(
                    "interest_rate must be a plain decimal percentage such as \"4.5\" \
                     (no % sign, no exponent): {text:?}"
                ),
            ),
            ScaledError::TooPrecise => (
                "interest_rate_not_representable",
                format!(
                    "interest_rate {text} has more than four decimal places; this ledger keeps \
                     a rate to four and will not round one on your behalf"
                ),
            ),
            ScaledError::OutOfRange => out_of_range(text),
        })?;
        if (0..=RATE_CEILING).contains(&raw) {
            Ok(Self(raw))
        } else {
            Err(out_of_range(text))
        }
    }

    /// Render at exactly four places, the shape `numeric(7,4)::text` prints.
    #[must_use]
    pub fn to_decimal_string(self) -> String {
        render_at(self.0, RATE_DIGITS)
    }
}

fn out_of_range(text: &str) -> (&'static str, String) {
    (
        "interest_rate_out_of_range",
        format!("interest_rate must be from 0 to 100 (a percentage a year): {text}"),
    )
}

impl fmt::Debug for InterestRate {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "InterestRate({})", self.to_decimal_string())
    }
}

impl Serialize for InterestRate {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_decimal_string())
    }
}

struct InterestRateVisitor;

impl Visitor<'_> for InterestRateVisitor {
    type Value = InterestRate;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a decimal string such as \"4.5\"")
    }

    fn visit_str<E: de::Error>(self, value: &str) -> Result<InterestRate, E> {
        InterestRate::parse(value).map_err(|(code, message)| E::custom(format!("{code}: {message}")))
    }

    fn visit_f64<E: de::Error>(self, _value: f64) -> Result<InterestRate, E> {
        Err(E::custom(
            "interest_rate_must_be_a_string: an interest rate may not be a JSON number, which is \
             a binary float by the time it is read. Send \"4.5\".",
        ))
    }

    fn visit_i64<E: de::Error>(self, _value: i64) -> Result<InterestRate, E> {
        self.visit_f64(0.0)
    }

    fn visit_u64<E: de::Error>(self, _value: u64) -> Result<InterestRate, E> {
        self.visit_f64(0.0)
    }
}

impl<'de> Deserialize<'de> for InterestRate {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(InterestRateVisitor)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    fn code_of(text: &str) -> &'static str {
        InterestRate::parse(text).expect_err("refused").0
    }

    #[test]
    fn four_places_survive_the_round_trip_and_leave_as_numeric_7_4_prints_them() {
        for (text, printed) in [
            ("4.5", "4.5000"),
            ("0", "0.0000"),
            ("0.0001", "0.0001"),
            ("100", "100.0000"),
            ("12.3456", "12.3456"),
        ] {
            let rate = InterestRate::parse(text).expect("a rate");
            assert_eq!(rate.to_decimal_string(), printed, "{text}");
            assert_eq!(InterestRate::parse(printed).expect("again"), rate);
        }
        assert_eq!(InterestRate::parse("4.5").expect("a rate").raw(), 45_000);
    }

    #[test]
    fn zero_is_a_rate_and_negative_zero_is_zero() {
        assert_eq!(InterestRate::parse("0").expect("zero").raw(), 0);
        assert_eq!(InterestRate::parse("-0.0").expect("zero").raw(), 0);
    }

    #[test]
    fn a_fifth_decimal_place_is_refused_rather_than_rounded() {
        assert_eq!(code_of("4.12345"), "interest_rate_not_representable");
    }

    #[test]
    fn below_nothing_and_above_one_hundred_are_refused_by_name() {
        assert_eq!(code_of("-0.0001"), "interest_rate_out_of_range");
        assert_eq!(code_of("100.0001"), "interest_rate_out_of_range");
        assert_eq!(code_of("99999999999999999999"), "interest_rate_out_of_range");
    }

    #[test]
    fn the_grammar_is_the_scaled_grammar() {
        for text in ["", "4.5%", "+4.5", "4e1", "4,5", "4.", "."] {
            assert_eq!(code_of(text), "interest_rate_malformed", "{text}");
        }
    }

    #[test]
    fn a_json_number_is_refused_and_a_string_is_read() {
        let refusal = serde_json::from_str::<InterestRate>("4.5").expect_err("a number");
        assert!(refusal.to_string().contains("interest_rate_must_be_a_string"), "{refusal}");
        assert_eq!(
            serde_json::from_str::<InterestRate>("\"4.5\"").expect("a string").raw(),
            45_000
        );
        assert_eq!(serde_json::to_string(&InterestRate::from_raw(45_000)).expect("out"), "\"4.5000\"");
    }
}
