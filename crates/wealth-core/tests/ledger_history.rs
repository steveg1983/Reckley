//! The record of changes, read back (owner, 27 Dec 2026), against the real
//! vendored schema. What the port makes of it is the contract suite's.
//!
//! All data is invented.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use rusqlite::Connection;
use serde_json::{json, Value};
use wealth_core::audit::{self, Action};
use wealth_core::db;
use wealth_core::verbs::{list_ledger_history, LedgerHistory, LedgerHistoryRead};

const OWNER: &str = "11111111-1111-1111-1111-111111111111";
const STRANGER: &str = "22222222-2222-2222-2222-222222222222";

fn log(connection: &Connection, owner: &str, entity: &str, action: Action, before: Option<Value>, after: Option<Value>, at: &str) {
    let (before, after) = (before.map(|v| v.to_string()), after.map(|v| v.to_string()));
    audit::write(connection, owner, entity, "e", action, before.as_deref(), after.as_deref(), at).unwrap();
}

fn fixture() -> Connection {
    let connection = db::open_in_memory().unwrap();
    wealth_core::apply_schema(&connection).unwrap();
    log(&connection, OWNER, "transaction", Action::Create, None, Some(json!({ "description": "Kettle" })), "2026-01-01T10:00:00.000Z");
    log(&connection, STRANGER, "transaction", Action::Create, None, Some(json!({ "description": "Kettle" })), "2026-01-01T11:00:00.000Z");
    log(&connection, OWNER, "category", Action::Update, Some(json!({ "name": "Food" })), Some(json!({ "name": "100% food" })), "2026-01-02T10:00:00.000Z");
    log(&connection, OWNER, "transaction", Action::Delete, Some(json!({ "description": "Kettle" })), None, "2026-01-03T10:00:00.000Z");
    connection
}

fn read(connection: &Connection, mut asked: Value) -> LedgerHistory {
    let fields = asked.as_object_mut().unwrap();
    fields.entry("user_id").or_insert(json!(OWNER));
    fields.entry("limit").or_insert(json!(10));
    let command: LedgerHistoryRead = serde_json::from_value(asked).unwrap();
    list_ledger_history(connection, command).unwrap().answer
}

fn actions(page: &LedgerHistory) -> Vec<&str> {
    page.entries.iter().map(|entry| entry.action.as_str()).collect()
}

#[test]
fn it_reads_one_logins_entries_newest_first_with_their_images() {
    let page = read(&fixture(), json!({}));
    assert_eq!(actions(&page), ["delete", "update", "create"]);
    assert_eq!(page.next_seq, None);
    assert_eq!(page.entries[0].before_data, Some(json!({ "description": "Kettle" })));
    assert_eq!(page.entries[0].after_data, None);
}

#[test]
fn it_pages_without_missing_or_repeating_one() {
    let connection = fixture();
    let first = read(&connection, json!({ "limit": 2 }));
    assert_eq!(actions(&first), ["delete", "update"]);
    let second = read(&connection, json!({ "limit": 2, "before_seq": first.next_seq.unwrap() }));
    assert_eq!(actions(&second), ["create"]);
    assert_eq!(second.next_seq, None);
    // A limit of nothing still answers, and leads on.
    assert_eq!(read(&connection, json!({ "limit": 0 })).entries.len(), 1);
}

#[test]
fn it_narrows_by_kind_action_moment_and_words() {
    let connection = fixture();
    assert_eq!(actions(&read(&connection, json!({ "entity": "category" }))), ["update"]);
    assert_eq!(actions(&read(&connection, json!({ "action": "create" }))), ["create"]);
    // From is included, until is not.
    let days = json!({ "from": "2026-01-02T10:00:00.000Z", "until": "2026-01-03T10:00:00.000Z" });
    assert_eq!(actions(&read(&connection, days)), ["update"]);
    assert_eq!(actions(&read(&connection, json!({ "search": "kett" }))), ["delete", "create"]);
    assert_eq!(actions(&read(&connection, json!({ "search": "0%" }))), ["update"]);
    assert!(read(&connection, json!({ "search": "0_f" })).entries.is_empty());
}
