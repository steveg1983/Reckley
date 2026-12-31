//! The ledger file's schema version, and the upgrade from each version to the
//! next.
//!
//! # Why this exists
//!
//! A ledger gets its schema on the day it is created and never again:
//! [`crate::apply_schema`] runs `schema.sql` on a fresh file, and opening an
//! existing one applies nothing. Until 7 Nov 2026 that was enough, because the
//! schema had never changed since the desktop shipped. The budgets table then
//! gained two columns and a CHECK (`repeat_count`, `repeat_unit`,
//! `budgets_repeat_check` — the owner's "any repeat interval"), and every file
//! made by 0.1.6 or earlier would have failed its first budget read. This is
//! the mechanism that was always going to be needed, built for the first
//! change that needed it.
//!
//! # The version
//!
//! `PRAGMA user_version`, an integer in the file header. `schema.sql` stamps
//! [`SCHEMA_VERSION`] into every file it makes; a file made before any stamp
//! reads 0, which is exactly "every file before 7 Nov 2026". The
//! `schema_meta.schema_version` row the schema's section 0 documents was never
//! written by anything, so it is not what this reads — a pragma needs no table
//! to be right about.
//!
//! # The upgrade
//!
//! Applied inside one transaction, the version stamped as its last statement
//! — so a crash mid-step leaves the file at the version it was, with nothing
//! half-done, and the next open does it again. SQLite can `ADD COLUMN` but
//! cannot add or change a CHECK, so a change that touches one REBUILDS the
//! table by the documented twelve-step procedure: foreign keys off (outside
//! the transaction, where the pragma takes), the new table made under a
//! temporary name, the rows copied, the old table dropped, the new one
//! renamed, the indexes remade, `foreign_key_check` run before the commit,
//! foreign keys back on and READ BACK.
//!
//! The new table's DDL is lifted from `schema.sql` itself rather than copied
//! here, for the reason [`crate::SCHEMA_SQL`] gives about copies: a rebuild
//! that drifted from the schema would make an upgraded file differ from a new
//! one in a way nothing would report. And because the rebuild always makes the
//! CURRENT shape, a file is brought from whatever version it is to the current
//! one in ONE rebuild. Which columns it copies is read off the two tables
//! (`pragma_table_info`), not off a per-version list: every column the old
//! table has that the new one keeps is copied under its name, a column the
//! old table lacks is left to its default, and a column whose MEANING moved
//! is translated by name — today the one such is the old `rollover` flag
//! becoming the `rollover_mode` word. The second change (version 2, the same
//! day as the first) made that the rule rather than a chain of per-version
//! steps, each of which would have had to know the DDL of a shape that no
//! longer exists, and would have refused a file that was merely stamped low.
//!
//! # The versions
//!
//! * **0 → 1** (7 Nov 2026): `repeat_count`, `repeat_unit`,
//!   `budgets_repeat_check` — the owner's "any repeat interval".
//! * **1 → 2** (7 Nov 2026): `rollover_mode` with `budgets_rollover_check`, in
//!   place of `rollover` and `rollover_amount_minor` — the owner's "rollover
//!   modes". A row that was carrying under the old flag is read as carrying its
//!   surplus, which is the one thing the old fold carried by default; the
//!   stored amount is let go, because the app derives the carry now
//!   (`utils/budgetEvaluation`) and the stored figure was already stale.
//! * **2 → 3** (7 Nov 2026, again): `pace_shape` with `budgets_pace_check` —
//!   the owner's "pace shape". A column the old table lacks, left to its
//!   default by the introspecting copy; nothing is translated.
//! * **3 → 4** (7 Nov 2026, once more): `rollover_to` with
//!   `budgets_rollover_to_check` — where a surplus goes. Nullable, left NULL
//!   by the copy; nothing is translated.
//! * **4 → 5** (2 Dec 2026): two NEW tables, `expected_items` and
//!   `expected_item_says` (what is expected, as stored). Nothing is rebuilt
//!   for them: each is made from `schema.sql`'s own statement when the file
//!   lacks it, with its indexes, so an older file gains them empty and a file
//!   merely stamped low keeps the rows it already holds.
//! * **5 → 6** (3 Dec 2026): four NEW COLUMNS at the end of `transactions`,
//!   where a row came from and the expected occurrence it remembers. Added
//!   with `ADD COLUMN`, each line lifted from `schema.sql`'s own table, when
//!   the file lacks it: no table is rebuilt, nothing is copied, and every row
//!   already there reads NULL — unknown, which is what it is.
//! * **6 → 7** (3 Dec 2026): five NEW COLUMNS at the end of `accounts`,
//!   `interest_rate_e4` with `accounts_interest_rate_bounded` — the yearly rate
//!   the owner types on a loan — and how the lender charges interest with a
//!   loan's three terms (`interest_method`, `loan_amount_borrowed_minor`,
//!   `loan_monthly_payment_minor`, `loan_term_months`), each with its CHECK.
//!   The 5 → 6 mechanism unchanged: lifted from `schema.sql`, added with
//!   `ADD COLUMN` when the file lacks it, and every account already there
//!   reads NULL, which is "not said".
//! * **7 → 8** (3 Dec 2026): the Trash and an import as one thing. Two NEW
//!   tables, `import_runs` and `deleted_transactions`, made from `schema.sql`'s
//!   own statements as the 4 → 5 tables were, and one NEW COLUMN at the end of
//!   `transactions`, `import_run_id`, added as the 5 → 6 columns were. Every
//!   row already there names no import, which is the truth: imports made
//!   before this version were never recorded as one thing. A new version
//!   rather than a share of 7: 7 has not shipped either (0.1.8 is at 4), but
//!   every feature since 4 has taken its own, so a file a development build
//!   made at 7 is still brought forward.
//! * **8 → 9** (27 Dec 2026): two NEW tables, `investment_events` and
//!   `investment_prices`, the trades and past prices behind a holding, made
//!   from `schema.sql`'s own statements as the 4 → 5 tables were. A holding
//!   already there has no history, which is the truth: this file never kept
//!   one, and the app writes its first event when one is next needed.
//! * **9 → 10** (29 Dec 2026): `counterpart_amount_minor` at the end of
//!   `expected_items` and of `expected_item_says`, the other account's figure
//!   for an expected transfer between currencies. Added as the 5 → 6 columns
//!   were; every row already there reads NULL, "the same figure".
//! * **10 → 11** (31 Dec 2026): two NEW tables, `attachments` and
//!   `attachment_removals`, with the trigger that fills the second when a row
//!   leaves the first. Made as the 4 → 5 tables were, empty.

