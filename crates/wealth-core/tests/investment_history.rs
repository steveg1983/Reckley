//! The trades and past prices behind a holding, against the real schema:
//! whose price wins, what moves with a trade, and what goes with it.
//!
//! All figures are invented.
#![allow(clippy::unwrap_used)]

use rusqlite::Connection;
use serde_json::{json, Value};
use wealth_core::db;

const OWNER: &str = "11111111-1111-1111-1111-111111111111";
const STRANGER: &str = "22222222-2222-2222-2222-222222222222";

fn ledger() -> Connection {
    let connection = db::open_in_memory().unwrap();
    wealth_core::apply_schema(&connection).unwrap();
    connection
        .execute_batch(&format!(
            "INSERT INTO users (id, email) VALUES ('{OWNER}', 'owner@example.test'), ('{STRANGER}', 'other@example.test');
             INSERT INTO accounts (id, user_id, name, type) VALUES
               ('a-1', '{OWNER}', 'Shares', 'investment'), ('a-2', '{OWNER}', 'ISA', 'investment'),
               ('a-9', '{STRANGER}', 'Theirs', 'investment');
             INSERT INTO investments (id, user_id, account_id, symbol, name, asset_type, currency, quantity_e8, cost_basis_minor)
               VALUES ('h-1', '{OWNER}', 'a-1', 'AAAA', 'A Company', 'stock', 'USD', 1000000000, 1000);"
        ))
        .unwrap();
    connection
}

fn ask(connection: &mut Connection, verb: &str, payload: Value) -> Result<Value, String> {
    let command = serde_json::from_value(json!({ "verb": verb, "payload": payload })).map_err(|e| e.to_string())?;
    wealth_core::command::dispatch(connection, command).map_err(|error| error.to_string())
}

fn buy(id: &str, day: &str) -> Value {
    json!({ "id": id, "account_id": "a-1", "symbol": "AAAA", "security_name": "A Company", "event_date": day,
            "kind": "buy", "quantity": "10", "price": "1.25", "fees": "0.50", "amount": "13.00", "currency": "GBP" })
}

fn record(connection: &mut Connection, event: Value) -> Result<Value, String> {
    ask(connection, "record_investment_event", json!({ "user_id": OWNER, "event": event }))
}

fn prices(connection: &mut Connection) -> Vec<(String, String, String)> {
    let answer = ask(connection, "list_investment_prices", json!({ "user_id": OWNER })).unwrap();
    answer["answer"]["investment_prices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| {
            let text = |key: &str| row[key].as_str().unwrap().to_owned();
            (text("price_date"), text("price"), text("source"))
        })
        .collect()
}

fn fill(connection: &mut Connection, source: &str, day: &str, price: &str) -> i64 {
    ask(
        connection,
        "import_investment_prices",
        json!({ "user_id": OWNER, "source": source,
                "prices": [{ "symbol": "AAAA", "price_date": day, "price": price, "currency": "USD" }] }),
    )
    .unwrap()["answer"]["inserted"]
        .as_i64()
        .unwrap()
}

