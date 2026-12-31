//! Files attached to a transaction, as the ledger file records them: where a
//! row goes when its transaction does, and which files the shell is told to
//! remove. All data is invented.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use rusqlite::Connection;
use wealth_core::db;
use wealth_core::verbs::{
    attachment_file, attachment_removal_done, attachment_removals, delete_attachment, delete_transaction,
    delete_transaction_for_good, empty_trash, list_attachments, record_attachment, restore_deleted_transaction,
    stored_name, wipe_user_financial_data, Attachment, DeleteAttachment, DeleteTransaction, EmptyTrash,
    NewAttachment, OwnedRead, RestoreDeletedTransaction, WipeUserFinancialData, CONFIRMATION,
};

const OWNER: &str = "11111111-1111-1111-1111-111111111111";
const STRANGER: &str = "22222222-2222-2222-2222-222222222222";
const EVERYDAY: &str = "a0000000-0000-0000-0000-000000000001";
const BOILER: &str = "70000000-0000-0000-0000-000000000001";
const INVOICE: &str = "f0000000-0000-0000-0000-000000000001";
const PHOTO: &str = "f0000000-0000-0000-0000-000000000002";

fn ledger() -> Connection {
    let connection = db::open_in_memory().expect("open");
    wealth_core::apply_schema(&connection).expect("schema");
    connection
        .execute_batch(&format!(
            "INSERT INTO users (id, email) VALUES ('{OWNER}', 'a@example.test'), ('{STRANGER}', 'b@example.test');
             INSERT INTO accounts (id, user_id, name, type, balance_minor, initial_balance_minor)
               VALUES ('{EVERYDAY}', '{OWNER}', 'Everyday', 'checking', -9000, 0);
             INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date)
               VALUES ('{BOILER}', '{OWNER}', '{EVERYDAY}', 'Boiler service', -9000, 'expense', '2026-11-03');"
        ))
        .expect("fixture");
    connection
}

fn attach(connection: &mut Connection, id: &str, mime_type: &str) -> Attachment {
    record_attachment(
        connection,
        &NewAttachment {
            id,
            user_id: OWNER,
            transaction_id: BOILER,
            file_name: "boiler invoice.pdf",
            mime_type,
            size_bytes: 2048,
        },
    )
    .expect("attached")
}

fn listed(connection: &Connection) -> (Vec<String>, i64) {
    let answer = list_attachments(connection, OwnedRead { user_id: OWNER.to_owned() }).expect("list").answer;
    (answer.attachments.into_iter().map(|item| item.id).collect(), answer.trashed_bytes)
}

fn named_for_removal(connection: &Connection) -> Vec<Option<String>> {
    attachment_removals(connection).expect("removals").into_iter().map(|(_, stored)| stored).collect()
}

fn by_hand() -> DeleteTransaction {
    DeleteTransaction { id: BOILER.to_owned(), user_id: Some(OWNER.to_owned()) }
}

#[test]
fn a_file_goes_to_the_trash_with_its_transaction_and_comes_back_with_it() {
    let mut connection = ledger();
    attach(&mut connection, INVOICE, "application/pdf");
    attach(&mut connection, PHOTO, "image/jpeg");

    delete_transaction(&mut connection, by_hand()).expect("delete");
    assert_eq!(listed(&connection), (vec![], 4096));
    // Nothing is removed while it can still be put back.
    assert_eq!(named_for_removal(&connection), Vec::<Option<String>>::new());

    restore_deleted_transaction(
        &mut connection,
        RestoreDeletedTransaction { id: BOILER.to_owned(), user_id: OWNER.to_owned() },
    )
    .expect("restore");
    let (ids, waiting) = listed(&connection);
    assert_eq!((ids.len(), waiting), (2, 0));
    assert_eq!(named_for_removal(&connection), Vec::<Option<String>>::new());
}

#[test]
fn every_way_a_row_goes_names_its_file_for_removal() {
    let removed = Some(format!("{INVOICE}.pdf"));

    let mut by_itself = ledger();
    attach(&mut by_itself, INVOICE, "application/pdf");
    let gone = DeleteAttachment { id: INVOICE.to_owned(), user_id: OWNER.to_owned() };
    assert_eq!(delete_attachment(&mut by_itself, gone).unwrap().answer.removed, 1);
    assert_eq!(named_for_removal(&by_itself), vec![removed.clone()]);
    attachment_removal_done(&by_itself, INVOICE).unwrap();
    assert_eq!(named_for_removal(&by_itself), Vec::<Option<String>>::new());

    let mut for_good = ledger();
    attach(&mut for_good, INVOICE, "application/pdf");
    delete_transaction_for_good(&mut for_good, by_hand()).unwrap();
    assert_eq!(named_for_removal(&for_good), vec![removed.clone()]);

    let mut emptied = ledger();
    attach(&mut emptied, INVOICE, "application/pdf");
    delete_transaction(&mut emptied, by_hand()).unwrap();
    empty_trash(&mut emptied, EmptyTrash { user_id: OWNER.to_owned(), ids: None }).unwrap();
    assert_eq!(named_for_removal(&emptied), vec![removed.clone()]);

    let mut wiped = ledger();
    attach(&mut wiped, INVOICE, "application/pdf");
    let everything =
        WipeUserFinancialData { confirm: Some(CONFIRMATION.to_owned()), user_id: Some(OWNER.to_owned()) };
    wipe_user_financial_data(&mut wiped, everything).unwrap();
    assert_eq!(named_for_removal(&wiped), vec![removed]);
}

#[test]
fn nobody_reaches_another_logins_file() {
    let mut connection = ledger();
    attach(&mut connection, INVOICE, "application/pdf");
    let theirs = DeleteAttachment { id: INVOICE.to_owned(), user_id: STRANGER.to_owned() };
    assert_eq!(delete_attachment(&mut connection, theirs).unwrap().answer.removed, 0);
    assert!(attachment_file(&connection, STRANGER, INVOICE).is_err());
    assert_eq!(
        attachment_file(&connection, OWNER, INVOICE).unwrap(),
        ("boiler invoice.pdf".to_owned(), format!("{INVOICE}.pdf"))
    );
    let not_mine = NewAttachment {
        id: PHOTO,
        user_id: STRANGER,
        transaction_id: BOILER,
        file_name: "x.jpg",
        mime_type: "image/jpeg",
        size_bytes: 1,
    };
    assert!(record_attachment(&mut connection, &not_mine).is_err());
}

#[test]
fn a_name_from_the_ledger_can_never_leave_the_folder() {
    assert_eq!(stored_name(INVOICE, "image/png"), Some(format!("{INVOICE}.png")));
    assert_eq!(stored_name("../../../../Documents/tax-returns-26", "application/pdf"), None);
    assert_eq!(stored_name(INVOICE, "text/html"), None);
}

#[test]
fn a_ledger_from_before_attachments_gains_them_when_it_is_opened() {
    let mut connection = ledger();
    connection
        .execute_batch("DROP TABLE attachments; DROP TABLE attachment_removals; PRAGMA user_version = 10;")
        .unwrap();
    wealth_core::upgrade::upgrade_schema(&mut connection).expect("upgrade");
    attach(&mut connection, INVOICE, "application/pdf");
    delete_transaction_for_good(&mut connection, by_hand()).unwrap();
    assert_eq!(named_for_removal(&connection), vec![Some(format!("{INVOICE}.pdf"))]);
}