use rusqlite::Connection;

use crate::error::{CoreError, CoreResult};

/// The version `schema.sql` stamps into a file it makes, and the one this
/// build upgrades to. Raised in the same commit as the change it names.
pub const SCHEMA_VERSION: i64 = 11;

/// The columns whose meaning moved between versions: the new column, the old
/// one it is read from, and the expression that reads it. Today the one such
/// is the old `rollover` flag as the word it meant — a row carrying under the
/// old fold carried its surplus; version 2 has the word itself.
const TRANSLATED_COLUMNS: &[(&str, &str, &str)] = &[(
    "rollover_mode",
    "rollover",
    "CASE WHEN rollover <> 0 THEN 'surplus' ELSE 'none' END",
)];

/// The file's schema version — 0 for a file made before any stamp.
///
/// # Errors
/// [`CoreError::Storage`] if the pragma cannot be read.
pub fn file_version(connection: &Connection) -> CoreResult<i64> {
    Ok(connection.pragma_query_value(None, "user_version", |row| row.get(0))?)
}

/// Bring a file to [`SCHEMA_VERSION`], one step at a time; a file already
/// there is left exactly as it was. Answers the version the file is now at.
///
/// # Errors
/// [`CoreError::Storage`] if a step fails — the file is then at the version
/// it was, and nothing in it changed.
pub fn upgrade_schema(connection: &mut Connection) -> CoreResult<i64> {
    let before = file_version(connection)?;
    if before >= SCHEMA_VERSION {
        return Ok(before);
    }

    // Off OUTSIDE the transaction: inside one the pragma is a silent no-op,
    // which is the failure `db::configure` exists to catch.
    connection.pragma_update(None, "foreign_keys", false)?;
    let stepped = step_to_current(connection);
    let restored = connection.pragma_update(None, "foreign_keys", true);
    stepped?;
    restored?;
    let enforced: i64 = connection.pragma_query_value(None, "foreign_keys", |row| row.get(0))?;
    if enforced != 1 {
        return Err(fault(
            "PRAGMA foreign_keys did not come back on after the schema upgrade. Every ON DELETE \
             SET NULL in the schema would be inert; refusing to continue on this connection.",
        ));
    }
    file_version(connection)
}

/// Every step from the file's version to the current one, in one transaction.
fn step_to_current(connection: &mut Connection) -> CoreResult<()> {
    let transaction = connection.transaction()?;
    if file_version(&transaction)? < SCHEMA_VERSION {
        rebuild_budgets(&transaction)?;
        add_missing_tables(&transaction)?;
        add_missing_columns(&transaction)?;
    }
    let violations: i64 = transaction.query_row(
        "SELECT COUNT(*) FROM pragma_foreign_key_check",
        [],
        |row| row.get(0),
    )?;
    if violations > 0 {
        return Err(fault(&format!(
            "the schema upgrade left {violations} foreign-key violation(s); rolled back"
        )));
    }
    transaction.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    transaction.commit()?;
    Ok(())
}

/// The budgets table rebuilt to the current `schema.sql` shape, its rows
/// copied, its index remade — inside the caller's transaction.
///
/// The new table is made first so its columns can be READ beside the old
/// one's: a column both have is copied under its name; one only the new table
/// has is left to its default (the interval pair's NULLs are what
/// `budgets_repeat_check` requires of every row that is not `every`, and no
/// older row is); one named in [`TRANSLATED_COLUMNS`] is read through its
/// expression when the old table has the column it reads from.
fn rebuild_budgets(transaction: &rusqlite::Transaction<'_>) -> CoreResult<()> {
    let create = schema_statement("CREATE TABLE budgets (", ") STRICT;")?
        .replacen("CREATE TABLE budgets (", "CREATE TABLE budgets_rebuilt (", 1);
    transaction.execute_batch(&create)?;

    let old_columns = column_names(transaction, "budgets")?;
    let mut into = Vec::new();
    let mut from = Vec::new();
    for column in column_names(transaction, "budgets_rebuilt")? {
        if old_columns.contains(&column) {
            into.push(column.clone());
            from.push(column);
        } else if let Some((_, _, expression)) = TRANSLATED_COLUMNS
            .iter()
            .find(|(new, source, _)| *new == column && old_columns.iter().any(|old| old == source))
        {
            into.push(column);
            from.push((*expression).to_owned());
        }
    }

    let index = schema_statement("CREATE INDEX idx_budgets_user ON budgets(", ";")?;
    transaction.execute_batch(&format!(
        "INSERT INTO budgets_rebuilt ({})\n\
           SELECT {} FROM budgets;\n\
         DROP TABLE budgets;\n\
         ALTER TABLE budgets_rebuilt RENAME TO budgets;\n\
         {index}",
        into.join(", "),
        from.join(", "),
    ))?;
    Ok(())
}

