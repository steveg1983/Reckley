//! The Trash and an import as one thing (20261204090000, owner 3 Dec 2026),
//! against the real vendored schema.
//!
//! The differential half is in `scripts/local-sqlite/verb-specs/trash-*` and
//! `undo-import-*`. What is here needs no Postgres cluster: byte-for-byte
//! round trips, the thirty-day boundary, and the shapes the port reads.
//!
//! All data is invented. This repo is public: no real payee, account number or
//! figure appears anywhere in it.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use rusqlite::types::Value as SqlValue;
use rusqlite::Connection;
use serde_json::json;
use wealth_core::db;
use wealth_core::verbs::{
    delete_transaction, delete_transaction_for_good, empty_trash, import_transactions,
    list_import_run_rows, list_import_runs, list_transactions, list_trash, purge_expired_trash,
    restore_deleted_transaction, undo_import_run, wipe_user_financial_data, DeleteTransaction,
    EmptyTrash, ImportRunRead, ImportTransactions, OwnedRead, PurgeExpiredTrash,
    RestoreDeletedTransaction, UndoImportRun, WipeUserFinancialData, CONFIRMATION,
};

const OWNER: &str = "11111111-1111-1111-1111-111111111111";
const STRANGER: &str = "22222222-2222-2222-2222-222222222222";
const EVERYDAY: &str = "a0000000-0000-0000-0000-000000000001";
const RAINY_DAY: &str = "a0000000-0000-0000-0000-000000000002";
const SOMEONE_ELSES: &str = "a0000000-0000-0000-0000-000000000009";
const WEEKLY_SHOP: &str = "c0000000-0000-0000-0000-000000000003";
const SPLIT_ROW: &str = "70000000-0000-0000-0000-000000000001";
const LINE_ONE: &str = "50000000-0000-0000-0000-000000000001";
const LINE_TWO: &str = "50000000-0000-0000-0000-000000000002";
const TO_SAVINGS: &str = "70000000-0000-0000-0000-000000000004";
const FROM_EVERYDAY: &str = "70000000-0000-0000-0000-000000000005";
const THEIRS: &str = "70000000-0000-0000-0000-00000000000f";
const RUN: &str = "b7500000-0000-0000-0000-000000000001";
const OTHER_RUN: &str = "b7500000-0000-0000-0000-000000000002";

/// Everyday holds a split row (-25.00 as -15.00 and -10.00, cleared, committed,
/// tagged, with notes and metadata) and one side of a linked transfer
/// (-50.00); Rainy day holds the other side (+50.00). Balances keep B-1.
fn fixture() -> Connection {
    let connection = db::open_in_memory().expect("open");
    wealth_core::apply_schema(&connection).expect("schema");
    connection
        .execute_batch(&format!(
            "INSERT INTO users (id, email) VALUES
               ('{OWNER}', 'harness@example.test'),
               ('{STRANGER}', 'stranger@example.test');
             INSERT INTO categories (id, user_id, name, type, level) VALUES
               ('c0000000-0000-0000-0000-000000000001', '{OWNER}', 'Transfer', 'both', 'type'),
               ('c0000000-0000-0000-0000-000000000002', '{OWNER}', 'Outgoings', 'expense', 'type');
             INSERT INTO categories (id, user_id, name, type, level, parent_id) VALUES
               ('{WEEKLY_SHOP}', '{OWNER}', 'Weekly shop', 'expense', 'sub',
                'c0000000-0000-0000-0000-000000000002');
             INSERT INTO accounts (id, user_id, name, type, balance_minor, initial_balance_minor) VALUES
               ('{EVERYDAY}', '{OWNER}', 'Everyday', 'checking', -7500, 0),
               ('{RAINY_DAY}', '{OWNER}', 'Rainy day', 'savings', 5000, 0),
               ('{SOMEONE_ELSES}', '{STRANGER}', 'Not yours', 'checking', -500, 0);
             INSERT INTO transactions
               (id, user_id, account_id, description, amount_minor, type, date, category, is_split,
                is_cleared, is_reconciled, notes, needs_review, category_confirmed,
                statement_sequence, metadata, created_at, updated_at)
             VALUES
               ('{SPLIT_ROW}', '{OWNER}', '{EVERYDAY}', 'Supermarket', -2500, 'expense', '2024-03-01',
                '', 1, 1, 1, 'kept', 1, 0, 3, '{{\"ref\":\"abc\"}}',
                '2024-03-01T09:00:00.000Z', '2024-03-02T10:30:00.123Z');
             INSERT INTO transaction_tags (transaction_id, tag) VALUES
               ('{SPLIT_ROW}', 'groceries'), ('{SPLIT_ROW}', 'weekly');
             INSERT INTO transaction_splits
               (id, transaction_id, user_id, category, amount_minor, memo, sort_order, created_at, updated_at)
             VALUES
               ('{LINE_ONE}', '{SPLIT_ROW}', '{OWNER}', '{WEEKLY_SHOP}', -1500, 'food', 0,
                '2024-03-01T09:00:00.000Z', '2024-03-01T09:00:00.000Z'),
               ('{LINE_TWO}', '{SPLIT_ROW}', '{OWNER}', '{WEEKLY_SHOP}', -1000, NULL, 1,
                '2024-03-01T09:00:00.000Z', '2024-03-01T09:00:00.000Z');
             INSERT INTO transactions
               (id, user_id, account_id, description, amount_minor, type, date, transfer_account_id)
             VALUES
               ('{TO_SAVINGS}', '{OWNER}', '{EVERYDAY}', 'To savings', -5000, 'transfer', '2024-04-01', '{RAINY_DAY}'),
               ('{FROM_EVERYDAY}', '{OWNER}', '{RAINY_DAY}', 'From everyday', 5000, 'transfer', '2024-04-01', '{EVERYDAY}');
             UPDATE transactions SET linked_transfer_id = '{FROM_EVERYDAY}' WHERE id = '{TO_SAVINGS}';
             UPDATE transactions SET linked_transfer_id = '{TO_SAVINGS}' WHERE id = '{FROM_EVERYDAY}';
             INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date)
             VALUES ('{THEIRS}', '{STRANGER}', '{SOMEONE_ELSES}', 'Theirs', -500, 'expense', '2024-03-05');"
        ))
        .expect("fixture");
    connection
}

