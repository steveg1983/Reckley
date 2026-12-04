//! A statement-file import, recorded as one thing and undone as one thing
//! (owner, 3 Dec 2026).
//!
//! # What it is a port of
//!
//! `supabase/migrations/20261204090000_trash_and_import_runs.sql`:
//!
//! | cloud | here |
//! | --- | --- |
//! | the importer's PostgREST insert into `import_runs`, then rows naming it | [`super::import_transactions`]'s `run`, in the same transaction |
//! | `import_transactions_atomic`'s `import_run_not_found` | the same refusal in [`super::import_transactions`], through [`check_run`] |
//! | `undo_import_run` | [`undo_import_run`] |
//! | a SELECT of `import_runs`, and counts beside it | [`list_import_runs`] |
//! | a SELECT of one run's rows, and the audit log's `create` for each | [`list_import_run_rows`] |
//!
//! # Imports made before this version are not listed
//!
//! They were never recorded as one thing: their rows name no import, and no
//! row is guessed into one.
//!
//! # No audit entry for a run
//!
//! A run holds no money. Its rows are audited one by one as they land and as
//! they go, which is the record of what happened to the money.

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db;
use crate::error::{CoreError, CoreResult};
use crate::row::{self, ListedTransaction};

use super::delete_transaction::{delete_within, Disposal};
use super::reads::{Answered, OwnedRead};

/// The refusal for a run that is not this login's, not this account's, or
/// (for an import) already undone. The cloud's own words.
pub(super) fn run_not_found() -> CoreError {
    CoreError::refuse(
        "import_run_not_found",
        "import_run_not_found: a row names an import that is not this account's, or that has been undone.",
    )
}

/// A run the importer may still add rows to: this login's, this account's, and
/// not undone.
pub(super) fn check_run(
    transaction: &rusqlite::Transaction<'_>,
    run_id: &str,
    user_id: &str,
    account_id: &str,
) -> CoreResult<()> {
    let open: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM import_runs
              WHERE id = ?1 AND user_id = ?2 AND account_id = ?3 AND undone_at IS NULL",
            params![run_id, user_id, account_id],
            |row| row.get(0),
        )
        .optional()?;
    open.map(|_| ()).ok_or_else(run_not_found)
}

/// One import to record, as the importer describes it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportRunDraft {
    /// Client-minted, or minted here when absent (B-5).
    #[serde(default)]
    pub id: Option<String>,
    /// `csv`, `ofx` or `qif`. The file refuses anything else.
    pub kind: String,
    /// The file's name, when the browser gave one: 1 to 255 characters.
    #[serde(default)]
    pub file_name: Option<String>,
}

/// Record one import, inside the importer's transaction. Answers its id.
pub(super) fn create_run(
    transaction: &rusqlite::Transaction<'_>,
    draft: &ImportRunDraft,
    user_id: &str,
    account_id: &str,
    now: &str,
) -> CoreResult<String> {
    let id = super::minted_uuid(draft.id.as_deref());
    transaction.execute(
        "INSERT INTO import_runs (id, user_id, account_id, kind, file_name, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, user_id, account_id, draft.kind, draft.file_name, now],
    )?;
    Ok(id)
}

/// One import, as the list shows it.
#[derive(Debug, Serialize)]
pub struct ImportRunListed {
    /// The import's id.
    pub id: String,
    /// The account the file went into.
    pub account_id: String,
    /// `csv`, `ofx` or `qif`.
    pub kind: String,
    /// The file's name, when there was one.
    pub file_name: Option<String>,
    /// When it was imported.
    pub created_at: String,
    /// When it was undone, if it was.
    pub undone_at: Option<String>,
    /// Its rows still in the ledger.
    pub rows_in_ledger: i64,
    /// Its rows in the Trash, however they got there: undone with it, or
    /// deleted by hand one at a time.
    pub rows_in_trash: i64,
}

/// The imports, for the reads' wrapper.
#[derive(Debug, Serialize)]
pub struct ImportRuns {
    /// Every recorded import this login has, newest first.
    pub import_runs: Vec<ImportRunListed>,
}

const LISTED_RUN: &str = "SELECT r.id, r.account_id, r.kind, r.file_name, r.created_at, r.undone_at,
        (SELECT COUNT(*) FROM transactions t WHERE t.import_run_id = r.id AND t.user_id = r.user_id),
        (SELECT COUNT(*) FROM deleted_transactions d
          WHERE d.user_id = r.user_id
            AND (d.import_run_id = r.id OR json_extract(d.row_data, '$.import_run_id') = r.id))
   FROM import_runs r";

fn listed_run(row: &rusqlite::Row<'_>) -> rusqlite::Result<ImportRunListed> {
    Ok(ImportRunListed {
        id: row.get(0)?,
        account_id: row.get(1)?,
        kind: row.get(2)?,
        file_name: row.get(3)?,
        created_at: row.get(4)?,
        undone_at: row.get(5)?,
        rows_in_ledger: row.get(6)?,
        rows_in_trash: row.get(7)?,
    })
}

/// `list_import_runs`: every recorded import, newest first (ties by id, a local
/// tie-break), with how many of its rows are in the ledger and in the Trash.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_import_runs(connection: &Connection, command: OwnedRead) -> CoreResult<Answered<ImportRuns>> {
    let mut statement = connection.prepare(&format!(
        "{LISTED_RUN} WHERE r.user_id = ?1 ORDER BY r.created_at DESC, r.id DESC"
    ))?;
    let runs = statement
        .query_map([&command.user_id], listed_run)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Answered { answer: ImportRuns { import_runs: runs } })
}

