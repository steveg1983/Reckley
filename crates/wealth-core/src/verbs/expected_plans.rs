//! What is expected, as stored: the seven verbs (owner, 2 Dec 2026).
//!
//! `create_expected_item`, `update_expected_item` and `delete_expected_item`
//! for an item made by hand ("the date decides": a form given a date after
//! today saves one of these, never a transaction); `set_expected_say` and
//! `clear_expected_say` for the owner's say about one occurrence; and the two
//! reads, `list_expected_items` and `list_expected_says`.
//!
//! # What they are ports of
//!
//! The cloud's plain table writes through PostgREST (`20261202180000`), as
//! `services/api/expectedPlansService.ts` makes them: an insert, an update by
//! id, a delete by id, and an upsert of a say on its occurrence's own unique
//! pair. The FILE refuses what the cloud's constraints refuse (an account of
//! another login, two accounts the same, an end before the start, an amount
//! for anything but an amount say) and this module holds no second copy of
//! those rules. The app says them in a sentence before it asks.
//!
//! # No audit entry, and no wipe count
//!
//! Nothing here is money moving: an expected item is in no balance and a say
//! changes none. They keep the dismissals' company, unaudited and uncounted
//! by the wipe, which is what the cloud does with them too.

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::db;
use crate::error::{CoreError, CoreResult};
use crate::row::expected_plan::{self, ExpectedItemRow, ExpectedSayRow};
use crate::wire::Field;

use super::reads::{Answered, OwnedRead};

const ITEM_NOT_FOUND: &str = "expected_item_not_found";

fn item_not_found() -> CoreError {
    CoreError::refuse(ITEM_NOT_FOUND, "Expected item not found")
}

fn vanished() -> CoreError {
    CoreError::refuse(
        "expected_row_not_found",
        "the row disappeared between writing it and reading it back",
    )
}

/// `create_expected_item`: one item made by hand.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CreateExpectedItem {
    /// Owner.
    pub user_id: String,
    /// Client-minted, or minted here when absent — B-5, like every id here.
    #[serde(default)]
    pub id: Option<String>,
    /// The account it is expected in.
    pub account_id: String,
    /// For an expected transfer, the other account.
    #[serde(default)]
    pub counterpart_account_id: Option<String>,
    /// What the person called it.
    pub description: String,
    /// Pennies, a positive magnitude.
    pub amount_minor: i64,
    /// The other account's side, for a transfer between currencies.
    #[serde(default)]
    pub counterpart_amount_minor: Option<i64>,
    /// `in` or `out`.
    pub direction: String,
    /// Its category, if any.
    #[serde(default)]
    pub category_id: Option<String>,
    /// YYYY-MM-DD.
    pub first_date: String,
    /// How it repeats.
    pub repeats: String,
    /// When it stops, if it does.
    #[serde(default)]
    pub ends_on: Option<String>,
}

/// A write's answer: the row as storage now holds it.
#[derive(Debug, Serialize)]
pub struct ExpectedItemWritten {
    /// The item, read back rather than reconstructed.
    pub answer: ExpectedItemRow,
}

/// Make one item.
///
/// # Errors
/// [`CoreError::Refused`] for a rule the file enforced; [`CoreError::Storage`]
/// for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn create_expected_item(
    connection: &mut Connection,
    command: CreateExpectedItem,
) -> CoreResult<ExpectedItemWritten> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let id = super::minted_uuid(command.id.as_deref());
    transaction.execute(
        "INSERT INTO expected_items (
           id, user_id, account_id, counterpart_account_id, description, amount_minor,
           direction, category_id, first_date, repeats, ends_on, created_at, updated_at,
           counterpart_amount_minor
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)",
        params![
            id,
            command.user_id,
            command.account_id,
            command.counterpart_account_id,
            command.description,
            command.amount_minor,
            command.direction,
            command.category_id,
            command.first_date,
            command.repeats,
            command.ends_on,
            now,
            command.counterpart_amount_minor
        ],
    )?;
    let stored = expected_plan::read_item(&transaction, &command.user_id, &id)?.ok_or_else(vanished)?;
    transaction.commit()?;
    Ok(ExpectedItemWritten { answer: stored })
}