/// The tables a later version ADDED, as `schema.sql` states them, with their
/// indexes: the opening of each statement and its terminator. Order matters,
/// because the says name the items.
const ADDED_TABLES: &[(&str, &[(&str, &str)])] = &[
    (
        "expected_items",
        &[
            ("CREATE TABLE expected_items (", ") STRICT;"),
            ("CREATE INDEX idx_expected_items_user ON expected_items(", ";"),
            ("CREATE UNIQUE INDEX expected_items_id_user_unique ON expected_items(", ";"),
        ],
    ),
    (
        "expected_item_says",
        &[
            ("CREATE TABLE expected_item_says (", ") STRICT;"),
            ("CREATE INDEX idx_expected_item_says_user ON expected_item_says(", ";"),
        ],
    ),
    // Version 8. The imports before the column that names them.
    (
        "import_runs",
        &[
            ("CREATE TABLE import_runs (", ") STRICT;"),
            ("CREATE INDEX idx_import_runs_user ON import_runs(", ";"),
        ],
    ),
    (
        "deleted_transactions",
        &[
            ("CREATE TABLE deleted_transactions (", ") STRICT;"),
            ("CREATE INDEX idx_deleted_transactions_user ON deleted_transactions(", ";"),
            ("CREATE INDEX idx_deleted_transactions_deleted_at ON deleted_transactions(", ";"),
        ],
    ),
    // Version 9.
    (
        "investment_events",
        &[
            ("CREATE TABLE investment_events (", ") STRICT;"),
            ("CREATE INDEX idx_investment_events_account ON investment_events(", ";"),
            ("CREATE INDEX idx_investment_events_symbol ON investment_events(", ";"),
        ],
    ),
    (
        "investment_prices",
        &[
            ("CREATE TABLE investment_prices (", ") STRICT;"),
            ("CREATE INDEX idx_investment_prices_day ON investment_prices(", ";"),
        ],
    ),
    // Version 11. The removals before the trigger that writes them.
    ("attachment_removals", &[("CREATE TABLE attachment_removals (", ") STRICT;")]),
    (
        "attachments",
        &[
            ("CREATE TABLE attachments (", ") STRICT;"),
            ("CREATE INDEX idx_attachments_transaction ON attachments(", ";"),
            ("CREATE INDEX idx_attachments_trashed ON attachments(", ";"),
            ("CREATE TRIGGER trg_attachment_removed AFTER DELETE ON attachments", "END;"),
        ],
    ),
];

/// Every table a later version added that this file lacks, made empty from
/// `schema.sql`'s own statements, inside the caller's transaction. A table
/// the file already has is left exactly as it is, rows and all.
fn add_missing_tables(transaction: &rusqlite::Transaction<'_>) -> CoreResult<()> {
    for (table, statements) in ADDED_TABLES {
        if !column_names(transaction, table)?.is_empty() {
            continue;
        }
        for (opening, terminator) in *statements {
            transaction.execute_batch(&schema_statement(opening, terminator)?)?;
        }
    }
    Ok(())
}

/// The columns a later version ADDED to an existing table, in the order
/// `schema.sql` declares them: the table, and each column's name. Each is
/// lifted whole from the table's own statement, so an upgraded file and a new
/// one carry the same definition, CHECK and all.
const ADDED_COLUMNS: &[(&str, &str, &[&str])] = &[
    (
        "transactions",
        "CREATE TABLE transactions (",
        &[
            "origin",
            "origin_expected_item_id",
            "origin_pattern_subject",
            "origin_occurrence_date",
            "import_run_id",
        ],
    ),
    (
        "accounts",
        "CREATE TABLE accounts (",
        &[
            "interest_rate_e4",
            "interest_method",
            "loan_amount_borrowed_minor",
            "loan_monthly_payment_minor",
            "loan_term_months",
        ],
    ),
    // Version 10.
    ("expected_items", "CREATE TABLE expected_items (", &["counterpart_amount_minor"]),
    ("expected_item_says", "CREATE TABLE expected_item_says (", &["counterpart_amount_minor"]),
];

/// Every column a later version added that this file lacks, appended with
/// `ADD COLUMN` inside the caller's transaction. A column the file already has
/// is left exactly as it is.
fn add_missing_columns(transaction: &rusqlite::Transaction<'_>) -> CoreResult<()> {
    for (table, opening, columns) in ADDED_COLUMNS {
        let present = column_names(transaction, table)?;
        let statement = schema_statement(opening, ") STRICT;")?;
        for column in *columns {
            if present.iter().any(|name| name == column) {
                continue;
            }
            let definition = column_definition(&statement, column)?;
            transaction.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {definition};"))?;
        }
    }
    Ok(())
}

/// One column's definition in a CREATE TABLE statement: the line that opens
/// with its name, without the comma that ends it.
fn column_definition(statement: &str, column: &str) -> CoreResult<String> {
    statement
        .lines()
        .map(str::trim)
        .find(|line| {
            line.strip_prefix(column)
                .is_some_and(|rest| rest.starts_with(' '))
        })
        .map(|line| line.trim_end_matches(',').to_owned())
        .ok_or_else(|| fault(&format!("schema.sql no longer declares the column {column:?}")))
}

