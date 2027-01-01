/**
 * The settings cards that are about the hosted service, as one chunk.
 *
 * `cloud/service.ts` is in the main chunk (App mounts `SessionGuard` from it),
 * so a card imported there outright is downloaded by every page. Together here
 * they are one small request, made by the settings pages alone.
 */
export { default as SubscriptionStatus } from '../../components/SubscriptionStatus';
export { default as BankFeedRefreshSettings } from '../../components/settings/BankFeedRefreshSettings';
export { default as PhoneNotificationSettings } from '../../components/settings/PhoneNotificationSettings';
export { default as WidgetSettings } from '../../components/settings/WidgetSettings';
export { default as DangerZone } from '../../components/settings/DangerZone';
export { default as SignOutPanel } from '../../components/settings/SignOutPanel';
export { default as SessionTimeoutPanel } from '../../components/settings/SessionTimeoutPanel';