/// `list_import_run_rows`: one import, by id.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImportRunRead {
    /// Owner.
    pub user_id: String,
    /// Which import.
    pub run_id: String,
}

/// One of an import's rows: as it is now, and as it was imported.
#[derive(Debug, Serialize)]
pub struct ImportRunRow {
    /// The row as the ledger holds it now, in the boot's own shape.
    pub transaction: ListedTransaction,
    /// The audit log's first `create` image of it: the row as the import wrote
    /// it, so the app can say what has changed since. `None` when the log has
    /// none (a file whose old end was purged).
    pub imported: Option<Value>,
}

/// One import and its rows.
#[derive(Debug, Serialize)]
pub struct ImportRunRows {
    /// The import, as [`list_import_runs`] lists it.
    pub run: ImportRunListed,
    /// Its rows still in the ledger, newest first.
    pub rows: Vec<ImportRunRow>,
}

/// One import's rows as they are now, each with its row as imported.
///
/// # Errors
/// [`CoreError::Refused`] (`import_run_not_found`) for an import that is not
/// this login's; [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_import_run_rows(
    connection: &Connection,
    command: ImportRunRead,
) -> CoreResult<Answered<ImportRunRows>> {
    let run = connection
        .query_row(
            &format!("{LISTED_RUN} WHERE r.id = ?1 AND r.user_id = ?2"),
            params![command.run_id, command.user_id],
            listed_run,
        )
        .optional()?
        .ok_or_else(|| {
            CoreError::refuse("import_run_not_found", "import_run_not_found: that import is not in this account.")
        })?;
    let mut imported = connection.prepare(
        "SELECT after_data FROM financial_audit_log
          WHERE entity = 'transaction' AND entity_id = ?1 AND action = 'create' AND user_id = ?2
          ORDER BY seq ASC
          LIMIT 1",
    )?;
    let mut rows = Vec::new();
    for transaction in row::list_in_import_run(connection, &command.user_id, &command.run_id)? {
        let image: Option<Option<String>> = imported
            .query_row(params![transaction.id, command.user_id], |row| row.get(0))
            .optional()?;
        let image = image
            .flatten()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok());
        rows.push(ImportRunRow { transaction, imported: image });
    }
    Ok(Answered { answer: ImportRunRows { run, rows } })
}

/// `undo_import_run`: which import, and which of its rows.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UndoImportRun {
    /// Owner.
    pub user_id: String,
    /// Which import.
    pub run_id: String,
    /// The rows the person chose. Every one must have come from this import.
    #[serde(default)]
    pub ids: Vec<String>,
}

/// How many rows went to the Trash.
#[derive(Debug, Serialize)]
pub struct UndoneAnswer {
    /// The cloud's integer answer.
    pub removed: i64,
}

/// Undo one import: the chosen rows go to the Trash, marked with the import,
/// in one transaction, and the import is marked undone so it takes no more
/// rows. Each row can be put back from the Trash, so the undo can be undone.
///
/// In the cloud's order: the import, or `import_run_not_found`; every chosen
/// row this import's, or `import_row_not_in_run` and nothing changes; then each
/// row once, by the delete-by-hand path (balance, audit, Trash entry).
///
/// # Errors
/// [`CoreError::Refused`] for the two named refusals or a rule the file
/// enforced; [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn undo_import_run(connection: &mut Connection, command: UndoImportRun) -> CoreResult<Answered<UndoneAnswer>> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;

    let held: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM import_runs WHERE id = ?1 AND user_id = ?2",
            params![command.run_id, command.user_id],
            |row| row.get(0),
        )
        .optional()?;
    if held.is_none() {
        return Err(CoreError::refuse(
            "import_run_not_found",
            "import_run_not_found: that import is not in this account.",
        ));
    }

    let chosen = super::distinct_ids(&command.ids);
    {
        let mut from_this_run = transaction.prepare(
            "SELECT 1 FROM transactions WHERE id = ?1 AND user_id = ?2 AND import_run_id = ?3",
        )?;
        for id in &chosen {
            let found: Option<i64> = from_this_run
                .query_row(params![id, command.user_id, command.run_id], |row| row.get(0))
                .optional()?;
            if found.is_none() {
                return Err(CoreError::refuse(
                    "import_row_not_in_run",
                    "import_row_not_in_run: one of those transactions did not come from this import, or is no \
                     longer in the ledger.",
                ));
            }
        }
    }

    for id in &chosen {
        delete_within(&transaction, id, Some(&command.user_id), Disposal::IntoTheTrash, &now)?;
    }
    {
        let mut mark = transaction.prepare(
            "UPDATE deleted_transactions SET import_run_id = ?3 WHERE id = ?1 AND user_id = ?2",
        )?;
        for id in &chosen {
            mark.execute(params![id, command.user_id, command.run_id])?;
        }
    }
    transaction.execute(
        "UPDATE import_runs SET undone_at = COALESCE(undone_at, ?3) WHERE id = ?1 AND user_id = ?2",
        params![command.run_id, command.user_id, now],
    )?;
    transaction.commit()?;
    Ok(Answered { answer: UndoneAnswer { removed: super::count(chosen.len())? } })
}