fn delete(connection: &mut Connection, id: &str) {
    delete_transaction(connection, DeleteTransaction { id: id.to_owned(), user_id: Some(OWNER.to_owned()) })
        .expect("delete by hand");
}

fn restore(connection: &mut Connection, id: &str) -> Result<bool, String> {
    restore_deleted_transaction(
        connection,
        RestoreDeletedTransaction { id: id.to_owned(), user_id: OWNER.to_owned() },
    )
    .map(|result| result.relinked)
    .map_err(|error| error.code().to_owned())
}

/// Every stored column of one row, as SQLite holds it.
fn stored(connection: &Connection, table: &str, id: &str) -> Vec<SqlValue> {
    let mut statement = connection.prepare(&format!("SELECT * FROM {table} WHERE id = ?1")).unwrap();
    let width = statement.column_count();
    statement
        .query_row([id], |row| (0..width).map(|at| row.get::<_, SqlValue>(at)).collect())
        .expect("the row is there")
}

fn scalar<T: rusqlite::types::FromSql>(connection: &Connection, sql: &str) -> T {
    connection.query_row(sql, [], |row| row.get(0)).expect(sql)
}

fn balance(connection: &Connection, account: &str) -> i64 {
    scalar(connection, &format!("SELECT balance_minor FROM accounts WHERE id = '{account}'"))
}

fn identity_holds(connection: &Connection, account: &str) -> bool {
    scalar::<i64>(
        connection,
        &format!(
            "SELECT a.balance_minor - (a.initial_balance_minor
                      + COALESCE((SELECT SUM(t.amount_minor) FROM transactions t WHERE t.account_id = a.id), 0))
               FROM accounts a WHERE a.id = '{account}'"
        ),
    ) == 0
}

fn owner() -> OwnedRead {
    OwnedRead { user_id: OWNER.to_owned() }
}

