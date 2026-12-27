//! The ledger's own record of changes, read a page at a time (owner,
//! 27 Dec 2026).
//!
//! # What it is a port of
//!
//! The cloud has no RPC for this: the app selects from `financial_audit_log`
//! under its select-own policy (`src/services/history/cloudHistory.ts`). This
//! is that select. It writes nothing, and nothing here can.
//!
//! # Pages are cut by `seq`
//!
//! The cloud has no dense order and cuts by `(created_at, id)`. A file has
//! [`crate::audit`]'s `seq`, which is the order the changes were made in.
//!
//! # Images are answered as they were stored
//!
//! Whole rows, before and after, for the app to read with the same readers it
//! reads a row with. An image is `NULL` where the action has none.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::CoreResult;

use super::reads::Answered;

/// The most entries one call answers with, whatever it asks for.
const MOST: i64 = 500;

/// `list_ledger_history`: whose record, and which part of it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LedgerHistoryRead {
    /// Owner.
    pub user_id: String,
    /// One kind of thing only: `transaction`, `account`, `category`…
    #[serde(default)]
    pub entity: Option<String>,
    /// `create`, `update` or `delete` only.
    #[serde(default)]
    pub action: Option<String>,
    /// Recorded at or after this instant.
    #[serde(default)]
    pub from: Option<String>,
    /// Recorded before this instant.
    #[serde(default)]
    pub until: Option<String>,
    /// Words in a description or a name, before or after the change.
    #[serde(default)]
    pub search: Option<String>,
    /// Entries older than this one: the `next_seq` of the page before.
    #[serde(default)]
    pub before_seq: Option<i64>,
    /// How many entries, at most.
    pub limit: i64,
}

/// One entry, as stored.
#[derive(Debug, Serialize)]
pub struct LedgerHistoryEntry {
    /// The entry's own id.
    pub id: String,
    /// What kind of thing changed.
    pub entity: String,
    /// `create`, `update` or `delete`.
    pub action: String,
    /// The row before, when there was one.
    pub before_data: Option<Value>,
    /// The row after, when there is one.
    pub after_data: Option<Value>,
    /// When.
    pub created_at: String,
}

/// One page of the record.
#[derive(Debug, Serialize)]
pub struct LedgerHistory {
    /// Newest first.
    pub entries: Vec<LedgerHistoryEntry>,
    /// Where the older entries start, or `None` when these are the last.
    pub next_seq: Option<i64>,
}

/// The words as typed, anywhere in the text: `%` and `_` are characters here.
fn containing(words: &str) -> String {
    let escaped = words.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
    format!("%{escaped}%")
}

/// `list_ledger_history`: one page, newest first.
///
/// # Errors
/// [`crate::error::CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_ledger_history(
    connection: &Connection,
    command: LedgerHistoryRead,
) -> CoreResult<Answered<LedgerHistory>> {
    let limit = command.limit.clamp(1, MOST);
    let mut statement = connection.prepare(
        "SELECT seq, id, entity, action, before_data, after_data, created_at
           FROM financial_audit_log
          WHERE user_id = ?1
            AND (?2 IS NULL OR entity = ?2)
            AND (?3 IS NULL OR action = ?3)
            AND (?4 IS NULL OR julianday(created_at) >= julianday(?4))
            AND (?5 IS NULL OR julianday(created_at) <  julianday(?5))
            AND (?6 IS NULL
                 OR json_extract(after_data,  '$.description') LIKE ?6 ESCAPE '\\'
                 OR json_extract(before_data, '$.description') LIKE ?6 ESCAPE '\\'
                 OR json_extract(after_data,  '$.name') LIKE ?6 ESCAPE '\\'
                 OR json_extract(before_data, '$.name') LIKE ?6 ESCAPE '\\')
            AND (?7 IS NULL OR seq < ?7)
          ORDER BY seq DESC
          LIMIT ?8",
    )?;
    let mut rows = statement.query(params![
        command.user_id,
        command.entity,
        command.action,
        command.from,
        command.until,
        command.search.as_deref().map(containing),
        command.before_seq,
        // One more than asked for says whether there is an older page.
        limit.saturating_add(1),
    ])?;

    let image = |text: Option<String>| text.and_then(|text| serde_json::from_str::<Value>(&text).ok());
    let mut entries = Vec::new();
    let mut last_seq = None;
    let mut next_seq = None;
    while let Some(row) = rows.next()? {
        if i64::try_from(entries.len()).unwrap_or(MOST) == limit {
            next_seq = last_seq;
            break;
        }
        last_seq = Some(row.get::<_, i64>(0)?);
        entries.push(LedgerHistoryEntry {
            id: row.get(1)?,
            entity: row.get(2)?,
            action: row.get(3)?,
            before_data: image(row.get(4)?),
            after_data: image(row.get(5)?),
            created_at: row.get(6)?,
        });
    }
    Ok(Answered { answer: LedgerHistory { entries, next_seq } })
}
