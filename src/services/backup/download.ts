import { saveFile } from '../../utils/saveFile';
import { encryptedBackupFileName, type EncryptedBackupEnvelope } from './encryption';
import { backupFileName, type BackupBundle } from './format';

/*
 * Giving a person their backup. Apart from `format` and `encryption`, which a
 * ledger file reads with no screen in sight: saving can ask a question.
 *
 * Each answers whether the file was KEPT, which is what a screen that wipes a
 * ledger once a backup exists has to ask (`utils/saveFile`).
 *
 * The stringify is the one unavoidably blocking moment in an export, so it is
 * last, after the progress display has said what is going on.
 */

export function downloadBackupBundle(bundle: BackupBundle): Promise<boolean> {
  return saveFile(asJson(bundle), backupFileName(bundle.exportedAt));
}

export function downloadEncryptedBackup(envelope: EncryptedBackupEnvelope): Promise<boolean> {
  return saveFile(asJson(envelope), encryptedBackupFileName(envelope.exportedAt));
}

function asJson(contents: BackupBundle | EncryptedBackupEnvelope): Blob {
  return new Blob([JSON.stringify(contents, null, 2)], { type: 'application/json' });
}