/// What an update may change. An absent key keeps the stored value; a JSON
/// null clears a nullable column.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExpectedItemPatch {
    #[serde(default)]
    account_id: Field<String>,
    #[serde(default)]
    counterpart_account_id: Field<String>,
    #[serde(default)]
    description: Field<String>,
    #[serde(default)]
    amount_minor: Field<i64>,
    #[serde(default)]
    counterpart_amount_minor: Field<i64>,
    #[serde(default)]
    direction: Field<String>,
    #[serde(default)]
    category_id: Field<String>,
    #[serde(default)]
    first_date: Field<String>,
    #[serde(default)]
    repeats: Field<String>,
    #[serde(default)]
    ends_on: Field<String>,
}

/// `update_expected_item`: change what is given, keep the rest.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateExpectedItem {
    /// Owner.
    pub user_id: String,
    /// Which item.
    pub id: String,
    /// What changes.
    pub patch: ExpectedItemPatch,
}

/// A required column: the patch's value, else the stored one. A JSON null on
/// a NOT NULL column is passed through, so the file refuses it by name.
fn required<T: Clone>(field: &Field<T>, stored: &T) -> Option<T> {
    match field {
        Field::Absent => Some(stored.clone()),
        Field::Null => None,
        Field::Value(value) => Some(value.clone()),
    }
}

/// A nullable column: the patch's value, null, or the stored one.
fn nullable<T: Clone>(field: &Field<T>, stored: Option<&T>) -> Option<T> {
    match field {
        Field::Absent => stored.cloned(),
        Field::Null => None,
        Field::Value(value) => Some(value.clone()),
    }
}

/// Change one item. One that is not this login's is refused by name.
///
/// # Errors
/// [`CoreError::Refused`] — `expected_item_not_found`, or a rule the file
/// enforced; [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn update_expected_item(
    connection: &mut Connection,
    command: UpdateExpectedItem,
) -> CoreResult<ExpectedItemWritten> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let stored = expected_plan::read_item(&transaction, &command.user_id, &command.id)?.ok_or_else(item_not_found)?;
    let patch = &command.patch;
    let now = db::now(&transaction)?;
    transaction.execute(
        "UPDATE expected_items SET
           account_id = ?3, counterpart_account_id = ?4, description = ?5, amount_minor = ?6,
           direction = ?7, category_id = ?8, first_date = ?9, repeats = ?10, ends_on = ?11,
           updated_at = ?12, counterpart_amount_minor = ?13
         WHERE user_id = ?1 AND id = ?2",
        params![
            command.user_id,
            command.id,
            required(&patch.account_id, &stored.account_id),
            nullable(&patch.counterpart_account_id, stored.counterpart_account_id.as_ref()),
            required(&patch.description, &stored.description),
            required(&patch.amount_minor, &stored.amount_minor),
            required(&patch.direction, &stored.direction),
            nullable(&patch.category_id, stored.category_id.as_ref()),
            required(&patch.first_date, &stored.first_date),
            required(&patch.repeats, &stored.repeats),
            nullable(&patch.ends_on, stored.ends_on.as_ref()),
            now,
            nullable(&patch.counterpart_amount_minor, stored.counterpart_amount_minor.as_ref())
        ],
    )?;
    let updated = expected_plan::read_item(&transaction, &command.user_id, &command.id)?.ok_or_else(vanished)?;
    transaction.commit()?;
    Ok(ExpectedItemWritten { answer: updated })
}

/// `delete_expected_item` and `clear_expected_say`: one row by id.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteExpectedRow {
    /// Owner.
    pub user_id: String,
    /// Which row.
    pub id: String,
}

/// A delete's answer.
#[derive(Debug, Serialize)]
pub struct ExpectedRowRemoved {
    /// 1 when a row went, 0 when there was none of this login's to remove.
    pub removed: i64,
}

fn delete_by_id(connection: &mut Connection, table: &str, command: &DeleteExpectedRow) -> CoreResult<ExpectedRowRemoved> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let removed = transaction.execute(
        &format!("DELETE FROM {table} WHERE user_id = ?1 AND id = ?2"),
        params![command.user_id, command.id],
    )?;
    transaction.commit()?;
    Ok(ExpectedRowRemoved {
        // One row at most — the id is the primary key — so the cast cannot wrap.
        removed: i64::try_from(removed).unwrap_or(i64::MAX),
    })
}

/// Delete one item, whole; its says go with it by the file's cascade. An id
/// nobody has is a successful nothing.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn delete_expected_item(connection: &mut Connection, command: DeleteExpectedRow) -> CoreResult<ExpectedRowRemoved> {
    delete_by_id(connection, "expected_items", &command)
}