/// A table's column names, in declared order, off the file itself.
fn column_names(transaction: &rusqlite::Transaction<'_>, table: &str) -> CoreResult<Vec<String>> {
    let mut statement = transaction.prepare("SELECT name FROM pragma_table_info(?1)")?;
    let names = statement
        .query_map([table], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(names)
}

/// One statement of `schema.sql`, from its opening text to and including the
/// first `terminator` after it. A schema that no longer contains the opening
/// is a fault, not a silent empty rebuild.
fn schema_statement(opening: &str, terminator: &str) -> CoreResult<String> {
    let start = crate::SCHEMA_SQL
        .find(opening)
        .ok_or_else(|| fault(&format!("schema.sql no longer contains {opening:?}")))?;
    let rest = &crate::SCHEMA_SQL[start..];
    let end = rest
        .find(terminator)
        .and_then(|at| at.checked_add(terminator.len()))
        .ok_or_else(|| fault(&format!("schema.sql's {opening:?} has no {terminator:?}")))?;
    Ok(rest[..end].to_owned())
}

fn fault(message: &str) -> CoreError {
    CoreError::Storage(rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_MISUSE),
        Some(message.to_owned()),
    ))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::{file_version, upgrade_schema, SCHEMA_VERSION};
    use rusqlite::Connection;

    /// A version-0 budgets table: the DDL every file before 7 Nov 2026 holds,
    /// kept here as the fixture of the shape the upgrade must read. Column by
    /// column what `schema.sql` had on 6 Nov 2026 — no `repeat_count`, no
    /// `repeat_unit`, no `budgets_repeat_check`, and no `every` in the list.
    const BUDGETS_V0: &str = "CREATE TABLE budgets_v0 (
      id            TEXT PRIMARY KEY,
      user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      amount_minor  INTEGER NOT NULL,
      period        TEXT NOT NULL CHECK (period IN ('weekly','biweekly','monthly','quarterly','yearly','custom')),
      category      TEXT,
      category_id   TEXT REFERENCES categories(id) ON DELETE SET NULL,
      start_date    TEXT NOT NULL CHECK (start_date LIKE '____-__-__'),
      end_date      TEXT CHECK (end_date IS NULL OR end_date LIKE '____-__-__'),
      spent_minor           INTEGER NOT NULL DEFAULT 0,
      rollover              INTEGER NOT NULL DEFAULT 0 CHECK (rollover IN (0,1)),
      rollover_amount_minor INTEGER NOT NULL DEFAULT 0,
      alert_threshold_bp INTEGER NOT NULL DEFAULT 8000 CHECK (alert_threshold_bp BETWEEN 0 AND 10000),
      is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
      notes         TEXT,
      metadata      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata)),
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      CONSTRAINT budgets_money_bounded CHECK (
        amount_minor          BETWEEN -1000000000000000 AND 1000000000000000 AND
        spent_minor           BETWEEN -1000000000000000 AND 1000000000000000 AND
        rollover_amount_minor BETWEEN -1000000000000000 AND 1000000000000000),
      CONSTRAINT budgets_period_ordered CHECK (end_date IS NULL OR end_date >= start_date)
    ) STRICT;";

    /// A version-1 budgets table: what `schema.sql` had between the two
    /// changes of 7 Nov 2026 — the interval pair and its CHECKs, and still the
    /// old rollover flag and amount.
    const BUDGETS_V1: &str = "CREATE TABLE budgets_v1 (
      id            TEXT PRIMARY KEY,
      user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      amount_minor  INTEGER NOT NULL,
      period        TEXT NOT NULL CHECK (period IN ('weekly','biweekly','monthly','quarterly','yearly','custom','every')),
      repeat_count  INTEGER,
      repeat_unit   TEXT,
      category      TEXT,
      category_id   TEXT REFERENCES categories(id) ON DELETE SET NULL,
      start_date    TEXT NOT NULL CHECK (start_date LIKE '____-__-__'),
      end_date      TEXT CHECK (end_date IS NULL OR end_date LIKE '____-__-__'),
      spent_minor           INTEGER NOT NULL DEFAULT 0,
      rollover              INTEGER NOT NULL DEFAULT 0 CHECK (rollover IN (0,1)),
      rollover_amount_minor INTEGER NOT NULL DEFAULT 0,
      alert_threshold_bp INTEGER NOT NULL DEFAULT 8000 CHECK (alert_threshold_bp BETWEEN 0 AND 10000),
      is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
      notes         TEXT,
      metadata      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata)),
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      CONSTRAINT budgets_money_bounded CHECK (
        amount_minor          BETWEEN -1000000000000000 AND 1000000000000000 AND
        spent_minor           BETWEEN -1000000000000000 AND 1000000000000000 AND
        rollover_amount_minor BETWEEN -1000000000000000 AND 1000000000000000),
      CONSTRAINT budgets_period_ordered CHECK (end_date IS NULL OR end_date >= start_date),
      CONSTRAINT budgets_repeat_check CHECK (
        (period = 'every' AND repeat_count IS NOT NULL AND repeat_count >= 1
          AND repeat_unit IS NOT NULL AND repeat_unit IN ('week','month'))
        OR (period <> 'every' AND repeat_count IS NULL AND repeat_unit IS NULL))
    ) STRICT;";

    const OWNER: &str = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";

    /// A file exactly as an earlier build would have left it: the current
    /// schema with its budgets table swapped for the given version's, two
    /// budgets in it — one carrying under the old flag, one not — and the
    /// version stamped (0 is what a file made before any stamp reads).
    fn an_older_file(path: &std::path::Path, version: i64) {
        let (ddl, temp, extra_columns, extra_values) = if version == 0 {
            (BUDGETS_V0, "budgets_v0", "", "")
        } else {
            (BUDGETS_V1, "budgets_v1", ", repeat_count, repeat_unit", ", 2, 'month'")
        };
        let connection = Connection::open(path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch("PRAGMA foreign_keys = OFF")
            .unwrap();
        connection
            .execute_batch(&format!(
                "BEGIN;
                 {ddl}
                 DROP TABLE budgets;
                 ALTER TABLE {temp} RENAME TO budgets;
                 CREATE INDEX idx_budgets_user ON budgets(user_id);
                 INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date, notes)
                   VALUES ('b-1', '{OWNER}', 'Food', 7010, 'monthly', '2026-01-01', 'kept');
                 INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date, rollover, rollover_amount_minor{extra_columns})
                   VALUES ('b-carry', '{OWNER}', 'Fuel', 5000, '{period}', '2026-01-01', 1, 1234{extra_values});
                 PRAGMA user_version = {version};
                 COMMIT;",
                period = if version == 0 { "monthly" } else { "every" },
            ))
            .unwrap();
        connection
            .execute_batch("PRAGMA foreign_keys = ON")
            .unwrap();
    }

    fn columns_of(connection: &Connection, table: &str) -> Vec<String> {
        let mut statement = connection
            .prepare(&format!("SELECT name FROM pragma_table_info('{table}')"))
            .unwrap();
        statement
            .query_map([], |row| row.get::<_, String>(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn a_file_the_schema_makes_is_already_at_the_current_version_and_is_left_alone() {
        let mut connection = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&connection).unwrap();
        assert_eq!(file_version(&connection).unwrap(), SCHEMA_VERSION);

        let after = upgrade_schema(&mut connection).unwrap();
        assert_eq!(after, SCHEMA_VERSION);
        assert!(columns_of(&connection, "budgets").iter().any(|c| c == "repeat_count"));
        assert!(columns_of(&connection, "budgets").iter().any(|c| c == "rollover_mode"));
    }

    #[test]
    fn a_version_zero_file_is_rebuilt_with_its_budgets_kept_and_the_new_rule_enforced() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v0.db");
        an_older_file(&path, 0);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 0);
        assert!(!columns_of(&connection, "budgets").iter().any(|c| c == "repeat_count"));

        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);

        // The shape is the current schema's, column for column.
        let fresh = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&fresh).unwrap();
        assert_eq!(columns_of(&connection, "budgets"), columns_of(&fresh, "budgets"));
        // The index came back under its name.
        let index: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_budgets_user'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(index, 1);

        // The rows survived, whole, with the new pair at NULL; the old flag
        // became the word it meant, and the old amount is gone with its column.
        let (name, period, count, unit, mode, notes): (String, String, Option<i64>, Option<String>, String, String) =
            connection
                .query_row(
                    "SELECT name, period, repeat_count, repeat_unit, rollover_mode, notes FROM budgets WHERE id = 'b-1'",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?)),
                )
                .unwrap();
        assert_eq!(
            (name.as_str(), period.as_str(), count, unit, mode.as_str(), notes.as_str()),
            ("Food", "monthly", None, None, "none", "kept")
        );
        let carried: String = connection
            .query_row("SELECT rollover_mode FROM budgets WHERE id = 'b-carry'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(carried, "surplus");
        assert!(!columns_of(&connection, "budgets").iter().any(|c| c == "rollover_amount_minor"));

        // The rollover rule is live: a word outside the four is refused.
        let refused = connection.execute(
            "INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date, rollover_mode)
             VALUES ('b-5', ?1, 'Old fold', 100, 'monthly', '2026-11-01', 'all')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("budgets_rollover_check"));

        // The interval rule is live: 'every' needs its pair, a named rhythm may not have one.
        let refused = connection.execute(
            "INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date)
             VALUES ('b-2', ?1, 'No pair', 100, 'every', '2026-11-01')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("budgets_repeat_check"));
        let refused = connection.execute(
            "INSERT INTO budgets (id, user_id, name, amount_minor, period, repeat_count, repeat_unit, start_date)
             VALUES ('b-3', ?1, 'Pair on monthly', 100, 'monthly', 2, 'month', '2026-11-01')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("budgets_repeat_check"));
        connection
            .execute(
                "INSERT INTO budgets (id, user_id, name, amount_minor, period, repeat_count, repeat_unit, start_date)
                 VALUES ('b-4', ?1, 'Every 2 months', 100, 'every', 2, 'month', '2026-11-01')",
                [OWNER],
            )
            .unwrap();

        // Foreign keys are back on, and read back as such.
        let enforced: i64 = connection
            .pragma_query_value(None, "foreign_keys", |row| row.get(0))
            .unwrap();
        assert_eq!(enforced, 1);
        // And a second open does nothing further.
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
    }

    #[test]
    fn a_version_one_file_keeps_its_interval_and_gains_the_mode() {
        // The second change of the day: a file made between the two carries
        // the pair already and must keep it, while its flag becomes a word.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v1.db");
        an_older_file(&path, 1);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 1);
        assert!(columns_of(&connection, "budgets").iter().any(|c| c == "rollover_amount_minor"));

        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);

        let fresh = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&fresh).unwrap();
        assert_eq!(columns_of(&connection, "budgets"), columns_of(&fresh, "budgets"));

        let (period, count, unit, mode): (String, Option<i64>, Option<String>, String) = connection
            .query_row(
                "SELECT period, repeat_count, repeat_unit, rollover_mode FROM budgets WHERE id = 'b-carry'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!((period.as_str(), count, unit.as_deref(), mode.as_str()), ("every", Some(2), Some("month"), "surplus"));
        let plain: String = connection
            .query_row("SELECT rollover_mode FROM budgets WHERE id = 'b-1'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(plain, "none");
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
    }

    #[test]
    fn a_current_file_merely_stamped_low_is_rebuilt_onto_itself_and_loses_nothing() {
        // The desktop shell's own test makes an "old" file this way, and a
        // backup restored into a fresh file could be stamped before its
        // tables are: every column is copied under its name, nothing is
        // translated, and the row comes through whole.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("stamped.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO budgets (id, user_id, name, amount_minor, period, repeat_count, repeat_unit, start_date, rollover_mode)
                   VALUES ('b-6', '{OWNER}', 'Both', 100, 'every', 3, 'week', '2026-11-01', 'both');
                 PRAGMA user_version = 0;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
        let (count, unit, mode): (Option<i64>, Option<String>, String) = connection
            .query_row(
                "SELECT repeat_count, repeat_unit, rollover_mode FROM budgets WHERE id = 'b-6'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!((count, unit.as_deref(), mode.as_str()), (Some(3), Some("week"), "both"));
    }

    #[test]
    fn a_version_two_file_gains_the_pace_shape_at_its_default_and_keeps_its_mode() {
        // Version 2 is the current shape less `pace_shape`: made here by
        // stamping a current file low and dropping the column (which no CHECK
        // but its own names, so SQLite allows it). The copy leaves the new
        // column to its default and copies everything else by name.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v2.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date, rollover_mode)
                   VALUES ('b-7', '{OWNER}', 'Insurance', 100, 'yearly', '2026-04-06', 'surplus');
                 ALTER TABLE budgets DROP COLUMN pace_shape;
                 PRAGMA user_version = 2;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 2);
        assert!(!columns_of(&connection, "budgets").iter().any(|c| c == "pace_shape"));
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);

        let (mode, shape): (String, String) = connection
            .query_row("SELECT rollover_mode, pace_shape FROM budgets WHERE id = 'b-7'", [], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap();
        assert_eq!((mode.as_str(), shape.as_str()), ("surplus", "even"));
        let refused = connection.execute(
            "INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date, pace_shape)
             VALUES ('b-8', ?1, 'Lumpy', 100, 'monthly', '2026-11-01', 'lump')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("budgets_pace_check"));
    }

    #[test]
    fn a_version_three_file_gains_where_a_surplus_goes_at_null_and_the_rule_is_live() {
        // `rollover_to` is named by a TABLE constraint, which SQLite will not
        // DROP COLUMN out from under — so the version-3 shape is stood in for
        // by the current one stamped 3: the copy by name is the same copy,
        // and what the test is about is the column's NULL and the rule.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v3.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO budgets (id, user_id, name, amount_minor, period, start_date, rollover_mode)
                   VALUES ('b-9', '{OWNER}', 'Groceries', 50000, 'monthly', '2026-11-01', 'surplus');
                 PRAGMA user_version = 3;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 3);
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
        let target: Option<String> = connection
            .query_row("SELECT rollover_to FROM budgets WHERE id = 'b-9'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(target, None);

        // Not itself; and only a mode that carries a surplus.
        let refused = connection.execute("UPDATE budgets SET rollover_to = 'b-9' WHERE id = 'b-9'", []);
        assert!(refused.unwrap_err().to_string().contains("budgets_rollover_to_check"));
        let refused = connection.execute(
            "UPDATE budgets SET rollover_mode = 'none', rollover_to = 'b-elsewhere' WHERE id = 'b-9'",
            [],
        );
        assert!(refused.unwrap_err().to_string().contains("budgets_rollover_to_check"));
        // A plain id: a budget that is not there is accepted by the table and read as "keep" by the app.
        connection
            .execute("UPDATE budgets SET rollover_to = 'b-elsewhere' WHERE id = 'b-9'", [])
            .unwrap();
    }

    #[test]
    fn a_version_four_file_gains_the_expected_tables_empty_and_their_rules_live() {
        // Version 4 is the current shape less the two expected tables: made
        // here by dropping them from a current file and stamping it 4.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v4.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type) VALUES ('a-1', '{OWNER}', 'Current', 'checking');
                 DROP TABLE expected_item_says;
                 DROP TABLE expected_items;
                 PRAGMA user_version = 4;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 4);
        assert_eq!(columns_of(&connection, "expected_items"), Vec::<String>::new());
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
        assert!(columns_of(&connection, "expected_items").iter().any(|c| c == "amount_minor"));
        assert!(columns_of(&connection, "expected_item_says").iter().any(|c| c == "pattern_subject"));

        connection
            .execute(
                "INSERT INTO expected_items (id, user_id, account_id, description, amount_minor, direction, first_date)
                 VALUES ('e-1', ?1, 'a-1', 'Window cleaner', 2000, 'out', '2027-01-10')",
                [OWNER],
            )
            .unwrap();
        // The ownership pairing is live: an account nobody has is refused.
        let refused = connection.execute(
            "INSERT INTO expected_items (id, user_id, account_id, description, amount_minor, direction, first_date)
             VALUES ('e-2', ?1, 'a-elsewhere', 'Nowhere', 100, 'out', '2027-01-10')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("FOREIGN KEY"));
        // And the cascade: the account's items go with it.
        connection.execute("DELETE FROM accounts WHERE id = 'a-1'", []).unwrap();
        let left: i64 = connection
            .query_row("SELECT COUNT(*) FROM expected_items", [], |row| row.get(0))
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn a_file_stamped_four_that_already_has_the_expected_tables_keeps_their_rows() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("stamped-four.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type) VALUES ('a-1', '{OWNER}', 'Current', 'checking');
                 INSERT INTO expected_items (id, user_id, account_id, description, amount_minor, direction, first_date)
                   VALUES ('e-1', '{OWNER}', 'a-1', 'Window cleaner', 2000, 'out', '2027-01-10');
                 PRAGMA user_version = 4;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
        let kept: i64 = connection
            .query_row("SELECT COUNT(*) FROM expected_items", [], |row| row.get(0))
            .unwrap();
        assert_eq!(kept, 1);
    }

    #[test]
    fn a_version_five_file_gains_where_a_row_came_from_at_null_and_its_rules_live() {
        // Version 5 is the version-7 shape less the four origin columns: made
        // here by dropping them from a version-7 file and stamping it 5. The
        // occurrence rule names the other three, so it goes first. (From a
        // version-7 file rather than a current one because version 8's
        // `import_run_id` is a foreign key, which SQLite will not DROP.)
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v5.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        connection.execute_batch(&schema_at_seven()).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type) VALUES ('a-1', '{OWNER}', 'Current', 'checking');
                 INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date)
                   VALUES ('t-1', '{OWNER}', 'a-1', 'Older row', -1000, 'expense', '2026-11-01');
                 ALTER TABLE transactions DROP COLUMN origin_occurrence_date;
                 ALTER TABLE transactions DROP COLUMN origin_pattern_subject;
                 ALTER TABLE transactions DROP COLUMN origin_expected_item_id;
                 ALTER TABLE transactions DROP COLUMN origin;
                 PRAGMA user_version = 5;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 5);
        assert!(!columns_of(&connection, "transactions").iter().any(|c| c == "origin"));
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);

        // The shape is the current schema's, column for column and in order.
        let fresh = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&fresh).unwrap();
        assert_eq!(columns_of(&connection, "transactions"), columns_of(&fresh, "transactions"));

        // The older row is untouched, and unknown.
        let (description, origin): (String, Option<String>) = connection
            .query_row("SELECT description, origin FROM transactions WHERE id = 't-1'", [], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap();
        assert_eq!((description.as_str(), origin), ("Older row", None));

        // The rules are live.
        let refused = connection.execute(
            "INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date, origin)
             VALUES ('t-2', ?1, 'a-1', 'x', -1, 'expense', '2026-11-02', 'guessed')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("transactions_origin_known"));
        let refused = connection.execute(
            "INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date, origin, origin_expected_item_id)
             VALUES ('t-3', ?1, 'a-1', 'x', -1, 'expense', '2026-11-02', 'expected', 'e-1')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("transactions_origin_occurrence"));
        connection
            .execute(
                "INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date, origin, origin_expected_item_id, origin_occurrence_date)
                 VALUES ('t-4', ?1, 'a-1', 'Window cleaner', -2000, 'expense', '2026-11-02', 'expected', 'e-1', '2026-11-01')",
                [OWNER],
            )
            .unwrap();
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
    }

    #[test]
    fn a_version_six_file_gains_an_interest_rate_at_null_on_every_account_and_its_rule_live() {
        // Version 6 is the current shape less `interest_rate_e4`: made here by
        // dropping it from a current file and stamping it 6. Its CHECK is a
        // column constraint, so the column drops with it.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v6.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type, balance_minor, initial_balance_minor)
                   VALUES ('a-1', '{OWNER}', 'Current', 'checking', -1000, 0),
                          ('a-2', '{OWNER}', 'Car loan', 'loan', -250000, -250000);
                 INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date)
                   VALUES ('t-1', '{OWNER}', 'a-1', 'Older row', -1000, 'expense', '2026-11-01');
                 ALTER TABLE accounts DROP COLUMN loan_term_months;
                 ALTER TABLE accounts DROP COLUMN loan_monthly_payment_minor;
                 ALTER TABLE accounts DROP COLUMN loan_amount_borrowed_minor;
                 ALTER TABLE accounts DROP COLUMN interest_method;
                 ALTER TABLE accounts DROP COLUMN interest_rate_e4;
                 PRAGMA user_version = 6;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 6);
        assert!(!columns_of(&connection, "accounts").iter().any(|c| c == "interest_rate_e4"));
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);

        // The shape is the current schema's, column for column and in order.
        let fresh = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&fresh).unwrap();
        assert_eq!(columns_of(&connection, "accounts"), columns_of(&fresh, "accounts"));

        // Every account reads, whole, with no rate said; and nothing else moved.
        let listed = crate::row::account::list_open(&connection, OWNER).unwrap();
        assert_eq!(listed.len(), 2);
        assert!(listed.iter().all(|account| account.interest_rate.is_none()));
        assert!(listed.iter().all(|account| account.interest_method.is_none()
            && account.loan_amount_borrowed.is_none()
            && account.loan_monthly_payment.is_none()
            && account.loan_term_months.is_none()));
        let balances: Vec<i64> = listed.iter().map(|account| account.balance.minor()).collect();
        assert_eq!(balances, vec![-1000, -250_000]);

        // The rule is live: 0 and 100 are rates, a figure past 100 is not.
        connection
            .execute("UPDATE accounts SET interest_rate_e4 = 0 WHERE id = 'a-1'", [])
            .unwrap();
        connection
            .execute("UPDATE accounts SET interest_rate_e4 = 1000000 WHERE id = 'a-2'", [])
            .unwrap();
        let refused = connection.execute("UPDATE accounts SET interest_rate_e4 = 1000001 WHERE id = 'a-2'", []);
        assert!(refused.unwrap_err().to_string().contains("accounts_interest_rate_bounded"));
        let refused = connection.execute("UPDATE accounts SET interest_rate_e4 = -1 WHERE id = 'a-2'", []);
        assert!(refused.unwrap_err().to_string().contains("accounts_interest_rate_bounded"));
        // And the loan terms' rules are live with it.
        connection
            .execute(
                "UPDATE accounts SET interest_method = 'added', loan_amount_borrowed_minor = 1200000,
                   loan_monthly_payment_minor = 27500, loan_term_months = 48 WHERE id = 'a-2'",
                [],
            )
            .unwrap();
        for (statement, rule) in [
            ("UPDATE accounts SET interest_method = 'flat' WHERE id = 'a-2'", "accounts_interest_method_known"),
            ("UPDATE accounts SET loan_amount_borrowed_minor = 0 WHERE id = 'a-2'", "accounts_loan_amount_borrowed_positive"),
            ("UPDATE accounts SET loan_monthly_payment_minor = -1 WHERE id = 'a-2'", "accounts_loan_monthly_payment_positive"),
            ("UPDATE accounts SET loan_term_months = 601 WHERE id = 'a-2'", "accounts_loan_term_months_bounded"),
            ("UPDATE accounts SET loan_term_months = 0 WHERE id = 'a-2'", "accounts_loan_term_months_bounded"),
        ] {
            let refused = connection.execute(statement, []);
            assert!(refused.unwrap_err().to_string().contains(rule), "{statement}");
        }
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
    }

    /// `schema.sql` as it stood at version 7: the current text less version
    /// 8's two tables, their indexes and `transactions.import_run_id`, each cut
    /// out by the same statement finder the upgrade lifts them with, and version
    /// 9's trades and prices with them. A genuine
    /// version-7 shape, which a current file cannot be cut down to: SQLite will
    /// not DROP a column that is a foreign key.
    fn schema_at_seven() -> String {
        let mut text = crate::SCHEMA_SQL.to_owned();
        for (opening, terminator) in [
            ("CREATE TABLE import_runs (", ") STRICT;"),
            ("CREATE INDEX idx_import_runs_user ON import_runs(", ";"),
            ("CREATE TABLE deleted_transactions (", ") STRICT;"),
            ("CREATE INDEX idx_deleted_transactions_user ON deleted_transactions(", ";"),
            ("CREATE INDEX idx_deleted_transactions_deleted_at ON deleted_transactions(", ";"),
            ("CREATE TABLE investment_events (", ") STRICT;"),
            ("CREATE INDEX idx_investment_events_account ON investment_events(", ";"),
            ("CREATE INDEX idx_investment_events_symbol ON investment_events(", ";"),
            ("CREATE TABLE investment_prices (", ") STRICT;"),
            ("CREATE INDEX idx_investment_prices_day ON investment_prices(", ";"),
        ] {
            let statement = super::schema_statement(opening, terminator).unwrap();
            text = text.replacen(&statement, "", 1);
        }
        let transactions = super::schema_statement("CREATE TABLE transactions (", ") STRICT;").unwrap();
        let column = super::column_definition(&transactions, "import_run_id").unwrap();
        let cut = transactions.replacen(&format!("{column},"), "", 1);
        assert_ne!(cut, transactions, "the column line was found and cut");
        text = text.replacen(&transactions, &cut, 1);
        text.replacen("PRAGMA user_version = 11;", "PRAGMA user_version = 7;", 1)
    }

    #[test]
    fn a_version_seven_file_gains_the_trash_and_the_imports_and_its_rows_name_no_import() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v7.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        connection.execute_batch(&schema_at_seven()).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type, balance_minor) VALUES ('a-1', '{OWNER}', 'Current', 'checking', -1000);
                 INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date)
                   VALUES ('t-1', '{OWNER}', 'a-1', 'Older row', -1000, 'expense', '2026-11-01');"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(file_version(&connection).unwrap(), 7);
        assert!(!columns_of(&connection, "transactions").iter().any(|c| c == "import_run_id"));
        assert_eq!(columns_of(&connection, "deleted_transactions"), Vec::<String>::new());
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);

        // The shape is the current schema's, column for column and in order.
        let fresh = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&fresh).unwrap();
        for table in ["transactions", "import_runs", "deleted_transactions"] {
            assert_eq!(columns_of(&connection, table), columns_of(&fresh, table), "{table}");
        }
        let indexes: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN
                   ('idx_import_runs_user', 'idx_deleted_transactions_user', 'idx_deleted_transactions_deleted_at')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(indexes, 3);

        // The older row names no import, which is the truth.
        let run: Option<String> = connection
            .query_row("SELECT import_run_id FROM transactions WHERE id = 't-1'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(run, None);

        // The rules are live: an import of an unknown kind is refused, a row
        // may name a real import, and deleting the import leaves the row.
        let refused = connection.execute(
            "INSERT INTO import_runs (id, user_id, account_id, kind) VALUES ('r-0', ?1, 'a-1', 'xls')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("CHECK"));
        connection
            .execute("INSERT INTO import_runs (id, user_id, account_id, kind) VALUES ('r-1', ?1, 'a-1', 'csv')", [OWNER])
            .unwrap();
        connection.execute("UPDATE transactions SET import_run_id = 'r-1' WHERE id = 't-1'", []).unwrap();
        let refused = connection.execute("UPDATE transactions SET import_run_id = 'r-nobody' WHERE id = 't-1'", []);
        assert!(refused.unwrap_err().to_string().contains("FOREIGN KEY"));
        connection.execute("DELETE FROM import_runs WHERE id = 'r-1'", []).unwrap();
        let run: Option<String> = connection
            .query_row("SELECT import_run_id FROM transactions WHERE id = 't-1'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(run, None);

        // And the Trash works on the upgraded file: delete by hand, put back.
        crate::verbs::delete_transaction(
            &mut connection,
            crate::verbs::DeleteTransaction { id: "t-1".to_owned(), user_id: Some(OWNER.to_owned()) },
        )
        .unwrap();
        crate::verbs::restore_deleted_transaction(
            &mut connection,
            crate::verbs::RestoreDeletedTransaction { id: "t-1".to_owned(), user_id: OWNER.to_owned() },
        )
        .unwrap();
        let (description, balance): (String, i64) = connection
            .query_row(
                "SELECT t.description, a.balance_minor FROM transactions t JOIN accounts a ON a.id = t.account_id",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!((description.as_str(), balance), ("Older row", -1000));
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
    }

    #[test]
    fn a_version_eight_file_gains_the_trades_and_prices_and_keeps_its_holdings() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v8.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type) VALUES ('a-1', '{OWNER}', 'Shares', 'investment');
                 INSERT INTO investments (id, user_id, account_id, symbol, name, asset_type, quantity_e8, cost_basis_minor)
                   VALUES ('i-1', '{OWNER}', 'a-1', 'AAAA.L', 'A Company', 'stock', 500000000, 5000);
                 DROP TABLE investment_events;
                 DROP TABLE investment_prices;
                 PRAGMA user_version = 8;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
        let held: i64 = connection.query_row("SELECT quantity_e8 FROM investments", [], |row| row.get(0)).unwrap();
        assert_eq!(held, 500_000_000);
        assert!(columns_of(&connection, "investment_prices").iter().any(|c| c == "price_date"));
        // The rules are live: a split with no old side is refused.
        let refused = connection.execute(
            "INSERT INTO investment_events (id, user_id, account_id, security_name, event_date, kind, quantity_e8, amount_minor, source)
             VALUES ('ev-1', ?1, 'a-1', 'A Company', '2026-01-02', 'split', 200000000, 0, 'manual')",
            [OWNER],
        );
        assert!(refused.unwrap_err().to_string().contains("investment_events_split_shape"));
    }

    #[test]
    fn a_version_nine_file_gains_the_other_sides_figure_and_keeps_its_expected_items() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("v9.db");
        let connection = Connection::open(&path).unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "ALTER TABLE expected_items DROP COLUMN counterpart_amount_minor;
                 ALTER TABLE expected_item_says DROP COLUMN counterpart_amount_minor;
                 INSERT INTO users (id, email) VALUES ('{OWNER}', 'device@local');
                 INSERT INTO accounts (id, user_id, name, type) VALUES
                   ('a-1', '{OWNER}', 'Current', 'checking'), ('a-2', '{OWNER}', 'Dollars', 'savings');
                 INSERT INTO expected_items (id, user_id, account_id, counterpart_account_id, description, amount_minor, direction, first_date)
                   VALUES ('e-1', '{OWNER}', 'a-1', 'a-2', 'Holiday money', 2000, 'out', '2027-01-10');
                 PRAGMA user_version = 9;"
            ))
            .unwrap();
        drop(connection);

        let mut connection = crate::db::open(&path).unwrap();
        assert_eq!(upgrade_schema(&mut connection).unwrap(), SCHEMA_VERSION);
        let fresh = crate::db::open_in_memory().unwrap();
        crate::apply_schema(&fresh).unwrap();
        for table in ["expected_items", "expected_item_says"] {
            assert_eq!(columns_of(&connection, table), columns_of(&fresh, table), "{table}");
        }
        let kept: (i64, Option<i64>) = connection
            .query_row("SELECT amount_minor, counterpart_amount_minor FROM expected_items", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(kept, (2000, None));
        // The rule is live on the upgraded file.
        let refused = connection.execute(
            "UPDATE expected_items SET counterpart_account_id = NULL, counterpart_amount_minor = 2500",
            [],
        );
        assert!(refused.unwrap_err().to_string().contains("expected_items_counterpart_amount"));
    }

    #[test]
    fn a_failed_step_leaves_the_file_at_the_version_it_was() {
        // A version-0 file whose budgets table is GONE: the rebuild's copy
        // cannot run, the transaction rolls back, and the version stays 0 —
        // nothing half-done, and the next open tries again.
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("broken.db");
        an_older_file(&path, 0);
        let mut connection = crate::db::open(&path).unwrap();
        connection.execute_batch("DROP TABLE budgets").unwrap();

        assert!(upgrade_schema(&mut connection).is_err());
        assert_eq!(file_version(&connection).unwrap(), 0);
        let enforced: i64 = connection
            .pragma_query_value(None, "foreign_keys", |row| row.get(0))
            .unwrap();
        assert_eq!(enforced, 1);
    }
}
