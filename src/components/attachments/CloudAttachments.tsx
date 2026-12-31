import React from 'react';
import AttachmentsLibrary from './AttachmentsLibrary';
import BrowserHeldFiles from './BrowserHeldFiles';
import NewTransactionAttachments from './NewTransactionAttachments';
import TransactionAttachments, { AttachmentsSection } from './TransactionAttachments';
import NeedsAnAccount from '../NeedsAnAccount';
import { useHoldsPlan } from '../../hooks/useHoldsPro';
import { canKeepAttachments, cloudAttachmentStore } from '../../services/attachments/attachmentStore';
import { isDemoMode } from '../../utils/demoMode';
import type {
  ServiceNewTransactionAttachmentsProps,
  ServiceTransactionAttachmentsProps
} from '../../editions/service';

/**
 * Attachments in a browser: kept with the account, on the server.
 *
 * An account whose plan has ended can open and delete what it has, and is told
 * why it cannot add. The public demo has no account to keep a file with, and
 * says so in a line.
 */

/** Why there is no account here to keep a file with, or null when there is one. */
const whyNoAccount = (): string | null => {
  if (isDemoMode()) return 'Attachments are kept with an account, and the demo has none behind it.';
  return canKeepAttachments() ? null : 'Sign in to attach files to this transaction.';
};

export function CloudTransactionAttachments({ transactionId }: ServiceTransactionAttachmentsProps): React.JSX.Element {
  const holdsPlan = useHoldsPlan();
  const noAccount = whyNoAccount();
  if (noAccount !== null) {
    return (
      <AttachmentsSection>
        <p className="text-sm text-gray-700 dark:text-gray-300">{noAccount}</p>
      </AttachmentsSection>
    );
  }
  return (
    <TransactionAttachments
      store={cloudAttachmentStore}
      transactionId={transactionId}
      whyNot={holdsPlan === false ? 'Your plan has ended, so files can be opened and deleted but not added.' : null}
      kept="kept with your account"
    />
  );
}

/** An account with no plan cannot save the transaction either, and is told so there. */
export function CloudNewTransactionAttachments(props: ServiceNewTransactionAttachmentsProps): React.JSX.Element {
  return <NewTransactionAttachments {...props} whyNot={whyNoAccount()} />;
}

export function CloudAttachmentsLibrary(): React.JSX.Element {
  if (whyNoAccount() !== null) {
    return (
      <NeedsAnAccount consequence="Attachments are files kept with an account, on the transaction they belong to." />
    );
  }
  return <AttachmentsLibrary store={cloudAttachmentStore} note={<BrowserHeldFiles />} />;
}
