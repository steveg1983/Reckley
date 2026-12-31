//! The Trash: a transaction deleted by hand waits thirty days and can be put
//! back exactly as it was (owner, 3 Dec 2026).
//!
//! # What it is a port of
//!
//! `supabase/migrations/20261204090000_trash_and_import_runs.sql`:
//!
//! | cloud | here |
//! | --- | --- |
//! | the entry `delete_transaction_atomic` now writes first | [`write_entry`], called by [`super::delete_transaction`] |
//! | `delete_transaction_for_good` | [`super::delete_transaction_for_good`] |
//! | `restore_deleted_transaction` | [`restore_deleted_transaction`] |
//! | `purge_expired_trash` | [`purge_expired_trash`] |
//! | a DELETE on the person's own `deleted_transactions` rows | [`empty_trash`] |
//! | a SELECT of them, newest first | [`list_trash`] |
//!
//! # The row is kept as THIS file stores it
//!
//! The cloud keeps `to_jsonb(row)` and puts it back with
//! `jsonb_populate_record`, so it names no column. The same property here: the
//! entry holds every column `pragma_table_info('transactions')` lists, by name,
//! read off the file at the moment of the delete, and a restore writes back
//! every column the table still has that the entry names. No column list is
//! written down in this module, so a column added to `schema.sql` tomorrow is
//! kept and put back without anybody remembering to. Tags, a child table here
//! and a `text[]` there, ride as `tags`; split lines are kept the same way,
//! whole and in order.
//!
//! The values are the stored ones: pennies as integers, flags as 0 and 1, text
//! as text. Nothing passes through a float or a re-rendering, which is what
//! lets a put-back row be byte for byte the row that went.
//!
//! # A transfer deleted on both sides
//!
//! The first delete's `ON DELETE SET NULL` clears the second side's link, so
//! by the time the second side is deleted it has no other side of its own.
//! As in the cloud (`own_before`, 20261204090000): its entry then names the
//! first side, found through the first side's entry, which named it, and
//! keeps that entry's `counterpart_before` as `own_before`, the transfer this
//! row was while it was the other side. Put back and linked again, it takes
//! those fields back; put back alone, it is exactly its `row_data`. So both
//! sides put back, in either order, are one linked transfer again.
//!
//! # What the cloud does here that this file cannot
//!
//! * **The feed's tombstone.** The cloud lifts `deleted_feed_transactions` on a
//!   restore so the bank does not think the row is still deleted. This file
//!   has no bank feed and no tombstone table.
//! * **The plan guard.** The cloud refuses a restore from an account with no
//!   plan (`plan_required`, through the ledger's trigger). This file has no
//!   plans; the desktop shell's licence gate refuses the write instead.
//!
//! # Thirty days, and where they are counted
//!
//! [`purge_expired_trash`] removes every entry older than thirty days, as the
//! cloud's daily cron does. The desktop has no cron: the port calls this verb
//! when it opens a ledger, which is the moment a person could next see one.

use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::audit::{self, Action};
use crate::db;
use crate::error::{CoreError, CoreResult, Refusal};
use crate::row::{self, ListedTransaction, WrittenTransaction};

use super::reads::{Answered, OwnedRead};

/// An entry as a restore reads it: `row_data`, `splits`, `counterpart_id`,
/// `counterpart_before`, `own_before`.
type KeptEntry = (String, String, Option<String>, Option<String>, Option<String>);

/// How long an entry waits, as SQLite's date modifier spells it.
const THIRTY_DAYS: &str = "-30 days";

