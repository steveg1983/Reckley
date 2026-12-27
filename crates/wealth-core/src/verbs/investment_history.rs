//! The trades and past prices behind a holding (owner, 27 Dec 2026: the desktop
//! app keeps the trades, and not just the holdings).
//!
//! # What they are ports of
//!
//! `services/api/investmentService.ts`, method for method:
//!
//! | cloud | here |
//! | --- | --- |
//! | `listEvents`, `listAllEvents` | [`list_investment_events`] |
//! | `listPrices`, `listAllPrices` | [`list_investment_prices`] |
//! | `recordEvent` | [`record_investment_event`] |
//! | `importEvents` | [`import_investment_events`] |
//! | `moveEventDate` | [`move_investment_event_date`] |
//! | `deleteEvent` | [`delete_investment_event`] |
//! | `deleteEventsFor` | [`delete_investment_events`] |
//! | `recordManualPrice` | [`record_investment_price`] |
//! | `importPriceHistory` | [`import_investment_prices`] |
//!
//! `applyQuotes`' own history row is written by [`super::apply_investment_prices`].
//!
//! # Whose price wins
//!
//! A typed price and a quote REPLACE what the day had. An import's and a
//! trade's only FILL a day that has none, so running a file twice writes
//! nothing and a trade never overwrites what somebody typed. A price a trade
//! asserted moves with the trade, and goes with it unless another trade of
//! that security on that day still asserts it. A typed price moves the
//! holding's snapshot only when it is the newest day the security has.
//!
//! # What differs, on purpose
//!
//! Each verb is one transaction where the cloud makes several calls, so a move
//! or a delete is whole or not at all. And trades are audited, as holdings are
//! (divergence 10): which trades there are decides what a portfolio is worth.
//! A dated price is not; the snapshot it moves is.

use rusqlite::{params, Connection, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::audit::{self, Action};
use crate::db;
use crate::error::{CoreError, CoreResult};
use crate::money::Money;
use crate::row::investment;
use crate::row::investment_history::{self, InvestmentEventRow, InvestmentPriceRow, FX_PLACES};
use crate::scaled::{self, Scaled8};

use super::reads::Answered;

const EVENT_NOT_FOUND: &str = "investment_event_not_found";
const ENTITY: &str = "investment_event";

fn event_not_found() -> CoreError {
    CoreError::refuse(EVENT_NOT_FOUND, "That trade no longer exists.")
}

/// One trade as the app sends it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EventDraft {
    /// Client-minted, or minted here when absent.
    #[serde(default)]
    pub id: Option<String>,
    /// The portfolio.
    pub account_id: String,
    /// The ticker, when there is one.
    #[serde(default)]
    pub symbol: Option<String>,
    /// As shown.
    pub security_name: String,
    /// `YYYY-MM-DD`.
    pub event_date: String,
    /// One of five.
    pub kind: String,
    /// Units.
    pub quantity: Scaled8,
    /// Per unit, in the account's money.
    #[serde(default)]
    pub price: Option<Scaled8>,
    /// Charges.
    #[serde(default)]
    pub fees: Option<Money>,
    /// What moved.
    pub amount: Money,
    /// The account's currency.
    pub currency: String,
    /// The originating program's id; an import's row must have one.
    #[serde(default)]
    pub source_ref: Option<String>,
    /// A split's old units.
    #[serde(default)]
    pub split_from: Option<Scaled8>,
    /// Account money for one unit of the security's currency, ten places.
    #[serde(default)]
    pub fx_rate: Option<String>,
}

fn rate_of(text: Option<&str>) -> CoreResult<Option<i64>> {
    text.map(|text| {
        scaled::parse_at(text, FX_PLACES).map_err(|error| {
            CoreError::refuse(&format!("fx_rate_{}", error.suffix()), &format!("fx_rate holds {text:?}, which cannot be kept"))
        })
    })
    .transpose()
}