#[test]
fn a_trade_keeps_every_figure_and_its_rate_and_is_audited() {
    let mut connection = ledger();
    let mut event = buy("e-1", "2026-03-02");
    event["fx_rate"] = json!("0.7912345678");
    let kept = record(&mut connection, event).unwrap();
    assert_eq!(kept["answer"]["quantity"], "10.00000000");
    assert_eq!(kept["answer"]["fees"], "0.50");
    assert_eq!(kept["answer"]["fx_rate"], "0.7912345678");
    assert_eq!(kept["answer"]["source"], "manual");
    let audited: i64 = connection
        .query_row("SELECT COUNT(*) FROM financial_audit_log WHERE entity = 'investment_event' AND action = 'create'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(audited, 1);
}

#[test]
fn a_trade_in_somebody_elses_account_and_a_split_with_no_old_side_are_refused() {
    let mut connection = ledger();
    let mut theirs = buy("e-1", "2026-03-02");
    theirs["account_id"] = json!("a-9");
    assert!(record(&mut connection, theirs).is_err());
    let mut split = buy("e-2", "2026-03-02");
    split["kind"] = json!("split");
    split["price"] = Value::Null;
    split["fees"] = Value::Null;
    split["amount"] = json!("0");
    assert!(record(&mut connection, split.clone()).is_err());
    split["split_from"] = json!("1");
    assert!(record(&mut connection, split).is_ok());
}

#[test]
fn the_same_file_twice_writes_nothing_and_one_bad_row_writes_none() {
    let mut connection = ledger();
    let mut one = buy("e-1", "2026-03-02");
    one["source_ref"] = json!("guid-1");
    let file = json!({ "user_id": OWNER, "events": [one] });
    assert_eq!(ask(&mut connection, "import_investment_events", file.clone()).unwrap()["answer"]["inserted"], 1);
    let mut again = file;
    again["events"][0]["id"] = json!("e-2");
    assert_eq!(ask(&mut connection, "import_investment_events", again).unwrap()["answer"]["inserted"], 0);

    let mut good = buy("e-3", "2026-03-02");
    good["source_ref"] = json!("guid-3");
    let nameless = buy("e-4", "2026-03-02");
    assert!(ask(&mut connection, "import_investment_events", json!({ "user_id": OWNER, "events": [good, nameless] })).is_err());
    let listed = ask(&mut connection, "list_investment_events", json!({ "user_id": OWNER })).unwrap();
    assert_eq!(listed["answer"]["investment_events"].as_array().unwrap().len(), 1);
}

#[test]
fn a_moved_trade_takes_its_price_and_never_overwrites_a_typed_one() {
    let mut connection = ledger();
    record(&mut connection, buy("e-1", "2026-03-02")).unwrap();
    assert_eq!(fill(&mut connection, "trade", "2026-03-02", "1.50"), 1);
    let moved = ask(&mut connection, "move_investment_event_date", json!({ "user_id": OWNER, "id": "e-1", "event_date": "2026-03-05" })).unwrap();
    assert_eq!(moved["answer"]["previous_date"], "2026-03-02");
    assert_eq!(prices(&mut connection), [("2026-03-05".into(), "1.50000000".into(), "trade".into())]);

    ask(&mut connection, "record_investment_price",
        json!({ "user_id": OWNER, "price": { "symbol": "AAAA", "price_date": "2026-03-09", "price": "2", "currency": "USD" } })).unwrap();
    ask(&mut connection, "move_investment_event_date", json!({ "user_id": OWNER, "id": "e-1", "event_date": "2026-03-09" })).unwrap();
    assert_eq!(prices(&mut connection), [("2026-03-09".into(), "2.00000000".into(), "manual".into())]);
}

#[test]
fn a_deleted_trades_price_stays_while_another_trade_that_day_asserts_it() {
    let mut connection = ledger();
    record(&mut connection, buy("e-1", "2026-03-02")).unwrap();
    record(&mut connection, buy("e-2", "2026-03-02")).unwrap();
    fill(&mut connection, "trade", "2026-03-02", "1.50");
    let gone = ask(&mut connection, "delete_investment_event", json!({ "user_id": OWNER, "id": "e-1" })).unwrap();
    assert_eq!(gone["answer"]["amount"], "13.00");
    assert_eq!(prices(&mut connection).len(), 1);
    ask(&mut connection, "delete_investment_event", json!({ "user_id": OWNER, "id": "e-2" })).unwrap();
    assert!(prices(&mut connection).is_empty());
    let refused = ask(&mut connection, "delete_investment_event", json!({ "user_id": OWNER, "id": "e-2" })).unwrap_err();
    assert!(refused.contains("no longer exists"), "{refused}");
}

#[test]
fn a_typed_price_shows_on_the_holding_only_when_it_is_the_newest() {
    let mut connection = ledger();
    let typed = |day: &str, price: &str| json!({ "user_id": OWNER,
        "price": { "symbol": "AAAA", "price_date": day, "price": price, "currency": "USD" } });
    assert_eq!(ask(&mut connection, "record_investment_price", typed("2026-04-10", "3")).unwrap()["answer"]["repriced"], 1);
    assert_eq!(ask(&mut connection, "record_investment_price", typed("2026-04-01", "9")).unwrap()["answer"]["repriced"], 0);
    let (shown, day): (i64, String) = connection
        .query_row("SELECT current_price_e8, last_updated FROM investments", [], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap();
    assert_eq!((shown, day.as_str()), (300_000_000, "2026-04-10T00:00:00.000Z"));
    // A file's price never overwrites a typed one, and a quote does.
    assert_eq!(fill(&mut connection, "import", "2026-04-10", "7"), 0);
    ask(&mut connection, "apply_investment_prices", json!({ "user_id": OWNER,
        "quotes": [{ "symbol": "AAAA", "price": "4", "as_of": "2026-04-10T16:35:00.000Z" }] })).unwrap();
    assert_eq!(prices(&mut connection)[1], ("2026-04-10".into(), "4.00000000".into(), "quote".into()));
}

#[test]
fn a_deleted_holdings_trades_go_from_that_account_alone_and_a_wipe_takes_the_prices() {
    let mut connection = ledger();
    record(&mut connection, buy("e-1", "2026-03-02")).unwrap();
    let mut other = buy("e-2", "2026-03-02");
    other["account_id"] = json!("a-2");
    record(&mut connection, other).unwrap();
    fill(&mut connection, "import", "2026-03-02", "1");
    let removed = ask(&mut connection, "delete_investment_events", json!({ "user_id": OWNER, "account_id": "a-1", "symbol": "AAAA" })).unwrap();
    assert_eq!(removed["answer"]["removed"], 1);
    let left = ask(&mut connection, "list_investment_events", json!({ "user_id": OWNER, "account_id": "a-2" })).unwrap();
    assert_eq!(left["answer"]["investment_events"].as_array().unwrap().len(), 1);

    ask(&mut connection, "wipe_user_financial_data", json!({ "user_id": OWNER, "confirm": "DELETE EVERYTHING" })).unwrap();
    let kept: i64 = connection
        .query_row("SELECT (SELECT COUNT(*) FROM investment_events) + (SELECT COUNT(*) FROM investment_prices)", [], |r| r.get(0))
        .unwrap();
    assert_eq!(kept, 0);
}