/// The columns a table stores, read off the file itself.
///
/// `pragma_table_info` lists the stored columns and leaves out the generated
/// one (`description_norm`), which is exactly the set an INSERT may name. The
/// names come from this file's own schema and never from a caller, and each is
/// held to the shape of an identifier before it is spelled into a statement.
fn stored_columns(connection: &Connection, table: &str) -> CoreResult<Vec<String>> {
    let mut statement = connection.prepare("SELECT name FROM pragma_table_info(?1)")?;
    let names = statement
        .query_map([table], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    if names.is_empty()
        || names.iter().any(|name| {
            name.is_empty()
                || !name
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
        })
    {
        return Err(fault(&format!("the table {table:?} has no columns this verb can name")));
    }
    Ok(names)
}

/// One stored row as a JSON object keyed by column, built by SQLite so the
/// values are the stored ones: `json_object('id', "id", …)`.
fn stored_object(
    connection: &Connection,
    table: &str,
    columns: &[String],
    filter: &str,
    id: &str,
) -> CoreResult<Vec<Map<String, Value>>> {
    let pairs: Vec<String> = columns.iter().map(|column| format!("'{column}', \"{column}\"")).collect();
    let mut statement = connection.prepare(&format!(
        "SELECT json_object({}) FROM {table} WHERE {filter}",
        pairs.join(", ")
    ))?;
    let texts = statement
        .query_map([id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    texts
        .iter()
        .map(|text| match serde_json::from_str::<Value>(text) {
            Ok(Value::Object(object)) => Ok(object),
            _ => Err(fault("SQLite's json_object did not answer with an object")),
        })
        .collect()
}

/// Write the Trash entry for one row that is about to be deleted by hand,
/// inside the caller's transaction: the row whole, its tags, its split lines
/// whole and in order, and the other side of its transfer as it stands now.
///
/// A row put back and deleted again before its old entry was cleared replaces
/// that entry, as the cloud's `ON CONFLICT (id) DO UPDATE` does, and loses the
/// import an undo had marked it with.
pub(super) fn write_entry(transaction: &rusqlite::Transaction<'_>, id: &str, now: &str) -> CoreResult<()> {
    let columns = stored_columns(transaction, "transactions")?;
    let mut rows = stored_object(transaction, "transactions", &columns, "id = ?1", id)?;
    let Some(mut row_data) = rows.pop() else {
        return Err(CoreError::refuse("transaction_not_found", "transaction_not_found"));
    };
    let mut statement =
        transaction.prepare("SELECT tag FROM transaction_tags WHERE transaction_id = ?1 ORDER BY tag")?;
    let tags = statement
        .query_map([id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(statement);
    row_data.insert("tags".to_owned(), Value::from(tags));

    let split_columns = stored_columns(transaction, "transaction_splits")?;
    let splits = stored_object(
        transaction,
        "transaction_splits",
        &split_columns,
        "transaction_id = ?1 ORDER BY sort_order, created_at, id",
        id,
    )?;

    let user_id = string_of(&row_data, "user_id")?;
    let account_id = string_of(&row_data, "account_id")?;
    let mut counterpart_id = row_data
        .get("linked_transfer_id")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let counterpart_before: Option<String> = match counterpart_id.as_deref() {
        None => None,
        Some(counterpart) => transaction
            .query_row(
                "SELECT json_object('type', type, 'category', category,
                                    'transfer_account_id', transfer_account_id,
                                    'category_confirmed', category_confirmed,
                                    'needs_review', needs_review)
                   FROM transactions WHERE id = ?1 AND user_id = ?2",
                params![counterpart, user_id],
                |row| row.get(0),
            )
            .optional()?,
    };

    // The second side of a pair whose first side is already in the Trash:
    // its own link was cleared by that first delete, so its other side is
    // found through the entry that named it, and that entry's
    // `counterpart_before` is the transfer this row was while it was the
    // other side. `row_data` is left as the row now stands.
    let mut own_before: Option<String> = None;
    if counterpart_id.is_none() {
        let first_side: Option<(String, Option<String>)> = transaction
            .query_row(
                "SELECT id, counterpart_before FROM deleted_transactions
                  WHERE user_id = ?1 AND counterpart_id = ?2
                  ORDER BY deleted_at DESC, id DESC
                  LIMIT 1",
                params![user_id, id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        if let Some((first, before)) = first_side {
            counterpart_id = Some(first);
            own_before = before;
        }
    }

    transaction.execute(
        "INSERT INTO deleted_transactions (
           id, user_id, account_id, row_data, splits, counterpart_id, counterpart_before,
           own_before, deleted_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?9, ?8)
         ON CONFLICT (id) DO UPDATE
           SET row_data = excluded.row_data,
               splits = excluded.splits,
               counterpart_id = excluded.counterpart_id,
               counterpart_before = excluded.counterpart_before,
               own_before = excluded.own_before,
               import_run_id = NULL,
               deleted_at = excluded.deleted_at",
        params![
            id,
            user_id,
            account_id,
            json_text(&Value::Object(row_data))?,
            json_text(&Value::from(splits.into_iter().map(Value::Object).collect::<Vec<_>>()))?,
            counterpart_id,
            counterpart_before,
            now,
            own_before
        ],
    )?;
    // Its files wait with it, or the delete that follows would take them.
    transaction.execute(
        "UPDATE attachments SET transaction_id = NULL, trashed_transaction_id = ?1 WHERE transaction_id = ?1",
        [id],
    )?;
    Ok(())
}

/// `restore_deleted_transaction`: which entry, and whose.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RestoreDeletedTransaction {
    /// The transaction's own id, which is the entry's.
    pub id: String,
    /// Owner. Required, as `p_user_id` is in the cloud.
    pub user_id: String,
}

/// What a restore hands back: the row as it now stands, and its audit entry.
#[derive(Debug, Serialize)]
pub struct RestoreDeletedTransactionResult {
    /// The row put back, read from storage after its transfer was relinked.
    pub transaction: WrittenTransaction,
    /// Whether its transfer was linked again. False when it was never one, or
    /// when the other side has gone or is linked to something else by now.
    pub relinked: bool,
    /// Dense sequence number of the `create` audit row.
    pub audit_seq: i64,
    /// Its chained hash.
    pub audit_row_hash: String,
}

/// Put one transaction back from the Trash, exactly as it was.
///
/// In the cloud's order: the entry, or `trash_entry_not_found`; the row under
/// its own id with every column, or `restore_would_duplicate` when the same row
/// has come in again since (the import key, or the bank's id); its split lines
/// under their own ids; its transfer linked again, and the other side given
/// back its transfer fields, ONLY when that side is still here and on its own;
/// the balance moved back; an audit `create`; the entry gone. A refusal at any
/// step changes nothing.
///
/// The links are rebuilt from what exists and never copied: the row's own
/// `linked_transfer_id` and `linked_transfer_split_id`, and each split line's
/// `linked_transfer_id`, come back empty unless relinked here. An import the
/// row named that has since been deleted is not named again.
///
/// # Errors
/// [`CoreError::Refused`] for the two named refusals or a rule the file
/// enforced; [`CoreError::Storage`] for a fault.
// One function because the cloud's is one function, and its order (insert,
// splits, relink, balance, audit, clear) is the contract.
#[allow(clippy::too_many_lines)]
#[allow(clippy::needless_pass_by_value)]
pub fn restore_deleted_transaction(
    connection: &mut Connection,
    command: RestoreDeletedTransaction,
) -> CoreResult<RestoreDeletedTransactionResult> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;

    let entry: Option<KeptEntry> = transaction
        .query_row(
            "SELECT row_data, splits, counterpart_id, counterpart_before, own_before
               FROM deleted_transactions
              WHERE id = ?1 AND user_id = ?2",
            params![command.id, command.user_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .optional()?;
    let Some((row_text, splits_text, counterpart_id, counterpart_before, own_before)) = entry else {
        return Err(CoreError::refuse(
            "trash_entry_not_found",
            "trash_entry_not_found: that transaction is not in the Trash.",
        ));
    };

    let mut data = object_of(&row_text)?;
    data.remove("linked_transfer_id");
    data.remove("linked_transfer_split_id");
    let tags = data.remove("tags");
    let named_run = data.get("import_run_id").and_then(Value::as_str).map(ToOwned::to_owned);
    if let Some(run) = named_run {
        let held: Option<i64> = transaction
            .query_row(
                "SELECT 1 FROM import_runs WHERE id = ?1 AND user_id = ?2",
                params![run, command.user_id],
                |row| row.get(0),
            )
            .optional()?;
        if held.is_none() {
            data.remove("import_run_id");
        }
    }
    let amount = data
        .get("amount_minor")
        .and_then(Value::as_i64)
        .ok_or_else(|| unreadable("amount_minor"))?;
    let account_id = string_of(&data, "account_id")?;

    // ── The row, under its own id. A unique key already held by another row
    // (the import key, the bank's id, or the id itself) is the cloud's
    // `unique_violation`, and refused by its name.
    insert_stored(&transaction, "transactions", &data)?;
    if let Some(Value::Array(tags)) = tags {
        let mut insert = transaction.prepare("INSERT INTO transaction_tags (transaction_id, tag) VALUES (?1, ?2)")?;
        for tag in tags.iter().filter_map(Value::as_str) {
            insert.execute(params![command.id, tag])?;
        }
    }

    // ── Its split lines, under their own ids. ───────────────────────────────
    let Value::Array(lines) = serde_json::from_str::<Value>(&splits_text).map_err(|_| unreadable("splits"))? else {
        return Err(unreadable("splits"));
    };
    for line in lines {
        let Value::Object(mut line) = line else {
            return Err(unreadable("splits"));
        };
        line.remove("linked_transfer_id");
        insert_stored(&transaction, "transaction_splits", &line)?;
    }

    // ── Its files, before the entry they wait on goes. ──────────────────────
    transaction.execute(
        "UPDATE attachments SET transaction_id = ?1, trashed_transaction_id = NULL
          WHERE trashed_transaction_id = ?1",
        [&command.id],
    )?;

    // ── The transfer, linked again only when the other side is free. ────────
    let relinked = match counterpart_id.as_deref() {
        None => false,
        Some(counterpart) => {
            let free: i64 = transaction.query_row(
                "SELECT EXISTS (
                   SELECT 1 FROM transactions c
                    WHERE c.id = ?1 AND c.user_id = ?2
                      AND c.linked_transfer_id IS NULL
                      AND c.linked_transfer_split_id IS NULL)",
                params![counterpart, command.user_id],
                |row| row.get(0),
            )?;
            free != 0
        }
    };
    if let (true, Some(counterpart)) = (relinked, counterpart_id.as_deref()) {
        // Linked again and, when it was the second side of a pair deleted
        // whole, a transfer again as it was while it was the other side
        // (`own_before`, NULL for every other entry, which keeps the row as
        // its `row_data` says).
        transaction.execute(
            "UPDATE transactions
                SET linked_transfer_id = ?2,
                    type = COALESCE(json_extract(?3, '$.type'), type),
                    category = CASE WHEN json_type(?3, '$.category') IS NOT NULL
                                    THEN json_extract(?3, '$.category') ELSE category END,
                    transfer_account_id = CASE WHEN json_type(?3, '$.transfer_account_id') IS NOT NULL
                                               THEN NULLIF(json_extract(?3, '$.transfer_account_id'), '')
                                               ELSE transfer_account_id END,
                    category_confirmed = COALESCE(json_extract(?3, '$.category_confirmed'), category_confirmed),
                    needs_review = COALESCE(json_extract(?3, '$.needs_review'), needs_review)
              WHERE id = ?1",
            params![command.id, counterpart, own_before],
        )?;
        transaction.execute(
            "UPDATE transactions
                SET linked_transfer_id = ?3,
                    type = COALESCE(json_extract(?4, '$.type'), type),
                    category = CASE WHEN json_type(?4, '$.category') IS NOT NULL
                                    THEN json_extract(?4, '$.category') ELSE category END,
                    transfer_account_id = CASE WHEN json_type(?4, '$.transfer_account_id') IS NOT NULL
                                               THEN NULLIF(json_extract(?4, '$.transfer_account_id'), '')
                                               ELSE transfer_account_id END,
                    category_confirmed = COALESCE(json_extract(?4, '$.category_confirmed'), category_confirmed),
                    needs_review = COALESCE(json_extract(?4, '$.needs_review'), needs_review),
                    updated_at = ?5
              WHERE id = ?1 AND user_id = ?2",
            params![counterpart, command.user_id, command.id, counterpart_before, now],
        )?;
    }

    // ── B-2. The balance, back. ─────────────────────────────────────────────
    let moved = transaction.execute(
        "UPDATE accounts
            SET balance_minor = balance_minor + ?1,
                updated_at = ?2
          WHERE id = ?3 AND user_id = ?4",
        params![amount, now, account_id, command.user_id],
    )?;
    if moved != 1 {
        return Err(CoreError::Refused(
            Refusal::named(Refusal::ACCOUNT_NOT_FOUND_OR_NOT_OWNED, Refusal::ACCOUNT_NOT_FOUND_OR_NOT_OWNED)
                .with_hint("The account does not exist or does not belong to this user."),
        ));
    }

    let after = row::read_transaction(&transaction, &command.id)?;
    let entry = audit::write(
        &transaction,
        &command.user_id,
        "transaction",
        &command.id,
        Action::Create,
        None,
        Some(&super::json_of(&after)?),
        &now,
    )?;
    let written = row::written(&transaction, after)?;

    transaction.execute(
        "DELETE FROM deleted_transactions WHERE id = ?1 AND user_id = ?2",
        params![command.id, command.user_id],
    )?;
    transaction.commit()?;

    Ok(RestoreDeletedTransactionResult {
        transaction: written,
        relinked,
        audit_seq: entry.seq,
        audit_row_hash: entry.row_hash,
    })
}

/// INSERT one kept row into its table: every column the table still stores
/// that the row names, with the value it was stored with.
fn insert_stored(transaction: &rusqlite::Transaction<'_>, table: &str, row: &Map<String, Value>) -> CoreResult<()> {
    let mut columns = Vec::new();
    let mut values = Vec::new();
    for column in stored_columns(transaction, table)? {
        let Some(value) = row.get(&column) else {
            continue;
        };
        values.push(match value {
            Value::Null => SqlValue::Null,
            Value::String(text) => SqlValue::Text(text.clone()),
            Value::Bool(flag) => SqlValue::Integer(i64::from(*flag)),
            Value::Number(number) => SqlValue::Integer(number.as_i64().ok_or_else(|| unreadable(&column))?),
            Value::Array(_) | Value::Object(_) => return Err(unreadable(&column)),
        });
        columns.push(format!("\"{column}\""));
    }
    let placeholders: Vec<String> = (1..=columns.len()).map(|at| format!("?{at}")).collect();
    match transaction.execute(
        &format!(
            "INSERT INTO {table} ({}) VALUES ({})",
            columns.join(", "),
            placeholders.join(", ")
        ),
        params_from_iter(values.iter()),
    ) {
        Ok(_) => Ok(()),
        Err(rusqlite::Error::SqliteFailure(failure, _))
            if failure.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE
                || failure.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_PRIMARYKEY =>
        {
            Err(would_duplicate())
        }
        Err(other) => Err(other.into()),
    }
}

/// One entry, as the Trash lists it.
#[derive(Debug, Serialize)]
pub struct TrashEntry {
    /// The transaction's own id.
    pub id: String,
    /// The account it was in.
    pub account_id: String,
    /// When it was deleted.
    pub deleted_at: String,
    /// The import an undo removed it from, when that is how it got here.
    pub import_run_id: Option<String>,
    /// The other side, when it was a linked transfer.
    pub counterpart_id: Option<String>,
    /// How many split lines wait with it.
    pub split_count: i64,
    /// The row as it was, in the boot's own shape.
    pub transaction: ListedTransaction,
}

/// The Trash, for the reads' wrapper.
#[derive(Debug, Serialize)]
pub struct Trash {
    /// Every entry this login has, newest first.
    pub deleted_transactions: Vec<TrashEntry>,
}

/// `list_trash`: every entry this login has, newest first (ties by id, a local
/// tie-break the cloud's page does not state).
///
/// # Errors
/// [`CoreError::Refused`] (`trash_entry_unreadable`) for an entry this crate
/// cannot read back; [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_trash(connection: &Connection, command: OwnedRead) -> CoreResult<Answered<Trash>> {
    let mut statement = connection.prepare(
        "SELECT id, account_id, deleted_at, import_run_id, counterpart_id,
                json_array_length(splits), row_data
           FROM deleted_transactions
          WHERE user_id = ?1
          ORDER BY deleted_at DESC, id DESC",
    )?;
    let rows = statement.query_map([&command.user_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, Option<String>>(4)?,
            row.get::<_, i64>(5)?,
            row.get::<_, String>(6)?,
        ))
    })?;
    let mut entries = Vec::new();
    for row in rows {
        let (id, account_id, deleted_at, import_run_id, counterpart_id, split_count, row_data) = row?;
        entries.push(TrashEntry {
            id,
            account_id,
            deleted_at,
            import_run_id,
            counterpart_id,
            split_count,
            transaction: row::listed_from_stored(&object_of(&row_data)?)?,
        });
    }
    Ok(Answered { answer: Trash { deleted_transactions: entries } })
}

/// `empty_trash`: some entries, or all of them, for good.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EmptyTrash {
    /// Owner.
    pub user_id: String,
    /// The entries to remove; absent means every entry this login has. An
    /// empty list removes nothing.
    #[serde(default)]
    pub ids: Option<Vec<String>>,
}