#[test]
fn a_row_put_back_is_byte_for_byte_the_row_that_went_with_its_splits_and_tags() {
    let mut connection = fixture();
    let row_before = stored(&connection, "transactions", SPLIT_ROW);
    let lines_before = (stored(&connection, "transaction_splits", LINE_ONE), stored(&connection, "transaction_splits", LINE_TWO));
    let listed_before = serde_json::to_value(
        list_transactions(&connection, owner()).unwrap().answer.transactions.into_iter().find(|row| row.id == SPLIT_ROW).unwrap(),
    )
    .unwrap();

    delete(&mut connection, SPLIT_ROW);
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM transactions WHERE id = '70000000-0000-0000-0000-000000000001'"), 0);
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM transaction_splits"), 0);
    assert_eq!(balance(&connection, EVERYDAY), -5000);
    assert!(identity_holds(&connection, EVERYDAY));

    // The Trash lists it in the boot's own shape, exactly as the register drew it.
    let trash = list_trash(&connection, owner()).unwrap().answer.deleted_transactions;
    assert_eq!(trash.len(), 1);
    let entry = trash.first().unwrap();
    assert_eq!((entry.id.as_str(), entry.account_id.as_str(), entry.split_count), (SPLIT_ROW, EVERYDAY, 2));
    assert_eq!((entry.counterpart_id.as_deref(), entry.import_run_id.as_deref()), (None, None));
    assert_eq!(serde_json::to_value(&entry.transaction).unwrap(), listed_before);

    assert_eq!(restore(&mut connection, SPLIT_ROW), Ok(false));
    assert_eq!(stored(&connection, "transactions", SPLIT_ROW), row_before, "every column as it was");
    assert_eq!(
        (stored(&connection, "transaction_splits", LINE_ONE), stored(&connection, "transaction_splits", LINE_TWO)),
        lines_before,
        "both lines under their own ids, every column as it was"
    );
    assert_eq!(
        scalar::<String>(&connection, "SELECT group_concat(tag, ',') FROM (SELECT tag FROM transaction_tags ORDER BY tag)"),
        "groceries,weekly"
    );
    assert_eq!(balance(&connection, EVERYDAY), -7500);
    assert!(identity_holds(&connection, EVERYDAY));
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM deleted_transactions"), 0);
    // A delete and then a create, in the audit log.
    assert_eq!(
        scalar::<String>(&connection, "SELECT group_concat(action, ',') FROM (SELECT action FROM financial_audit_log ORDER BY seq)"),
        "delete,create"
    );
    // And it cannot be put back twice.
    assert_eq!(restore(&mut connection, SPLIT_ROW), Err("trash_entry_not_found".to_owned()));
}

