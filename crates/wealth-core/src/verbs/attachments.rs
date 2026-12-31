//! Files attached to a transaction (owner, 31 Dec 2026).
//!
//! The ledger holds the FACTS about a file and never its bytes: those are in a
//! folder beside the ledger, which only the desktop shell touches. So two of
//! these are verbs a caller may send ([`list_attachments`],
//! [`delete_attachment`]), and the rest are functions the shell calls itself
//! once it has the bytes in hand. Recording an attachment is deliberately not a
//! `Command`: a caller that could send one could record a file that does not
//! exist.
//!
//! What it is a port of: `supabase/migrations/20261203180000_attachments.sql`
//! and `src/services/attachments/attachmentStore.ts`. There is no unconfirmed
//! row here, because the bytes are on the disk before the row is written, and
//! no 1 GB allowance, because the room is the person's own disk.

use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};

use super::reads::{Answered, OwnedRead};

/// One attached file, as listed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Attachment {
    /// Its id, which also names its file.
    pub id: String,
    /// The transaction it belongs to.
    pub transaction_id: String,
    /// What the person's file was called.
    pub file_name: String,
    /// One of the types the table admits.
    pub mime_type: String,
    /// Its size.
    pub size_bytes: i64,
    /// When it was attached.
    pub uploaded_at: String,
}

/// Every attached file, and how much waits in the Trash.
#[derive(Debug, Serialize)]
pub struct Attachments {
    /// Newest first.
    pub attachments: Vec<Attachment>,
    /// Bytes held by files whose transaction is in the Trash.
    pub trashed_bytes: i64,
}

