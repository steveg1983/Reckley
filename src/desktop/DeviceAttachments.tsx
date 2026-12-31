import type { ReactElement } from 'react';
import AttachmentsLibrary from '../components/attachments/AttachmentsLibrary';
import NewTransactionAttachments from '../components/attachments/NewTransactionAttachments';
import TransactionAttachments from '../components/attachments/TransactionAttachments';
import type {
  ServiceNewTransactionAttachmentsProps,
  ServiceTransactionAttachmentsProps
} from '../editions/service';
import { attachmentFolderName, deviceAttachmentStore } from './attachmentFolder';

/** The attachment screens over the folder beside the ledger. */
export const DeviceTransactionAttachments = ({ transactionId }: ServiceTransactionAttachmentsProps): ReactElement => (
  <TransactionAttachments
    store={deviceAttachmentStore}
    transactionId={transactionId}
    whyNot={null}
    kept={`kept in the folder “${attachmentFolderName()}” beside your ledger`}
  />
);

export const DeviceNewTransactionAttachments = (props: ServiceNewTransactionAttachmentsProps): ReactElement => (
  <NewTransactionAttachments {...props} whyNot={null} />
);

export const DeviceAttachmentsLibrary = (): ReactElement => (
  <AttachmentsLibrary
    store={deviceAttachmentStore}
    note={
      <p className="text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-gray-700/50 rounded-lg p-4">
        These files are on this computer only, in the folder “{attachmentFolderName()}” beside your ledger. A backup
        does not hold them: when you copy, move or rename the ledger, do the same with that folder.
      </p>
    }
  />
);