#[test]
fn a_transfer_is_linked_again_and_its_other_side_gets_back_its_transfer_fields() {
    let mut connection = fixture();
    delete(&mut connection, TO_SAVINGS);
    // The foreign key left the other side on its own; the app re-files it.
    assert_eq!(
        scalar::<Option<String>>(&connection, "SELECT linked_transfer_id FROM transactions WHERE id = '70000000-0000-0000-0000-000000000005'"),
        None
    );
    connection
        .execute_batch(&format!(
            "UPDATE transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = 1
              WHERE id = '{FROM_EVERYDAY}';"
        ))
        .unwrap();
    let entry_counterpart: Option<String> = scalar(&connection, "SELECT counterpart_id FROM deleted_transactions");
    assert_eq!(entry_counterpart.as_deref(), Some(FROM_EVERYDAY));

    assert_eq!(restore(&mut connection, TO_SAVINGS), Ok(true));
    let (link, kind, target, review): (Option<String>, String, Option<String>, i64) = connection
        .query_row(
            "SELECT linked_transfer_id, type, transfer_account_id, needs_review FROM transactions WHERE id = ?1",
            [FROM_EVERYDAY],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap();
    assert_eq!(
        (link.as_deref(), kind.as_str(), target.as_deref(), review),
        (Some(TO_SAVINGS), "transfer", Some(EVERYDAY), 0)
    );
    assert_eq!(
        scalar::<Option<String>>(&connection, "SELECT linked_transfer_id FROM transactions WHERE id = '70000000-0000-0000-0000-000000000004'").as_deref(),
        Some(FROM_EVERYDAY)
    );
    assert_eq!((balance(&connection, EVERYDAY), balance(&connection, RAINY_DAY)), (-7500, 5000));
}

/// Delete one side by hand, re-file the side left behind as ordinary income
/// (what the app does between the two deletes), then delete that side too.
fn delete_the_pair_whole(connection: &mut Connection) {
    delete(connection, TO_SAVINGS);
    connection
        .execute_batch(&format!(
            "UPDATE transactions SET type = 'income', category = NULL, transfer_account_id = NULL, needs_review = 1
              WHERE id = '{FROM_EVERYDAY}';"
        ))
        .unwrap();
    delete(connection, FROM_EVERYDAY);
    // The second entry names the first side, found through the first
    // side's entry, and keeps the transfer it was while it was the other side.
    let (counterpart, own_type): (Option<String>, Option<String>) = connection
        .query_row(
            "SELECT counterpart_id, json_extract(own_before, '$.type') FROM deleted_transactions WHERE id = ?1",
            [FROM_EVERYDAY],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!((counterpart.as_deref(), own_type.as_deref()), (Some(TO_SAVINGS), Some("transfer")));
    // Its kept row is the row as it stood: the re-filed income.
    assert_eq!(
        scalar::<String>(connection, "SELECT json_extract(row_data, '$.type') FROM deleted_transactions WHERE id = '70000000-0000-0000-0000-000000000005'"),
        "income"
    );
}

/// Both sides are one linked transfer again, as they began.
fn the_pair_is_whole(connection: &Connection) {
    for (id, other, target, account) in [
        (TO_SAVINGS, FROM_EVERYDAY, RAINY_DAY, EVERYDAY),
        (FROM_EVERYDAY, TO_SAVINGS, EVERYDAY, RAINY_DAY),
    ] {
        let (link, kind, transfer_account, review, home): (Option<String>, String, Option<String>, i64, String) = connection
            .query_row(
                "SELECT linked_transfer_id, type, transfer_account_id, needs_review, account_id FROM transactions WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap();
        assert_eq!(
            (link.as_deref(), kind.as_str(), transfer_account.as_deref(), review, home.as_str()),
            (Some(other), "transfer", Some(target), 0, account),
            "{id}"
        );
    }
    assert_eq!((balance(connection, EVERYDAY), balance(connection, RAINY_DAY)), (-7500, 5000));
    assert!(identity_holds(connection, EVERYDAY) && identity_holds(connection, RAINY_DAY));
}

#[test]
fn a_transfer_deleted_on_both_sides_comes_back_whole_first_side_first() {
    let mut connection = fixture();
    delete_the_pair_whole(&mut connection);

    // The first side alone: an unlinked transfer, exactly its row_data.
    assert_eq!(restore(&mut connection, TO_SAVINGS), Ok(false));
    let (link, kind): (Option<String>, String) = connection
        .query_row("SELECT linked_transfer_id, type FROM transactions WHERE id = ?1", [TO_SAVINGS], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    assert_eq!((link, kind.as_str()), (None, "transfer"));

    // The second side: linked again, and a transfer again through own_before.
    assert_eq!(restore(&mut connection, FROM_EVERYDAY), Ok(true));
    the_pair_is_whole(&connection);
}

#[test]
fn a_transfer_deleted_on_both_sides_comes_back_whole_second_side_first() {
    let mut connection = fixture();
    delete_the_pair_whole(&mut connection);

    // The second side alone: its own_before is ignored, so it comes back
    // exactly as its row_data says, the re-filed income.
    assert_eq!(restore(&mut connection, FROM_EVERYDAY), Ok(false));
    let (link, kind, target): (Option<String>, String, Option<String>) = connection
        .query_row(
            "SELECT linked_transfer_id, type, transfer_account_id FROM transactions WHERE id = ?1",
            [FROM_EVERYDAY],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .unwrap();
    assert_eq!((link, kind.as_str(), target), (None, "income", None));

    // The first side: linked again, the other side given back its transfer
    // fields through the first side's counterpart_before.
    assert_eq!(restore(&mut connection, TO_SAVINGS), Ok(true));
    the_pair_is_whole(&connection);
}

fn import(connection: &mut Connection, payload: serde_json::Value) -> Result<serde_json::Value, String> {
    let command: ImportTransactions = serde_json::from_value(payload).expect("command");
    import_transactions(connection, command)
        .map(|result| serde_json::to_value(result).unwrap())
        .map_err(|error| error.code().to_owned())
}

fn three_rows(run: &str) -> serde_json::Value {
    json!([
        { "description": "Row one", "amount": "-2.00", "type": "expense", "date": "2024-05-01",
          "import_source": "file-import", "import_source_id": "post:r1:0", "import_run_id": run },
        { "description": "Row two", "amount": "-3.00", "type": "expense", "date": "2024-05-01",
          "import_source": "file-import", "import_source_id": "post:r1:1", "import_run_id": run },
        { "description": "Row three", "amount": "-4.00", "type": "expense", "date": "2024-05-01",
          "import_source": "file-import", "import_source_id": "post:r1:2", "import_run_id": run },
    ])
}

fn with_a_run(connection: &Connection) {
    connection
        .execute_batch(&format!(
            "INSERT INTO import_runs (id, user_id, account_id, kind, file_name)
               VALUES ('{RUN}', '{OWNER}', '{EVERYDAY}', 'csv', 'november.csv'),
                      ('{OTHER_RUN}', '{OWNER}', '{RAINY_DAY}', 'ofx', NULL);"
        ))
        .unwrap();
}

fn id_of(connection: &Connection, description: &str) -> String {
    scalar(connection, &format!("SELECT id FROM transactions WHERE description = '{description}'"))
}

#[test]
fn a_row_that_has_come_in_again_cannot_be_put_back_and_the_attempt_changes_nothing() {
    let mut connection = fixture();
    with_a_run(&connection);
    import(&mut connection, json!({ "user_id": OWNER, "account_id": EVERYDAY, "rows": three_rows(RUN) })).unwrap();
    let row_one = id_of(&connection, "Row one");
    delete(&mut connection, &row_one);
    // The same source row, imported again with no import named.
    import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": EVERYDAY, "rows": [
            { "description": "Row one", "amount": "-2.00", "type": "expense", "date": "2024-05-01",
              "import_source": "file-import", "import_source_id": "post:r1:0" } ] }),
    )
    .unwrap();
    let before = (
        balance(&connection, EVERYDAY),
        scalar::<i64>(&connection, "SELECT COUNT(*) FROM transactions"),
        scalar::<i64>(&connection, "SELECT COUNT(*) FROM financial_audit_log"),
        scalar::<i64>(&connection, "SELECT COUNT(*) FROM deleted_transactions"),
    );
    assert_eq!(restore(&mut connection, &row_one), Err("restore_would_duplicate".to_owned()));
    let after = (
        balance(&connection, EVERYDAY),
        scalar::<i64>(&connection, "SELECT COUNT(*) FROM transactions"),
        scalar::<i64>(&connection, "SELECT COUNT(*) FROM financial_audit_log"),
        scalar::<i64>(&connection, "SELECT COUNT(*) FROM deleted_transactions"),
    );
    assert_eq!(before, after);
    assert_eq!(before.0, -7500 - 900, "the row is counted once");
    assert!(identity_holds(&connection, EVERYDAY));
}

#[test]
fn a_row_taken_back_for_good_leaves_no_entry_and_still_moves_the_balance() {
    let mut connection = fixture();
    delete_transaction_for_good(
        &mut connection,
        DeleteTransaction { id: SPLIT_ROW.to_owned(), user_id: Some(OWNER.to_owned()) },
    )
    .unwrap();
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM deleted_transactions"), 0);
    assert_eq!(balance(&connection, EVERYDAY), -5000);
    assert!(identity_holds(&connection, EVERYDAY));
    assert_eq!(restore(&mut connection, SPLIT_ROW), Err("trash_entry_not_found".to_owned()));
}

#[test]
fn thirty_days_keeps_an_entry_twenty_nine_days_old_and_takes_one_thirty_one_days_old() {
    let mut connection = fixture();
    delete(&mut connection, SPLIT_ROW);
    delete(&mut connection, TO_SAVINGS);
    connection
        .execute_batch(&format!(
            "UPDATE deleted_transactions SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-29 days')
              WHERE id = '{SPLIT_ROW}';
             UPDATE deleted_transactions SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-31 days')
              WHERE id = '{TO_SAVINGS}';"
        ))
        .unwrap();
    let purged = purge_expired_trash(&mut connection, PurgeExpiredTrash {}).unwrap();
    assert_eq!(purged.answer.removed, 1);
    assert_eq!(
        scalar::<String>(&connection, "SELECT group_concat(id) FROM deleted_transactions"),
        SPLIT_ROW
    );
    // Nothing in the ledger moved: an expired entry is only the Trash's.
    assert_eq!(balance(&connection, EVERYDAY), 0);
}

#[test]
fn the_trash_lists_newest_first_and_empties_by_id_or_whole_and_never_reaches_another_login() {
    let mut connection = fixture();
    delete(&mut connection, SPLIT_ROW);
    delete(&mut connection, TO_SAVINGS);
    delete_transaction(&mut connection, DeleteTransaction { id: THEIRS.to_owned(), user_id: Some(STRANGER.to_owned()) })
        .unwrap();
    connection
        .execute(
            "UPDATE deleted_transactions SET deleted_at = '2024-01-01T00:00:00.000Z' WHERE id = ?1",
            [SPLIT_ROW],
        )
        .unwrap();
    let listed: Vec<String> =
        list_trash(&connection, owner()).unwrap().answer.deleted_transactions.into_iter().map(|entry| entry.id).collect();
    assert_eq!(listed, vec![TO_SAVINGS.to_owned(), SPLIT_ROW.to_owned()]);

    // Another login's entry, named, is never reached; nor can it be restored.
    let removed = empty_trash(
        &mut connection,
        EmptyTrash { user_id: OWNER.to_owned(), ids: Some(vec![THEIRS.to_owned(), SPLIT_ROW.to_owned(), SPLIT_ROW.to_owned()]) },
    )
    .unwrap();
    assert_eq!(removed.answer.removed, 1);
    assert_eq!(restore(&mut connection, THEIRS), Err("trash_entry_not_found".to_owned()));
    let removed = empty_trash(&mut connection, EmptyTrash { user_id: OWNER.to_owned(), ids: None }).unwrap();
    assert_eq!(removed.answer.removed, 1);
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM deleted_transactions"), 1, "the stranger's stays");
}

#[test]
fn undoing_two_rows_of_three_puts_them_in_the_trash_marked_with_the_import_and_closes_it() {
    let mut connection = fixture();
    with_a_run(&connection);
    import(&mut connection, json!({ "user_id": OWNER, "account_id": EVERYDAY, "rows": three_rows(RUN) })).unwrap();
    assert_eq!(scalar::<i64>(&connection, &format!("SELECT COUNT(*) FROM transactions WHERE import_run_id = '{RUN}'")), 3);
    let (one, two) = (id_of(&connection, "Row one"), id_of(&connection, "Row two"));

    // A row from elsewhere is refused, and nothing changes.
    let refused = undo_import_run(
        &mut connection,
        UndoImportRun { user_id: OWNER.to_owned(), run_id: RUN.to_owned(), ids: vec![one.clone(), SPLIT_ROW.to_owned()] },
    )
    .unwrap_err();
    assert_eq!(refused.code(), "import_row_not_in_run");
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM deleted_transactions"), 0);
    // Another login cannot undo it.
    let refused = undo_import_run(
        &mut connection,
        UndoImportRun { user_id: STRANGER.to_owned(), run_id: RUN.to_owned(), ids: vec![] },
    )
    .unwrap_err();
    assert_eq!(refused.code(), "import_run_not_found");

    let undone = undo_import_run(
        &mut connection,
        UndoImportRun { user_id: OWNER.to_owned(), run_id: RUN.to_owned(), ids: vec![one.clone(), two.clone(), one.clone()] },
    )
    .unwrap();
    assert_eq!(undone.answer.removed, 2);
    assert_eq!(scalar::<i64>(&connection, &format!("SELECT COUNT(*) FROM transactions WHERE import_run_id = '{RUN}'")), 1);
    assert_eq!(scalar::<i64>(&connection, &format!("SELECT COUNT(*) FROM deleted_transactions WHERE import_run_id = '{RUN}'")), 2);
    assert!(scalar::<Option<String>>(&connection, &format!("SELECT undone_at FROM import_runs WHERE id = '{RUN}'")).is_some());
    assert_eq!(balance(&connection, EVERYDAY), -7500 - 400);
    assert!(identity_holds(&connection, EVERYDAY));

    // The list says so.
    let runs = list_import_runs(&connection, owner()).unwrap().answer.import_runs;
    let run = runs.iter().find(|run| run.id == RUN).unwrap();
    assert_eq!((run.rows_in_ledger, run.rows_in_trash, run.kind.as_str()), (1, 2, "csv"));
    assert_eq!(run.file_name.as_deref(), Some("november.csv"));

    // An undone import takes no more rows.
    let late = import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": EVERYDAY, "rows": [
            { "description": "Late", "amount": "-1.00", "type": "expense", "date": "2024-05-02", "import_run_id": RUN } ] }),
    );
    assert_eq!(late, Err("import_run_not_found".to_owned()));

    // The undo can itself be undone, one row at a time, and the row names its import again.
    assert_eq!(restore(&mut connection, &two), Ok(false));
    assert_eq!(scalar::<i64>(&connection, &format!("SELECT COUNT(*) FROM transactions WHERE import_run_id = '{RUN}'")), 2);
    assert_eq!(balance(&connection, EVERYDAY), -7500 - 700);
}