/// Write one trade and audit it. Answers its id, or `None` when an import's row
/// is already here.
fn insert_event(
    transaction: &Transaction<'_>,
    user_id: &str,
    draft: &EventDraft,
    source: &str,
    now: &str,
) -> CoreResult<Option<String>> {
    if source == "import" {
        let held: bool = transaction.query_row(
            "SELECT EXISTS (SELECT 1 FROM investment_events WHERE user_id = ?1 AND source_ref = ?2)",
            params![user_id, draft.source_ref],
            |row| row.get(0),
        )?;
        if held {
            return Ok(None);
        }
    }
    let id = super::minted_uuid(draft.id.as_deref());
    transaction.execute(
        "INSERT INTO investment_events (
           id, user_id, account_id, symbol, security_name, event_date, kind, quantity_e8, price_e8,
           fees_minor, amount_minor, currency, source, source_ref, split_from_e8, fx_rate_e10,
           created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?17)",
        params![
            id,
            user_id,
            draft.account_id,
            draft.symbol,
            draft.security_name,
            draft.event_date,
            draft.kind,
            draft.quantity.raw(),
            draft.price.map(Scaled8::raw),
            draft.fees.map(Money::minor),
            draft.amount.minor(),
            draft.currency,
            source,
            draft.source_ref,
            draft.split_from.map(Scaled8::raw),
            rate_of(draft.fx_rate.as_deref())?,
            now
        ],
    )?;
    let stored = investment_history::read_event(transaction, user_id, &id)?.ok_or_else(event_not_found)?;
    audit::write(transaction, user_id, ENTITY, &id, Action::Create, None, Some(&super::json_of(&stored)?), now)?;
    Ok(Some(id))
}

/// `record_investment_event`: one trade entered by hand.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecordInvestmentEvent {
    /// Owner.
    pub user_id: String,
    /// The trade.
    pub event: EventDraft,
}

/// The trade as storage now holds it.
#[derive(Debug, Serialize)]
pub struct EventAnswer {
    /// Read back rather than reconstructed.
    pub answer: InvestmentEventRow,
}

/// Record one trade.
///
/// # Errors
/// [`CoreError::Refused`] for a rule the file enforced; [`CoreError::Storage`]
/// for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn record_investment_event(connection: &mut Connection, command: RecordInvestmentEvent) -> CoreResult<EventAnswer> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let id = insert_event(&transaction, &command.user_id, &command.event, "manual", &now)?.ok_or_else(event_not_found)?;
    let answer = investment_history::read_event(&transaction, &command.user_id, &id)?.ok_or_else(event_not_found)?;
    transaction.commit()?;
    Ok(EventAnswer { answer })
}

/// `import_investment_events`: another program's trades.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportInvestmentEvents {
    /// Owner.
    pub user_id: String,
    /// The trades, each with the program's own id.
    #[serde(default)]
    pub events: Vec<EventDraft>,
}

/// How many rows a call wrote.
#[derive(Debug, Serialize)]
pub struct InsertedAnswer {
    /// The projection both engines are compared on.
    pub answer: Inserted,
}

/// Rows written, never rows offered.
#[derive(Debug, Serialize)]
pub struct Inserted {
    /// New rows.
    pub inserted: i64,
}

/// Write the trades that are not here already; the same file twice writes
/// nothing. All of them or none.
///
/// # Errors
/// [`CoreError::Refused`] for a rule the file enforced, or a row with no id of
/// its own; [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn import_investment_events(connection: &mut Connection, command: ImportInvestmentEvents) -> CoreResult<InsertedAnswer> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let mut inserted = 0_usize;
    for draft in &command.events {
        if draft.source_ref.is_none() {
            return Err(CoreError::refuse(
                "investment_event_source_required",
                "an imported trade must carry the id its own program gave it",
            ));
        }
        if insert_event(&transaction, &command.user_id, draft, "import", &now)?.is_some() {
            inserted = inserted.saturating_add(1);
        }
    }
    transaction.commit()?;
    Ok(InsertedAnswer { answer: Inserted { inserted: super::count(inserted)? } })
}

/// `move_investment_event_date`: one trade to another day.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MoveInvestmentEventDate {
    /// Owner.
    pub user_id: String,
    /// Which trade.
    pub id: String,
    /// `YYYY-MM-DD`.
    pub event_date: String,
}