/// Withdraw one say. An id nobody has is a successful nothing.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn clear_expected_say(connection: &mut Connection, command: DeleteExpectedRow) -> CoreResult<ExpectedRowRemoved> {
    delete_by_id(connection, "expected_item_says", &command)
}

/// `set_expected_say`: the owner's word about one occurrence.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SetExpectedSay {
    /// Owner.
    pub user_id: String,
    /// Client-minted for a new say, or minted here; ignored when the
    /// occurrence already has one (the say keeps its id).
    #[serde(default)]
    pub id: Option<String>,
    /// The account the occurrence is in.
    pub account_id: String,
    /// A confirmed pattern's key without its account prefix…
    #[serde(default)]
    pub pattern_subject: Option<String>,
    /// …or the hand-made item.
    #[serde(default)]
    pub expected_item_id: Option<String>,
    /// YYYY-MM-DD.
    pub occurrence_date: String,
    /// `skip`, `amount` or `keep`.
    pub say: String,
    /// Pennies, for an `amount` say only.
    #[serde(default)]
    pub amount_minor: Option<i64>,
    /// The other account's side of the same change, for a hand-made transfer
    /// between currencies.
    #[serde(default)]
    pub counterpart_amount_minor: Option<i64>,
}

/// A say's answer: the row as storage now holds it.
#[derive(Debug, Serialize)]
pub struct ExpectedSayWritten {
    /// The say, read back.
    pub answer: ExpectedSayRow,
}

/// Say something about one occurrence, replacing any earlier say about the
/// same occurrence: the cloud's upsert on its unique pair, as a look-up and
/// one write, inside one transaction.
///
/// # Errors
/// [`CoreError::Refused`] for a rule the file enforced; [`CoreError::Storage`]
/// for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn set_expected_say(connection: &mut Connection, command: SetExpectedSay) -> CoreResult<ExpectedSayWritten> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = db::now(&transaction)?;
    let existing: Option<String> = if let Some(item) = command.expected_item_id.as_deref() {
        transaction
            .query_row(
                "SELECT id FROM expected_item_says
                  WHERE user_id = ?1 AND expected_item_id = ?2 AND occurrence_date = ?3",
                params![command.user_id, item, command.occurrence_date],
                |row| row.get(0),
            )
            .optional()?
    } else {
        transaction
            .query_row(
                "SELECT id FROM expected_item_says
                  WHERE user_id = ?1 AND account_id = ?2 AND pattern_subject IS ?3
                    AND expected_item_id IS NULL AND occurrence_date = ?4",
                params![command.user_id, command.account_id, command.pattern_subject, command.occurrence_date],
                |row| row.get(0),
            )
            .optional()?
    };
    let id = if let Some(id) = existing {
        transaction.execute(
            "UPDATE expected_item_says SET account_id = ?3, say = ?4, amount_minor = ?5, updated_at = ?6,
                    counterpart_amount_minor = ?7
              WHERE user_id = ?1 AND id = ?2",
            params![
                command.user_id,
                id,
                command.account_id,
                command.say,
                command.amount_minor,
                now,
                command.counterpart_amount_minor
            ],
        )?;
        id
    } else {
        let id = super::minted_uuid(command.id.as_deref());
        transaction.execute(
            "INSERT INTO expected_item_says (
               id, user_id, account_id, pattern_subject, expected_item_id, occurrence_date,
               say, amount_minor, created_at, updated_at, counterpart_amount_minor
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10)",
            params![
                id,
                command.user_id,
                command.account_id,
                command.pattern_subject,
                command.expected_item_id,
                command.occurrence_date,
                command.say,
                command.amount_minor,
                now,
                command.counterpart_amount_minor
            ],
        )?;
        id
    };
    let stored = expected_plan::read_say(&transaction, &command.user_id, &id)?.ok_or_else(vanished)?;
    transaction.commit()?;
    Ok(ExpectedSayWritten { answer: stored })
}

/// The items, for the reads' wrapper.
#[derive(Debug, Serialize)]
pub struct ExpectedItems {
    /// Every item this login has made, oldest first.
    pub expected_items: Vec<ExpectedItemRow>,
}