/// How many entries went.
#[derive(Debug, Serialize)]
pub struct TrashRemoved {
    /// Entries removed.
    pub removed: i64,
}

/// Empty the Trash, or the named entries in it. An id nobody has is a
/// successful nothing; another login's entry is never reached.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn empty_trash(connection: &mut Connection, command: EmptyTrash) -> CoreResult<Answered<TrashRemoved>> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let removed = match command.ids.as_ref() {
        None => transaction.execute("DELETE FROM deleted_transactions WHERE user_id = ?1", [&command.user_id])?,
        Some(ids) => {
            let mut statement =
                transaction.prepare("DELETE FROM deleted_transactions WHERE user_id = ?1 AND id = ?2")?;
            let mut removed = 0_usize;
            for id in super::distinct_ids(ids) {
                removed = removed.saturating_add(statement.execute(params![command.user_id, id])?);
            }
            removed
        }
    };
    transaction.commit()?;
    Ok(Answered { answer: TrashRemoved { removed: super::count(removed)? } })
}

/// `purge_expired_trash`: no argument. Every login's entries, as the cloud's.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PurgeExpiredTrash {}

/// Remove every entry older than thirty days.
///
/// `deleted_at < now - 30 days`, the cloud's comparison: an entry exactly
/// thirty days old stays until the next call.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn purge_expired_trash(
    connection: &mut Connection,
    command: PurgeExpiredTrash,
) -> CoreResult<Answered<TrashRemoved>> {
    let PurgeExpiredTrash {} = command;
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let removed = transaction.execute(
        "DELETE FROM deleted_transactions
          WHERE deleted_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?1)",
        [THIRTY_DAYS],
    )?;
    transaction.commit()?;
    Ok(Answered { answer: TrashRemoved { removed: super::count(removed)? } })
}

fn would_duplicate() -> CoreError {
    CoreError::refuse(
        "restore_would_duplicate",
        "restore_would_duplicate: this transaction has come in again since it was deleted, so \
         putting it back would count it twice.",
    )
}

fn unreadable(what: &str) -> CoreError {
    CoreError::refuse(
        "trash_entry_unreadable",
        &format!("a Trash entry's {what:?} could not be read back"),
    )
}

fn object_of(text: &str) -> CoreResult<Map<String, Value>> {
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(object)) => Ok(object),
        _ => Err(unreadable("row_data")),
    }
}

fn string_of(object: &Map<String, Value>, key: &str) -> CoreResult<String> {
    object
        .get(key)
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
        .ok_or_else(|| unreadable(key))
}

fn json_text(value: &Value) -> CoreResult<String> {
    serde_json::to_string(value).map_err(|error| CoreError::InvalidCommand(format!("trash entry: {error}")))
}

fn fault(message: &str) -> CoreError {
    CoreError::Storage(rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_MISUSE),
        Some(message.to_owned()),
    ))
}