/// Where the trade was before.
#[derive(Debug, Serialize)]
pub struct MovedAnswer {
    /// The projection both engines are compared on.
    pub answer: Moved,
}

/// The day a moved trade left.
#[derive(Debug, Serialize)]
pub struct Moved {
    /// `YYYY-MM-DD`.
    pub previous_date: String,
}

/// Move one trade, and the price it asserted with it.
///
/// # Errors
/// [`CoreError::Refused`] when there is no such trade, or for a rule the file
/// enforced; [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn move_investment_event_date(connection: &mut Connection, command: MoveInvestmentEventDate) -> CoreResult<MovedAnswer> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let before = investment_history::read_event(&transaction, &command.user_id, &command.id)?.ok_or_else(event_not_found)?;
    transaction.execute(
        "UPDATE investment_events SET event_date = ?3, updated_at = ?4 WHERE user_id = ?1 AND id = ?2",
        params![command.user_id, command.id, command.event_date, now],
    )?;
    let after = investment_history::read_event(&transaction, &command.user_id, &command.id)?.ok_or_else(event_not_found)?;
    audit::write(
        &transaction,
        &command.user_id,
        ENTITY,
        &command.id,
        Action::Update,
        Some(&super::json_of(&before)?),
        Some(&super::json_of(&after)?),
        &now,
    )?;
    if before.event_date != command.event_date {
        if let Some(symbol) = before.symbol.as_deref() {
            let asserted = investment_history::list_prices(&transaction, &command.user_id, Some(symbol))?
                .into_iter()
                .find(|price| price.price_date == before.event_date && price.source == "trade");
            if let Some(price) = asserted {
                delete_trade_price(&transaction, &command.user_id, symbol, &before.event_date)?;
                fill_price(
                    &transaction,
                    &command.user_id,
                    &PriceDraft {
                        symbol: price.symbol,
                        price_date: command.event_date,
                        price: price.price,
                        currency: price.currency,
                    },
                    "trade",
                    &now,
                )?;
            }
        }
    }
    transaction.commit()?;
    Ok(MovedAnswer { answer: Moved { previous_date: before.event_date } })
}

/// `delete_investment_event`: one trade.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteInvestmentEvent {
    /// Owner.
    pub user_id: String,
    /// Which trade.
    pub id: String,
}

/// Delete one trade, and answer with what it said.
///
/// # Errors
/// [`CoreError::Refused`] when there is no such trade; [`CoreError::Storage`]
/// for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn delete_investment_event(connection: &mut Connection, command: DeleteInvestmentEvent) -> CoreResult<EventAnswer> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let row = investment_history::read_event(&transaction, &command.user_id, &command.id)?.ok_or_else(event_not_found)?;
    remove_event(&transaction, &row, &now)?;
    if let Some(symbol) = row.symbol.as_deref() {
        let still_asserted: bool = transaction.query_row(
            "SELECT EXISTS (SELECT 1 FROM investment_events WHERE user_id = ?1 AND symbol = ?2 AND event_date = ?3)",
            params![command.user_id, symbol, row.event_date],
            |record| record.get(0),
        )?;
        if !still_asserted {
            delete_trade_price(&transaction, &command.user_id, symbol, &row.event_date)?;
        }
    }
    transaction.commit()?;
    Ok(EventAnswer { answer: row })
}

fn remove_event(transaction: &Transaction<'_>, row: &InvestmentEventRow, now: &str) -> CoreResult<()> {
    transaction.execute(
        "DELETE FROM investment_events WHERE user_id = ?1 AND id = ?2",
        params![row.user_id, row.id],
    )?;
    audit::write(transaction, &row.user_id, ENTITY, &row.id, Action::Delete, Some(&super::json_of(row)?), None, now)?;
    Ok(())
}

/// `delete_investment_events`: a deleted holding's trades, which were the same
/// mistake. Its dated prices stay: another account may hold the share.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteInvestmentEvents {
    /// Owner.
    pub user_id: String,
    /// The portfolio.
    pub account_id: String,
    /// The security.
    pub symbol: String,
}

