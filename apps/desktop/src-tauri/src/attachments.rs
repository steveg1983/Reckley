//! Attached files: the folder beside the ledger (owner, 31 Dec 2026).
//!
//! `My money.db` keeps its files in `My money attachments`, one file per row of
//! the ledger's `attachments` table, named for the row's id. The ledger holds
//! what a person sees; the folder holds the bytes.
//!
//! # The renderer never says where
//!
//! It sends bytes and a transaction's id, or asks for a file by an
//! attachment's id. Both names here, the folder's and the file's, are worked
//! out from the open document, for `document.rs`'s first reason: a WebView
//! that could name a path could name any path. An id that is not the shape of
//! one never becomes a file name (`wealth_core::verbs::stored_name`), because
//! ids are read out of a ledger somebody may have been sent.
//!
//! # A file is removed only when the ledger names it
//!
//! [`clear_removed`] deletes what `attachment_removals` lists and nothing
//! else. It never tidies up files it does not recognise: a folder that is
//! ahead of its ledger is what somebody has after putting an older copy of the
//! ledger back, and the files are what they would least like to lose.

use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::Deserialize;
use wealth_core::error::{CoreError, CoreResult};
use wealth_core::verbs::{
    attachment_file, attachment_removal_done, attachment_removals, record_attachment, stored_name, Attachment,
    NewAttachment,
};

use crate::document::Document;

/// What the renderer says about the bytes it sends.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileFacts {
    /// The transaction to attach it to.
    pub transaction_id: String,
    /// What the person's file was called.
    pub file_name: String,
    /// Its type, one the ledger admits.
    pub mime_type: String,
}

/// Where a ledger's files are kept: beside it, and named after it.
#[must_use]
pub fn folder(ledger: &Path) -> PathBuf {
    let mut name = ledger.file_stem().unwrap_or_default().to_os_string();
    name.push(" attachments");
    ledger.with_file_name(name)
}

/// The folder's own name, for a sentence.
fn folder_name(ledger: &Path) -> String {
    folder(ledger).file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// Write the file, then record it. In that order, so the ledger never names a
/// file that is not there; if the record is refused the file goes again.
///
/// # Errors
/// A refusal in words, or a storage fault.
pub fn add(document: &mut Document, facts: &FileFacts, bytes: &[u8]) -> CoreResult<Attachment> {
    let id = uuid::Uuid::new_v4().to_string();
    let Some(stored) = stored_name(&id, &facts.mime_type) else {
        return Err(CoreError::refuse(
            "attachment_type",
            &format!("{} was not attached. Attachments can be pictures or PDFs.", facts.file_name),
        ));
    };
    let size_bytes = i64::try_from(bytes.len())
        .map_err(|_| CoreError::refuse("attachment_too_large", "A file can be up to 10 MB."))?;

    let home = folder(&document.path);
    let path = home.join(stored);
    fs::create_dir_all(&home)
        .and_then(|()| write_whole(&path, bytes))
        .map_err(|error| {
            CoreError::refuse(
                "attachment_not_written",
                &format!(
                    "{} was not attached. It could not be saved in the folder \"{}\" beside your ledger: {error}",
                    facts.file_name,
                    folder_name(&document.path)
                ),
            )
        })?;

    let recorded = record_attachment(
        &mut document.connection,
        &NewAttachment {
            id: &id,
            user_id: &document.owner,
            transaction_id: &facts.transaction_id,
            file_name: &facts.file_name,
            mime_type: &facts.mime_type,
            size_bytes,
        },
    );
    if recorded.is_err() {
        // Best effort: a file no row names is a wasted file, not a wrong one.
        let _ = fs::remove_file(&path);
    }
    recorded
}

/// A new file, on the disk in full before anything is told it exists.
/// `create_new`, so it can never be written over another.
fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all());
    if written.is_err() {
        let _ = fs::remove_file(path);
    }
    written
}

/// One file's bytes.
///
/// # Errors
/// A sentence for a person, which says where the file should have been.
pub fn read(document: &Document, id: &str) -> Result<Vec<u8>, String> {
    let (file_name, stored) = attachment_file(&document.connection, &document.owner, id).map_err(|error| {
        match error {
            CoreError::Refused(refusal) => refusal.message().to_owned(),
            other => format!("The ledger could not say which file that is. ({other})"),
        }
    })?;
    fs::read(folder(&document.path).join(stored)).map_err(|error| {
        let name = folder_name(&document.path);
        if error.kind() == ErrorKind::NotFound {
            format!(
                "{file_name} is not in the folder \"{name}\" beside this ledger. If you moved, copied or renamed \
                 the ledger, do the same with that folder."
            )
        } else {
            format!("{file_name} could not be read from the folder \"{name}\": {error}")
        }
    })
}