#[test]
fn an_import_into_another_account_or_of_another_login_is_refused_and_writes_nothing() {
    let mut connection = fixture();
    with_a_run(&connection);
    let wrong_account = import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": RAINY_DAY, "rows": three_rows(RUN) }),
    );
    assert_eq!(wrong_account, Err("import_run_not_found".to_owned()));
    let wrong_login = import(
        &mut connection,
        json!({ "user_id": STRANGER, "account_id": SOMEONE_ELSES, "rows": three_rows(RUN) }),
    );
    assert_eq!(wrong_login, Err("import_run_not_found".to_owned()));
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM transactions"), 4);
}

#[test]
fn an_import_can_record_itself_in_the_same_call_and_its_rows_read_back_with_their_imported_image() {
    let mut connection = fixture();
    let rows = json!([
        { "description": "Coffee", "amount": "-4.25", "type": "expense", "date": "2024-05-01" },
        { "description": "Bus", "amount": "-2.50", "type": "expense", "date": "2024-05-01" },
    ]);
    let answer = import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": EVERYDAY, "rows": rows,
                "run": { "kind": "qif", "file_name": "may.qif" } }),
    )
    .unwrap();
    let run = answer.get("import_run_id").and_then(serde_json::Value::as_str).expect("the run's id comes back").to_owned();
    assert_eq!(answer.get("answer").unwrap(), &json!({ "inserted": 2, "skipped": 0, "idempotent": false }));

    // A second chunk names the same run at call level.
    import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": EVERYDAY, "import_run_id": run,
                "rows": [{ "description": "Lunch", "amount": "-6.00", "type": "expense", "date": "2024-05-02" }] }),
    )
    .unwrap();

    // A row edited since it was imported.
    connection.execute("UPDATE transactions SET description = 'Coffee shop' WHERE description = 'Coffee'", []).unwrap();
    let read = list_import_run_rows(&connection, ImportRunRead { user_id: OWNER.to_owned(), run_id: run.clone() })
        .unwrap()
        .answer;
    assert_eq!((read.run.kind.as_str(), read.run.rows_in_ledger), ("qif", 3));
    assert_eq!(read.rows.len(), 3);
    let coffee = read.rows.iter().find(|row| row.transaction.description == "Coffee shop").unwrap();
    assert_eq!(coffee.imported.as_ref().and_then(|image| image.get("description")), Some(&json!("Coffee")));
    assert_eq!(coffee.imported.as_ref().and_then(|image| image.get("amount")), Some(&json!("-4.25")));

    // One call names one import.
    let both = import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": EVERYDAY, "import_run_id": run,
                "run": { "kind": "csv" }, "rows": [] }),
    );
    assert_eq!(both, Err("import_run_ambiguous".to_owned()));
    // A kind the file does not know is refused by the file, and nothing lands.
    let odd = import(
        &mut connection,
        json!({ "user_id": OWNER, "account_id": EVERYDAY, "run": { "kind": "xls" },
                "rows": [{ "description": "No", "amount": "-1.00", "type": "expense", "date": "2024-05-02" }] }),
    );
    assert_eq!(odd, Err("constraint_violated".to_owned()));
    assert_eq!(scalar::<i64>(&connection, "SELECT COUNT(*) FROM import_runs"), 1);

    // Another login cannot read it.
    let refused = list_import_run_rows(&connection, ImportRunRead { user_id: STRANGER.to_owned(), run_id: run }).unwrap_err();
    assert_eq!(refused.code(), "import_run_not_found");
}

#[test]
fn the_wipe_takes_the_trash_and_the_imports_with_the_accounts() {
    let mut connection = fixture();
    with_a_run(&connection);
    delete(&mut connection, SPLIT_ROW);
    wipe_user_financial_data(
        &mut connection,
        serde_json::from_value::<WipeUserFinancialData>(json!({ "user_id": OWNER, "confirm": CONFIRMATION })).unwrap(),
    )
    .unwrap();
    assert_eq!(scalar::<i64>(&connection, &format!("SELECT COUNT(*) FROM deleted_transactions WHERE user_id = '{OWNER}'")), 0);
    assert_eq!(scalar::<i64>(&connection, &format!("SELECT COUNT(*) FROM import_runs WHERE user_id = '{OWNER}'")), 0);
}
