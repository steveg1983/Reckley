/**
 * HOW A BANK SENDS A PERSON BACK INTO THE IPHONE APP.
 *
 * A bank's own app hands the person to the phone's browser when it is done,
 * never to the app they started in, and that browser has its own sign-in
 * (31 Dec 2026: Danielle's NatWest reconnect ended in Safari, signed out). So
 * a connection started in an app that can take the return says so in its
 * `state`, which the bank carries there and back unread:
 *
 *  1. iOS opens the app itself for a return whose state begins `app.`
 *     (`public/.well-known/apple-app-site-association`).
 *  2. When iOS stays in the browser instead, the callback page offers a button
 *     to the app's own address, `reckley://auth/callback`.
 *
 * The prefix is not signed, and carries no authority: it chooses where the page
 * opens. Who may finish is still the account the signed part names. A website
 * visit, and an app too old to take the return, never has it.
 *
 * Runs on the server too (`api/_lib/state`), so it imports nothing.
 */
export const APP_RETURN_PREFIX = 'app.';

/** The app's own address for the callback. Info.plist claims the scheme. */
export const APP_RETURN_ADDRESS = 'reckley://auth/callback';

/** What the shell registers when it can take a return. Changing it strands installed builds. */
export const APP_RETURN_PLUGIN = 'ReckleyBankReturn';

export const isAppReturn = (state: string | null): boolean => state?.startsWith(APP_RETURN_PREFIX) === true;
