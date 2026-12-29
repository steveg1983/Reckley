//! `expected_items` and `expected_item_says` — what is expected, as stored.
//!
//! The owner's ruling (2 Dec 2026): "A prediction is never a transaction."
//! An expected item made by hand is not a row of `transactions`, is in no
//! balance, and cannot be ticked or reconciled; a say is the owner's word
//! about ONE occurrence (skip it, change its amount, put back one that was
//! dropped). Which occurrences a real row has met is derived by the app at
//! read time and never stored, so nothing here can drift from the ledger.
//!
//! Both tables are `20261202180000` in the cloud and version 5 of
//! `schema.sql` here. Money is an `INTEGER` of pennies, a positive magnitude
//! with a direction, in both engines.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::CoreResult;

/// The column list every item read selects, in the order `item_of` reads it.
const ITEM_COLUMNS: &str = "id, user_id, account_id, counterpart_account_id, description, \
     amount_minor, direction, category_id, first_date, repeats, ends_on, created_at, updated_at, \
     counterpart_amount_minor";

/// The column list every say read selects, in the order `say_of` reads it.
const SAY_COLUMNS: &str = "id, user_id, account_id, pattern_subject, expected_item_id, \
     occurrence_date, say, amount_minor, created_at, updated_at, counterpart_amount_minor";

/// One expected item made by hand, exactly as the table holds it.
#[derive(Debug, Clone, Serialize)]
pub struct ExpectedItemRow {
    /// Primary key.
    pub id: String,
    /// Owner.
    pub user_id: String,
    /// The account it is expected in.
    pub account_id: String,
    /// For an expected transfer, the other account.
    pub counterpart_account_id: Option<String>,
    /// What the person called it.
    pub description: String,
    /// Pennies, a positive magnitude.
    pub amount_minor: i64,
    /// `in` or `out`, in `account_id`.
    pub direction: String,
    /// Its category, if any. SET NULL when the category goes.
    pub category_id: Option<String>,
    /// The first date it is expected, YYYY-MM-DD.
    pub first_date: String,
    /// How it repeats.
    pub repeats: String,
    /// When it stops, if it does.
    pub ends_on: Option<String>,
    /// When it was made.
    pub created_at: String,
    /// When it last changed.
    pub updated_at: String,
    /// About what the other account's side comes to, for a transfer between
    /// currencies; `None` when the two sides are one figure.
    pub counterpart_amount_minor: Option<i64>,
}

/// One say about one occurrence, exactly as the table holds it.
#[derive(Debug, Clone, Serialize)]
pub struct ExpectedSayRow {
    /// Primary key.
    pub id: String,
    /// Owner.
    pub user_id: String,
    /// The account the occurrence is in.
    pub account_id: String,
    /// A confirmed pattern's key without its account prefix…
    pub pattern_subject: Option<String>,
    /// …or the hand-made item. Exactly one of the two.
    pub expected_item_id: Option<String>,
    /// The occurrence's date, YYYY-MM-DD.
    pub occurrence_date: String,
    /// `skip`, `amount` or `keep`.
    pub say: String,
    /// Pennies, for an `amount` say only.
    pub amount_minor: Option<i64>,
    /// When it was first said.
    pub created_at: String,
    /// When it last changed.
    pub updated_at: String,
    /// The other account's side of an `amount` say, when both were given.
    pub counterpart_amount_minor: Option<i64>,
}

fn item_of(row: &rusqlite::Row<'_>) -> rusqlite::Result<ExpectedItemRow> {
    Ok(ExpectedItemRow {
        id: row.get(0)?,
        user_id: row.get(1)?,
        account_id: row.get(2)?,
        counterpart_account_id: row.get(3)?,
        description: row.get(4)?,
        amount_minor: row.get(5)?,
        direction: row.get(6)?,
        category_id: row.get(7)?,
        first_date: row.get(8)?,
        repeats: row.get(9)?,
        ends_on: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
        counterpart_amount_minor: row.get(13)?,
    })
}

fn say_of(row: &rusqlite::Row<'_>) -> rusqlite::Result<ExpectedSayRow> {
    Ok(ExpectedSayRow {
        id: row.get(0)?,
        user_id: row.get(1)?,
        account_id: row.get(2)?,
        pattern_subject: row.get(3)?,
        expected_item_id: row.get(4)?,
        occurrence_date: row.get(5)?,
        say: row.get(6)?,
        amount_minor: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        counterpart_amount_minor: row.get(10)?,
    })
}

/// Every item this login has made, oldest first (`created_at, id`, the
/// crate's own list order and tie-break).
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn list_items(connection: &Connection, user_id: &str) -> CoreResult<Vec<ExpectedItemRow>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {ITEM_COLUMNS} FROM expected_items WHERE user_id = ?1 ORDER BY created_at, id"
    ))?;
    let rows = statement.query_map(params![user_id], item_of)?;
    let mut items = Vec::new();
    for item in rows {
        items.push(item?);
    }
    Ok(items)
}

/// One item of this login's, if it has it.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn read_item(connection: &Connection, user_id: &str, id: &str) -> CoreResult<Option<ExpectedItemRow>> {
    Ok(connection
        .query_row(
            &format!("SELECT {ITEM_COLUMNS} FROM expected_items WHERE user_id = ?1 AND id = ?2"),
            params![user_id, id],
            item_of,
        )
        .optional()?)
}

/// Every say this login has given, oldest first.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn list_says(connection: &Connection, user_id: &str) -> CoreResult<Vec<ExpectedSayRow>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {SAY_COLUMNS} FROM expected_item_says WHERE user_id = ?1 ORDER BY created_at, id"
    ))?;
    let rows = statement.query_map(params![user_id], say_of)?;
    let mut says = Vec::new();
    for say in rows {
        says.push(say?);
    }
    Ok(says)
}

/// One say of this login's, if it has it.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn read_say(connection: &Connection, user_id: &str, id: &str) -> CoreResult<Option<ExpectedSayRow>> {
    Ok(connection
        .query_row(
            &format!("SELECT {SAY_COLUMNS} FROM expected_item_says WHERE user_id = ?1 AND id = ?2"),
            params![user_id, id],
            say_of,
        )
        .optional()?)
}