/// The says, for the reads' wrapper.
#[derive(Debug, Serialize)]
pub struct ExpectedSays {
    /// Every say this login has given, oldest first.
    pub expected_item_says: Vec<ExpectedSayRow>,
}

/// Every item this login has made.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_expected_items(connection: &Connection, command: OwnedRead) -> CoreResult<Answered<ExpectedItems>> {
    Ok(Answered { answer: ExpectedItems { expected_items: expected_plan::list_items(connection, &command.user_id)? } })
}

/// Every say this login has given.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_expected_says(connection: &Connection, command: OwnedRead) -> CoreResult<Answered<ExpectedSays>> {
    Ok(Answered { answer: ExpectedSays { expected_item_says: expected_plan::list_says(connection, &command.user_id)? } })
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const OWNER: &str = "00000000-0000-4000-8000-000000000001";
    const STRANGER: &str = "00000000-0000-4000-8000-000000000002";

    fn ledger() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        crate::db::configure(&connection).unwrap();
        crate::apply_schema(&connection).unwrap();
        connection
            .execute_batch(&format!(
                "INSERT INTO users (id, email) VALUES ('{OWNER}', 'owner@local'), ('{STRANGER}', 'stranger@local');
                 INSERT INTO accounts (id, user_id, name, type) VALUES
                   ('a-current', '{OWNER}', 'Current', 'checking'),
                   ('a-savings', '{OWNER}', 'Savings', 'savings'),
                   ('a-theirs', '{STRANGER}', 'Theirs', 'checking');"
            ))
            .unwrap();
        connection
    }

    fn draft(account: &str) -> CreateExpectedItem {
        CreateExpectedItem {
            user_id: OWNER.to_owned(),
            id: Some("e-1".to_owned()),
            account_id: account.to_owned(),
            counterpart_account_id: None,
            description: "Window cleaner".to_owned(),
            amount_minor: 2000,
            counterpart_amount_minor: None,
            direction: "out".to_owned(),
            category_id: None,
            first_date: "2027-01-10".to_owned(),
            repeats: "monthly".to_owned(),
            ends_on: None,
        }
    }

    fn owned() -> OwnedRead {
        OwnedRead { user_id: OWNER.to_owned() }
    }

    #[test]
    fn an_item_round_trips_and_an_update_changes_only_what_it_names() {
        let mut connection = ledger();
        let made = create_expected_item(&mut connection, draft("a-current")).unwrap().answer;
        assert_eq!((made.amount_minor, made.repeats.as_str()), (2000, "monthly"));

        let patch: ExpectedItemPatch =
            serde_json::from_value(serde_json::json!({ "amount_minor": 2500, "ends_on": "2027-12-10" })).unwrap();
        let changed = update_expected_item(
            &mut connection,
            UpdateExpectedItem { user_id: OWNER.to_owned(), id: "e-1".to_owned(), patch },
        )
        .unwrap()
        .answer;
        assert_eq!(changed.amount_minor, 2500);
        assert_eq!(changed.ends_on.as_deref(), Some("2027-12-10"));
        assert_eq!(changed.description, "Window cleaner");

        let listed = list_expected_items(&connection, owned()).unwrap().answer.expected_items;
        assert_eq!(listed.len(), 1);
    }

    #[test]
    fn the_file_refuses_another_logins_account_and_an_update_of_nothing_is_refused_by_name() {
        let mut connection = ledger();
        assert!(create_expected_item(&mut connection, draft("a-theirs")).is_err());
        let refused = update_expected_item(
            &mut connection,
            UpdateExpectedItem { user_id: OWNER.to_owned(), id: "nobody".to_owned(), patch: ExpectedItemPatch::default() },
        )
        .unwrap_err();
        assert_eq!(refused.code(), ITEM_NOT_FOUND);
    }

    #[test]
    fn a_second_say_replaces_the_first_and_keeps_its_id_and_a_deleted_item_takes_its_says() {
        let mut connection = ledger();
        create_expected_item(&mut connection, draft("a-current")).unwrap();
        let say = |kind: &str, amount: Option<i64>| SetExpectedSay {
            user_id: OWNER.to_owned(),
            id: None,
            account_id: "a-current".to_owned(),
            pattern_subject: None,
            expected_item_id: Some("e-1".to_owned()),
            occurrence_date: "2027-02-10".to_owned(),
            say: kind.to_owned(),
            amount_minor: amount,
            counterpart_amount_minor: None,
        };
        let first = set_expected_say(&mut connection, say("skip", None)).unwrap().answer;
        let second = set_expected_say(&mut connection, say("amount", Some(2500))).unwrap().answer;
        assert_eq!(first.id, second.id);
        assert_eq!((second.say.as_str(), second.amount_minor), ("amount", Some(2500)));
        assert_eq!(list_expected_says(&connection, owned()).unwrap().answer.expected_item_says.len(), 1);

        // An amount say without an amount is the file's refusal.
        assert!(set_expected_say(&mut connection, say("amount", None)).is_err());

        let removed = delete_expected_item(
            &mut connection,
            DeleteExpectedRow { user_id: OWNER.to_owned(), id: "e-1".to_owned() },
        )
        .unwrap();
        assert_eq!(removed.removed, 1);
        assert!(list_expected_says(&connection, owned()).unwrap().answer.expected_item_says.is_empty());
    }

    #[test]
    fn a_transfer_between_currencies_keeps_both_figures_and_a_second_say_clears_the_other_side() {
        let mut connection = ledger();
        let mut transfer = draft("a-current");
        transfer.counterpart_amount_minor = Some(2500);
        // Another account's figure with no other account is the file's refusal.
        assert!(create_expected_item(&mut connection, transfer).is_err());

        let mut transfer = draft("a-current");
        transfer.counterpart_account_id = Some("a-savings".to_owned());
        transfer.counterpart_amount_minor = Some(2500);
        let made = create_expected_item(&mut connection, transfer).unwrap().answer;
        assert_eq!((made.amount_minor, made.counterpart_amount_minor), (2000, Some(2500)));

        let say = |kind: &str, amount: Option<i64>, other: Option<i64>| SetExpectedSay {
            user_id: OWNER.to_owned(),
            id: None,
            account_id: "a-current".to_owned(),
            pattern_subject: None,
            expected_item_id: Some("e-1".to_owned()),
            occurrence_date: "2027-02-10".to_owned(),
            say: kind.to_owned(),
            amount_minor: amount,
            counterpart_amount_minor: other,
        };
        let both = set_expected_say(&mut connection, say("amount", Some(3000), Some(3700))).unwrap().answer;
        assert_eq!((both.amount_minor, both.counterpart_amount_minor), (Some(3000), Some(3700)));
        assert!(set_expected_say(&mut connection, say("skip", None, Some(3700))).is_err());
        let skipped = set_expected_say(&mut connection, say("skip", None, None)).unwrap().answer;
        assert_eq!((skipped.id, skipped.counterpart_amount_minor), (both.id, None));

        // An update that does not name it keeps it; a null clears it.
        let change = |connection: &mut Connection, patch: serde_json::Value| {
            update_expected_item(
                connection,
                UpdateExpectedItem {
                    user_id: OWNER.to_owned(),
                    id: "e-1".to_owned(),
                    patch: serde_json::from_value(patch).unwrap(),
                },
            )
            .unwrap()
            .answer
        };
        let kept = change(&mut connection, serde_json::json!({ "amount_minor": 2100 }));
        assert_eq!(kept.counterpart_amount_minor, Some(2500));
        let cleared = change(&mut connection, serde_json::json!({ "counterpart_amount_minor": null }));
        assert_eq!(cleared.counterpart_amount_minor, None);
    }

    #[test]
    fn a_pattern_say_is_one_per_occurrence_and_can_be_withdrawn() {
        let mut connection = ledger();
        let say = |kind: &str| SetExpectedSay {
            user_id: OWNER.to_owned(),
            id: None,
            account_id: "a-current".to_owned(),
            pattern_subject: Some("out::energy co".to_owned()),
            expected_item_id: None,
            occurrence_date: "2027-01-05".to_owned(),
            say: kind.to_owned(),
            amount_minor: None,
            counterpart_amount_minor: None,
        };
        let first = set_expected_say(&mut connection, say("skip")).unwrap().answer;
        let second = set_expected_say(&mut connection, say("keep")).unwrap().answer;
        assert_eq!(first.id, second.id);
        let cleared = clear_expected_say(
            &mut connection,
            DeleteExpectedRow { user_id: OWNER.to_owned(), id: second.id },
        )
        .unwrap();
        assert_eq!(cleared.removed, 1);
        assert!(list_expected_says(&connection, owned()).unwrap().answer.expected_item_says.is_empty());
    }
}
