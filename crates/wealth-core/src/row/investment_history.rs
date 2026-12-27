//! `investment_events` and `investment_prices`: what a holding was made of, and
//! what one unit was worth on a day.
//!
//! The holding row says what is held NOW. These two say how it came to be: the
//! app folds the events into a register and values them at the dated prices
//! (`src/services/investments/events.ts`), and nothing here holds a figure that
//! was worked out from another. Both tables are version 9 of `schema.sql`.
//!
//! Every key is the cloud's column name and every figure a decimal string, so
//! the app's one reader (`toInvestmentEvent`) reads either engine.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::CoreResult;
use crate::money::Money;
use crate::scaled::{self, Scaled8};

/// Places a trade's rate is kept to: the cloud's `numeric(20,10)`.
pub const FX_PLACES: usize = 10;

const EVENT_COLUMNS: &str = "id, user_id, account_id, symbol, security_name, event_date, kind, \
     quantity_e8, price_e8, fees_minor, amount_minor, currency, source, source_ref, split_from_e8, fx_rate_e10";

const PRICE_COLUMNS: &str = "symbol, price_date, price_e8, currency, source";

/// One trade, write-off or split, exactly as the table holds it.
#[derive(Debug, Clone, Serialize)]
pub struct InvestmentEventRow {
    /// Primary key.
    pub id: String,
    /// Owner.
    pub user_id: String,
    /// The portfolio it happened in.
    pub account_id: String,
    /// The ticker; `None` for a security Money held without one.
    pub symbol: Option<String>,
    /// As shown.
    pub security_name: String,
    /// `YYYY-MM-DD`.
    pub event_date: String,
    /// `buy`, `reinvest`, `sell`, `write_off` or `split`.
    pub kind: String,
    /// Units, always positive. For a split, the new units of the ratio.
    pub quantity: Scaled8,
    /// Per unit, in the account's money; a write-off and a split have none.
    pub price: Option<Scaled8>,
    /// Charges, in the account's money.
    pub fees: Option<Money>,
    /// What moved, a positive magnitude in the account's money.
    pub amount: Money,
    /// The account's currency.
    pub currency: String,
    /// `manual` or `import`.
    pub source: String,
    /// The originating program's own id, for an import.
    pub source_ref: Option<String>,
    /// A split's old units.
    pub split_from: Option<Scaled8>,
    /// Account money for one unit of the security's own currency.
    pub fx_rate: Option<String>,
}

/// One day's price of one security, in the security's own currency.
#[derive(Debug, Clone, Serialize)]
pub struct InvestmentPriceRow {
    /// The security.
    pub symbol: String,
    /// `YYYY-MM-DD`.
    pub price_date: String,
    /// Per unit.
    pub price: Scaled8,
    /// The security's currency.
    pub currency: String,
    /// `quote`, `manual`, `trade` or `import`.
    pub source: String,
}

fn event_of(row: &rusqlite::Row<'_>) -> rusqlite::Result<InvestmentEventRow> {
    Ok(InvestmentEventRow {
        id: row.get(0)?,
        user_id: row.get(1)?,
        account_id: row.get(2)?,
        symbol: row.get(3)?,
        security_name: row.get(4)?,
        event_date: row.get(5)?,
        kind: row.get(6)?,
        quantity: Scaled8::from_raw(row.get(7)?),
        price: row.get::<_, Option<i64>>(8)?.map(Scaled8::from_raw),
        fees: row.get::<_, Option<i64>>(9)?.map(Money::from_minor),
        amount: Money::from_minor(row.get(10)?),
        currency: row.get(11)?,
        source: row.get(12)?,
        source_ref: row.get(13)?,
        split_from: row.get::<_, Option<i64>>(14)?.map(Scaled8::from_raw),
        fx_rate: row.get::<_, Option<i64>>(15)?.map(|raw| scaled::render_at(raw, FX_PLACES)),
    })
}

fn price_of(row: &rusqlite::Row<'_>) -> rusqlite::Result<InvestmentPriceRow> {
    Ok(InvestmentPriceRow {
        symbol: row.get(0)?,
        price_date: row.get(1)?,
        price: Scaled8::from_raw(row.get(2)?),
        currency: row.get(3)?,
        source: row.get(4)?,
    })
}

/// This login's events, oldest first, of one account or of all.
///
/// Within a day, in the order they were recorded: a part share paid out after a
/// split is a sale recorded after the split, and folding it first would sell
/// units that are not there yet. `rowid` settles two recorded in one
/// millisecond.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn list_events(connection: &Connection, user_id: &str, account_id: Option<&str>) -> CoreResult<Vec<InvestmentEventRow>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {EVENT_COLUMNS} FROM investment_events
          WHERE user_id = ?1 AND (?2 IS NULL OR account_id = ?2)
          ORDER BY event_date, created_at, rowid"
    ))?;
    let rows = statement.query_map(params![user_id, account_id], event_of)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// One event of this login's, if it has it.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn read_event(connection: &Connection, user_id: &str, id: &str) -> CoreResult<Option<InvestmentEventRow>> {
    Ok(connection
        .query_row(
            &format!("SELECT {EVENT_COLUMNS} FROM investment_events WHERE user_id = ?1 AND id = ?2"),
            params![user_id, id],
            event_of,
        )
        .optional()?)
}

/// This login's dated prices, oldest first, of one symbol or of all.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
pub fn list_prices(connection: &Connection, user_id: &str, symbol: Option<&str>) -> CoreResult<Vec<InvestmentPriceRow>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {PRICE_COLUMNS} FROM investment_prices
          WHERE user_id = ?1 AND (?2 IS NULL OR symbol = ?2)
          ORDER BY price_date, symbol"
    ))?;
    let rows = statement.query_map(params![user_id, symbol], price_of)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}
