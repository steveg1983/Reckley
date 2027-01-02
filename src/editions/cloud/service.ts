/**
 * `@service`, in a browser: the eight, as they have always been — bar one.
 *
 * The cloud half of the seam `editions/service.ts` declares, and the twin of
 * `desktop/editions/service.ts`. Eight typed re-bindings and nothing else, for
 * `services/port/index.ts`'s reason: the CHOICE is the file, and a choosing file
 * that also does work is a file whose work only one edition gets.
 *
 * `SignOutPanel` is the one that is not "as it has always been": it is new, and
 * it is here rather than on the page because `/settings` is mounted by both
 * editions and only one of them has anybody to sign out. See the component.
 *
 * The annotations are the check. Each `const X: SomeContractType = Y` is the
 * compiler being asked whether the shipped component or hook still answers what
 * the pages are written to give it — which for three of these is nothing, and
 * for the other two is a props object and an options object. A member that grew
 * a required prop would stop compiling here rather than in whichever edition
 * happened to be built next.
 */

import SessionGuardComponent from '../../components/SessionGuard';
import BankingCriticalIncidentBadgeComponent from '../../components/BankingCriticalIncidentBadge';
import { Suspense, createElement } from 'react';
import { useAccountBankSync as useAccountBankSyncHook } from '../../hooks/useAccountBankSync';
import { useBankConnectionSnapshot as useBankConnectionSnapshotHook } from '../../hooks/useBankConnectionSnapshot';
import { cloudAttachmentMarks } from '../../services/attachments/cloudAttachmentMarks';
import { lazyWithRecovery } from '../../utils/lazyWithRecovery';
import type {
  ServiceBankConnections,
  ServiceSessionGuard,
  ServiceIncidentBadge,
  ServicePanel,
  ServiceAttachToTransaction,
  ServiceNewTransactionAttachments,
  ServiceTransactionAttachments,
  UseServiceAttachedTransactions,
  UseServiceBankConnections,
  UseServiceBankSync
} from '../service';

/** One specifier, values and types together. See `services/port/index.ts`. */
export type {
  BankingIncidentBadgeMode,
  BankingIncidentBadgeProps,
  ServiceBankConnections,
  ServiceBankConnectionsProps,
  ServiceIncidentBadge,
  ServicePanel,
  ServiceAttachToTransaction,
  ServiceNewTransactionAttachments,
  ServiceNewTransactionAttachmentsProps,
  ServiceTransactionAttachments,
  ServiceTransactionAttachmentsProps,
  UseServiceAttachedTransactions,
  UseServiceBankConnections,
  UseServiceBankSync
} from '../service';

/*
 * The settings cards share one chunk (`./settingsPanels` says why), and suspend
 * to the PAGE's boundary, unlike the attachments below: a settings page is
 * drawn once, whole, rather than with cards arriving in it one by one.
 */
const settingsPanel = (name: keyof typeof import('./settingsPanels')): ServicePanel =>
  lazyWithRecovery(() => import('./settingsPanels').then(panels => ({ default: panels[name] })));

/** The billing card at the top of /settings: plan, renewal, manage. */
export const SubscriptionStatus: ServicePanel = settingsPanel('SubscriptionStatus');

/** How often the server re-polls the bank, on /settings/app. */
export const BankFeedRefreshSettings: ServicePanel = settingsPanel('BankFeedRefreshSettings');

/** What the phone may push, on /settings/app — drawn only inside the iOS shell. */
export const PhoneNotificationSettings: ServicePanel = settingsPanel('PhoneNotificationSettings');

/** The home-screen widgets' key and how they draw, on /settings/app — only in a shell that has them. */
export const WidgetSettings: ServicePanel = settingsPanel('WidgetSettings');

/** A browser always fetches exchange rates, so there is nothing to choose. */
export const ExchangeRatesSettings: ServicePanel = () => null;

/** An account is not a file: signing out is how to leave it. */
export const LedgerFilePanel: ServicePanel = () => null;

/** Delete the whole account — Stripe, rows, and the Clerk identity. */
export const DangerZone: ServicePanel = settingsPanel('DangerZone');

/** End the session, from the page people look on for it. */
export const SignOutPanel: ServicePanel = settingsPanel('SignOutPanel');

/** When a session ends, or the iPhone app locks. */
export const SessionTimeoutPanel: ServicePanel = settingsPanel('SessionTimeoutPanel');

export const SessionGuard: ServiceSessionGuard = SessionGuardComponent;

/** "The bank feed is having an incident", on /accounts. */
export const BankingCriticalIncidentBadge: ServiceIncidentBadge =
  BankingCriticalIncidentBadgeComponent;

/** Which accounts a bank connection backs, and the button that refreshes them. */
export const useAccountBankSync: UseServiceBankSync = useAccountBankSyncHook;

/**
 * The bank-connections modal, still its own chunk.
 *
 * The declaration moved here verbatim from `pages/Accounts.tsx` and
 * `pages/settings/DataManagement.tsx`, which each had one — so this is also one
 * chunk where there were two identical ones.
 */
export const BankConnections: ServiceBankConnections = lazyWithRecovery(
  () => import('../../components/BankConnections')
);

/*
 * The attachment screens are a chunk of their own, each behind its own
 * Suspense. Imported outright they put the store and both screens into the
 * main chunk, which every page pays for (measured 3 Dec 2026: 331.1 KB
 * against a 330 KB budget). And the boundary is HERE, not the caller's: the
 * section is drawn inside the transaction editor, and suspending to the
 * editor's own boundary would blank the whole form while one section loads.
 */
const cloudAttachments = () => import('../../components/attachments/CloudAttachments');
const LazyTransactionAttachments = lazyWithRecovery(async () => ({
  default: (await cloudAttachments()).CloudTransactionAttachments
}));
const LazyNewTransactionAttachments = lazyWithRecovery(async () => ({
  default: (await cloudAttachments()).CloudNewTransactionAttachments
}));
const LazyAttachmentsLibrary = lazyWithRecovery(async () => ({
  default: (await cloudAttachments()).CloudAttachmentsLibrary
}));

/** The files attached to one transaction, in the editor. Kept with the account. */
export const TransactionAttachments: ServiceTransactionAttachments = props =>
  createElement(Suspense, { fallback: null }, createElement(LazyTransactionAttachments, props));

/** The same section in an add form, for files the transaction will have. */
export const NewTransactionAttachments: ServiceNewTransactionAttachments = props =>
  createElement(Suspense, { fallback: null }, createElement(LazyNewTransactionAttachments, props));

/** Attach what was chosen there, once the transaction is saved. */
export const attachToTransaction: ServiceAttachToTransaction = async (transactionId, files) =>
  (await import('../../services/attachments/attachmentStore')).attachToCloudTransaction(transactionId, files);

/** Which transactions have a file. Asked for once, when a list first wants to know. */
export const useAttachedTransactions: UseServiceAttachedTransactions = cloudAttachmentMarks.useMarks;

/** Every attachment in the account, on /documents. */
export const AttachmentsLibrary: ServicePanel = () =>
  createElement(Suspense, { fallback: null }, createElement(LazyAttachmentsLibrary));

/** The connections already in memory, read without provoking a fetch. */
export const useBankConnectionSnapshot: UseServiceBankConnections =
  useBankConnectionSnapshotHook;