/// Remove the files whose rows have gone. One that cannot be removed now stays
/// listed and is tried again after the next change, or when the ledger is next
/// opened; nothing a person asked for waits on it.
pub fn clear_removed(connection: &Connection, ledger: &Path) {
    let Ok(gone) = attachment_removals(connection) else {
        return;
    };
    let home = folder(ledger);
    for (id, stored) in gone {
        let cleared = match stored {
            Some(stored) => match fs::remove_file(home.join(stored)) {
                Ok(()) => true,
                Err(error) => error.kind() == ErrorKind::NotFound,
            },
            None => true,
        };
        if cleared {
            let _ = attachment_removal_done(connection, &id);
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::{add, clear_removed, folder, read, FileFacts};
    use crate::document::{self, Document};

    const RECEIPT: &str = "70000000-0000-0000-0000-000000000001";

    fn ledger() -> Document {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "wt-files-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let document = document::create(&dir.join("My money.db")).expect("a new ledger");
        document
            .connection
            .execute_batch(&format!(
                "INSERT INTO accounts (id, user_id, name, type) VALUES ('a-1', '{0}', 'Everyday', 'checking');
                 INSERT INTO transactions (id, user_id, account_id, description, amount_minor, type, date)
                   VALUES ('{RECEIPT}', '{0}', 'a-1', 'Bike repair', -4000, 'expense', '2026-11-03');",
                document.owner
            ))
            .unwrap();
        document
    }

    fn facts(transaction_id: &str, mime_type: &str) -> FileFacts {
        FileFacts {
            transaction_id: transaction_id.to_owned(),
            file_name: "receipt.pdf".to_owned(),
            mime_type: mime_type.to_owned(),
        }
    }

    #[test]
    fn a_file_is_kept_beside_the_ledger_and_read_back_whole() {
        let mut document = ledger();
        let kept = add(&mut document, &facts(RECEIPT, "application/pdf"), b"%PDF-1.7 invented").unwrap();

        assert_eq!(folder(&document.path).file_name().unwrap(), "My money attachments");
        assert!(folder(&document.path).join(format!("{}.pdf", kept.id)).exists());
        assert_eq!(read(&document, &kept.id).unwrap(), b"%PDF-1.7 invented");
    }

    #[test]
    fn a_refused_file_leaves_nothing_behind() {
        let mut document = ledger();
        assert!(add(&mut document, &facts("no-such-transaction", "application/pdf"), b"x").is_err());
        assert!(add(&mut document, &facts(RECEIPT, "text/html"), b"x").is_err());
        assert!(add(&mut document, &facts(RECEIPT, "image/png"), b"").is_err());
        let left = std::fs::read_dir(folder(&document.path)).map_or(0, Iterator::count);
        assert_eq!(left, 0);
    }

    #[test]
    fn only_a_file_the_ledger_names_is_removed() {
        let mut document = ledger();
        let kept = add(&mut document, &facts(RECEIPT, "application/pdf"), b"one").unwrap();
        let gone = add(&mut document, &facts(RECEIPT, "image/png"), b"two").unwrap();
        let home = folder(&document.path);
        let unknown = home.join("f0000000-0000-0000-0000-000000000009.pdf");
        std::fs::write(&unknown, b"from a newer copy of this ledger").unwrap();

        document.connection.execute("DELETE FROM attachments WHERE id = ?1", [&gone.id]).unwrap();
        clear_removed(&document.connection, &document.path);

        assert!(!home.join(format!("{}.png", gone.id)).exists());
        assert!(home.join(format!("{}.pdf", kept.id)).exists());
        assert!(unknown.exists());
        let waiting: i64 = document
            .connection
            .query_row("SELECT COUNT(*) FROM attachment_removals", [], |row| row.get(0))
            .unwrap();
        assert_eq!(waiting, 0);
    }

    #[test]
    fn a_missing_file_says_which_folder_it_should_be_in() {
        let mut document = ledger();
        let kept = add(&mut document, &facts(RECEIPT, "application/pdf"), b"one").unwrap();
        std::fs::remove_dir_all(folder(&document.path)).unwrap();
        let said = read(&document, &kept.id).unwrap_err();
        assert!(said.contains("receipt.pdf is not in the folder \"My money attachments\""), "{said}");
    }
}