/// `list_attachments`: every file attached to a transaction, newest first.
/// One whose transaction is in the Trash is counted and not listed, because it
/// has no transaction to be listed under.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
#[allow(clippy::needless_pass_by_value)]
pub fn list_attachments(connection: &Connection, command: OwnedRead) -> CoreResult<Answered<Attachments>> {
    let mut statement = connection.prepare(
        "SELECT id, transaction_id, file_name, mime_type, size_bytes, uploaded_at
           FROM attachments
          WHERE user_id = ?1 AND transaction_id IS NOT NULL
          ORDER BY uploaded_at DESC, id",
    )?;
    let attachments = statement
        .query_map([&command.user_id], |row| {
            Ok(Attachment {
                id: row.get(0)?,
                transaction_id: row.get(1)?,
                file_name: row.get(2)?,
                mime_type: row.get(3)?,
                size_bytes: row.get(4)?,
                uploaded_at: row.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let trashed_bytes = connection.query_row(
        "SELECT COALESCE(SUM(size_bytes), 0) FROM attachments
          WHERE user_id = ?1 AND trashed_transaction_id IS NOT NULL",
        [&command.user_id],
        |row| row.get(0),
    )?;
    Ok(Answered { answer: Attachments { attachments, trashed_bytes } })
}

/// `delete_attachment`: one file, for good.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeleteAttachment {
    /// Which.
    pub id: String,
    /// Owner.
    pub user_id: String,
}

/// How many went: one, or none when it had already gone.
#[derive(Debug, Serialize)]
pub struct AttachmentRemoved {
    /// Rows removed.
    pub removed: i64,
}

/// Delete one attachment's row. Its file is named in `attachment_removals` by
/// the table's own trigger, and the shell removes it.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
#[allow(clippy::needless_pass_by_value)]
pub fn delete_attachment(
    connection: &mut Connection,
    command: DeleteAttachment,
) -> CoreResult<Answered<AttachmentRemoved>> {
    let removed = connection.execute(
        "DELETE FROM attachments WHERE id = ?1 AND user_id = ?2",
        params![command.id, command.user_id],
    )?;
    Ok(Answered { answer: AttachmentRemoved { removed: super::count(removed)? } })
}

/// A file the shell has written, to be recorded against a transaction.
#[derive(Debug)]
pub struct NewAttachment<'a> {
    /// The id the shell named the file by.
    pub id: &'a str,
    /// Owner.
    pub user_id: &'a str,
    /// The transaction.
    pub transaction_id: &'a str,
    /// What the person's file was called.
    pub file_name: &'a str,
    /// Its type.
    pub mime_type: &'a str,
    /// Its size.
    pub size_bytes: i64,
}

/// Record a file whose bytes are already in the folder.
///
/// # Errors
/// [`CoreError::Refused`] when the transaction is not this owner's, or the
/// table refuses the file's name, type or size.
pub fn record_attachment(connection: &mut Connection, new: &NewAttachment<'_>) -> CoreResult<Attachment> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let held: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM transactions WHERE id = ?1 AND user_id = ?2",
            params![new.transaction_id, new.user_id],
            |row| row.get(0),
        )
        .optional()?;
    if held.is_none() {
        return Err(CoreError::refuse(
            "attachment_transaction_not_found",
            "That transaction is no longer in this ledger, so the file was not attached.",
        ));
    }
    let uploaded_at: String = transaction.query_row(
        "INSERT INTO attachments (id, user_id, transaction_id, file_name, mime_type, size_bytes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         RETURNING uploaded_at",
        params![new.id, new.user_id, new.transaction_id, new.file_name, new.mime_type, new.size_bytes],
        |row| row.get(0),
    )?;
    transaction.commit()?;
    Ok(Attachment {
        id: new.id.to_owned(),
        transaction_id: new.transaction_id.to_owned(),
        file_name: new.file_name.to_owned(),
        mime_type: new.mime_type.to_owned(),
        size_bytes: new.size_bytes,
        uploaded_at,
    })
}

/// What an attachment is called, and the name of its file in the folder.
///
/// # Errors
/// [`CoreError::Refused`] when there is no such attachment.
pub fn attachment_file(connection: &Connection, user_id: &str, id: &str) -> CoreResult<(String, String)> {
    let found: Option<(String, String)> = connection
        .query_row(
            "SELECT file_name, mime_type FROM attachments WHERE id = ?1 AND user_id = ?2",
            params![id, user_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    found
        .and_then(|(file_name, mime_type)| stored_name(id, &mime_type).map(|stored| (file_name, stored)))
        .ok_or_else(|| CoreError::refuse("attachment_not_found", "That file is no longer attached."))
}

/// The files whose rows have gone: each id, and its name in the folder. `None`
/// for a row that names nothing this program would have written.
///
/// # Errors
/// [`CoreError::Storage`] if the read fails.
pub fn attachment_removals(connection: &Connection) -> CoreResult<Vec<(String, Option<String>)>> {
    let mut statement = connection.prepare("SELECT id, mime_type FROM attachment_removals")?;
    let named = statement
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(named
        .into_iter()
        .map(|(id, mime_type)| {
            let stored = stored_name(&id, &mime_type);
            (id, stored)
        })
        .collect())
}

/// The file is gone from the folder, so stop naming it.
///
/// # Errors
/// [`CoreError::Storage`] for a fault.
pub fn attachment_removal_done(connection: &Connection, id: &str) -> CoreResult<()> {
    connection.execute("DELETE FROM attachment_removals WHERE id = ?1", [id])?;
    Ok(())
}

/// The name a file has in the folder: its id and the extension of its type, so
/// a person who opens the folder can open what is in it.
///
/// `None` for an id that is not the shape of one, or a type the table does not
/// admit. The id comes out of a file somebody may have been sent, and it is
/// about to be joined to a path.
#[must_use]
pub fn stored_name(id: &str, mime_type: &str) -> Option<String> {
    let extension = match mime_type {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/heic" => "heic",
        "image/heif" => "heif",
        "application/pdf" => "pdf",
        _ => return None,
    };
    let shaped = id.len() == 36 && id.bytes().all(|byte| byte.is_ascii_hexdigit() || byte == b'-');
    shaped.then(|| format!("{id}.{extension}"))
}