/// How many trades went.
#[derive(Debug, Serialize)]
pub struct EventsRemovedAnswer {
    /// The projection both engines are compared on.
    pub answer: EventsRemoved,
}

/// A count of trades removed; none is not an error.
#[derive(Debug, Serialize)]
pub struct EventsRemoved {
    /// Rows deleted.
    pub removed: i64,
}

/// Delete one position's trades.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn delete_investment_events(connection: &mut Connection, command: DeleteInvestmentEvents) -> CoreResult<EventsRemovedAnswer> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let mut removed = 0_usize;
    for row in investment_history::list_events(&transaction, &command.user_id, Some(&command.account_id))? {
        if row.symbol.as_deref() == Some(command.symbol.as_str()) {
            remove_event(&transaction, &row, &now)?;
            removed = removed.saturating_add(1);
        }
    }
    transaction.commit()?;
    Ok(EventsRemovedAnswer { answer: EventsRemoved { removed: super::count(removed)? } })
}

/// One day's price as the app sends it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PriceDraft {
    /// The security.
    pub symbol: String,
    /// `YYYY-MM-DD`.
    pub price_date: String,
    /// Per unit, in the security's currency.
    pub price: Scaled8,
    /// The security's currency.
    pub currency: String,
}

/// Write a day's price only where the day has none. Answers rows written.
fn fill_price(transaction: &Transaction<'_>, user_id: &str, row: &PriceDraft, source: &str, now: &str) -> CoreResult<usize> {
    Ok(transaction.execute(
        "INSERT INTO investment_prices (id, user_id, symbol, price_date, price_e8, currency, source, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
         ON CONFLICT (user_id, symbol, price_date) DO NOTHING",
        params![super::minted_uuid(None), user_id, row.symbol, row.price_date, row.price.raw(), row.currency, source, now],
    )?)
}

/// Write a day's price over whatever the day had: a quote's and a typed
/// figure's rule.
pub(super) fn replace_price(
    transaction: &Transaction<'_>,
    user_id: &str,
    row: &PriceDraft,
    source: &str,
    now: &str,
) -> CoreResult<()> {
    transaction.execute(
        "INSERT INTO investment_prices (id, user_id, symbol, price_date, price_e8, currency, source, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
         ON CONFLICT (user_id, symbol, price_date) DO UPDATE SET
           price_e8 = excluded.price_e8, currency = excluded.currency,
           source = excluded.source, updated_at = excluded.updated_at",
        params![super::minted_uuid(None), user_id, row.symbol, row.price_date, row.price.raw(), row.currency, source, now],
    )?;
    Ok(())
}

fn delete_trade_price(transaction: &Transaction<'_>, user_id: &str, symbol: &str, day: &str) -> CoreResult<()> {
    transaction.execute(
        "DELETE FROM investment_prices WHERE user_id = ?1 AND symbol = ?2 AND price_date = ?3 AND source = 'trade'",
        params![user_id, symbol, day],
    )?;
    Ok(())
}

/// `import_investment_prices`: a file's price history, or the prices live
/// trades imply.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportInvestmentPrices {
    /// Owner.
    pub user_id: String,
    /// `import` or `trade`: the two that only ever fill a gap.
    pub source: String,
    /// The prices.
    #[serde(default)]
    pub prices: Vec<PriceDraft>,
}

/// Fill the days that have no price.
///
/// # Errors
/// [`CoreError::Refused`] for a source that is not one of the two, or a rule
/// the file enforced; [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn import_investment_prices(connection: &mut Connection, command: ImportInvestmentPrices) -> CoreResult<InsertedAnswer> {
    if !matches!(command.source.as_str(), "import" | "trade") {
        return Err(CoreError::refuse(
            "investment_price_source_invalid",
            "only an import or a trade fills in past prices this way",
        ));
    }
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let mut inserted = 0_usize;
    for row in &command.prices {
        inserted = inserted.saturating_add(fill_price(&transaction, &command.user_id, row, &command.source, &now)?);
    }
    transaction.commit()?;
    Ok(InsertedAnswer { answer: Inserted { inserted: super::count(inserted)? } })
}

/// `record_investment_price`: a price typed by a person.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecordInvestmentPrice {
    /// Owner.
    pub user_id: String,
    /// The price.
    pub price: PriceDraft,
}

/// How many holdings now show the typed price.
#[derive(Debug, Serialize)]
pub struct PriceRecordedAnswer {
    /// The projection both engines are compared on.
    pub answer: PriceRecorded,
}

/// Holdings whose snapshot moved: none when a later price exists.
#[derive(Debug, Serialize)]
pub struct PriceRecorded {
    /// Rows moved.
    pub repriced: i64,
}

/// Record a typed price, and show it on the holdings when it is the newest.
///
/// # Errors
/// [`CoreError::Refused`] for a rule the file enforced; [`CoreError::Storage`]
/// for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn record_investment_price(connection: &mut Connection, command: RecordInvestmentPrice) -> CoreResult<PriceRecordedAnswer> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let price = &command.price;
    replace_price(&transaction, &command.user_id, price, "manual", &now)?;

    let later: bool = transaction.query_row(
        "SELECT EXISTS (SELECT 1 FROM investment_prices WHERE user_id = ?1 AND symbol = ?2 AND price_date > ?3)",
        params![command.user_id, price.symbol, price.price_date],
        |row| row.get(0),
    )?;
    let mut moved = 0_usize;
    if !later {
        for before in investment::list_of_symbol(&transaction, &command.user_id, &price.symbol)? {
            transaction.execute(
                "UPDATE investments SET current_price_e8 = ?3, last_updated = ?4, updated_at = ?5
                  WHERE user_id = ?1 AND id = ?2",
                params![
                    command.user_id,
                    before.id,
                    price.price.raw(),
                    format!("{}T00:00:00.000Z", price.price_date),
                    now
                ],
            )?;
            let after = super::create_investment::read_back(&transaction, &before.id, &command.user_id)?;
            audit::write(
                &transaction,
                &command.user_id,
                "investment",
                &before.id,
                Action::Update,
                Some(&super::json_of(&before)?),
                Some(&super::json_of(&after)?),
                &now,
            )?;
            moved = moved.saturating_add(1);
        }
    }
    transaction.commit()?;
    Ok(PriceRecordedAnswer { answer: PriceRecorded { repriced: super::count(moved)? } })
}

/// `list_investment_events`: one account's, or every one.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ListInvestmentEvents {
    /// Owner.
    pub user_id: String,
    /// Absent for every account.
    #[serde(default)]
    pub account_id: Option<String>,
}

/// The events, for the reads' wrapper.
#[derive(Debug, Serialize)]
pub struct InvestmentEvents {
    /// Oldest first.
    pub investment_events: Vec<InvestmentEventRow>,
}

/// The trades, oldest first.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_investment_events(connection: &Connection, command: ListInvestmentEvents) -> CoreResult<Answered<InvestmentEvents>> {
    Ok(Answered {
        answer: InvestmentEvents {
            investment_events: investment_history::list_events(connection, &command.user_id, command.account_id.as_deref())?,
        },
    })
}

/// `list_investment_prices`: one security's, or every one.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ListInvestmentPrices {
    /// Owner.
    pub user_id: String,
    /// Absent for every security.
    #[serde(default)]
    pub symbol: Option<String>,
}

/// The prices, for the reads' wrapper.
#[derive(Debug, Serialize)]
pub struct InvestmentPrices {
    /// Oldest first.
    pub investment_prices: Vec<InvestmentPriceRow>,
}

/// The dated prices, oldest first.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_investment_prices(connection: &Connection, command: ListInvestmentPrices) -> CoreResult<Answered<InvestmentPrices>> {
    Ok(Answered {
        answer: InvestmentPrices {
            investment_prices: investment_history::list_prices(connection, &command.user_id, command.symbol.as_deref())?,
        },
    })
}
