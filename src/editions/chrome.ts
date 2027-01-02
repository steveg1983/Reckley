/**
 * THE SHELL'S FURNITURE — the contract, named by neither edition.
 *
 * `components/Layout.tsx` is the frame every page of this product is drawn
 * inside: a nav, a header, a drawer, a bottom bar. Almost all of it is edition
 * blind already — links, icons, a page transition, a skip link — and the parts
 * that are not are all one kind of thing:
 *
 *   a piece of furniture that needs THE CLOUD.
 *
 * That is what this seam covers, and the boundary is worth stating precisely
 * because it is not "the bits we have not done yet". Each name below reaches,
 * at import time, a service a device does not have (a sign-in, a bank feed, a
 * realtime socket, a demo store). Nothing else in Layout
 * does, which is why nothing else in Layout is here.
 *
 * ── WHY THE FURNITURE AND NOT THE FRAME ─────────────────────────────────────
 *
 * The alternative was a second Layout for the device edition, and it is the
 * mistake this whole phase exists to avoid: two frames drift, and they drift in
 * the place a person looks at more than any other. A menu item added to one and
 * not the other is not a bug anybody files, it is an edition that is quietly
 * worse. So there is ONE Layout, and the few things inside it that
 * cannot be one thing are named here and resolved by the build — exactly as
 * `@data` resolves an engine and `@telemetry` resolves a sink.
 *
 * ── WHAT IS NOT HERE ANY MORE ───────────────────────────────────────────────
 *
 * The search box, the bell and quick add left on 30 Dec 2026. They were here
 * because they read `contexts/AppContextSupabase`, which a window could not
 * mount when this was written. It mounts it now, so both editions want the same
 * three components, and a seam both halves answer alike is not a seam: Layout
 * imports them. While they were here the desktop answered them with nothing,
 * four months after it had stopped needing to.
 */

import type { ComponentType } from 'react';

/**
 * A piece of furniture with nothing to configure. Most of them — including the
 * one that draws nothing at all.
 *
 * `BackgroundWork` is an ornament by this definition and it was very nearly a
 * hook instead, which would have been more honest about what it does (timers,
 * effects, no pixels) and worse in two ways: a module that exports both
 * components and hooks loses Fast Refresh for the components, and an edition
 * seam whose members are of two different KINDS is one a caller has to remember
 * the shape of. Everything here is a component, mounted in the frame's tree, and
 * one of them happens to render `null`.
 */
export type ChromeOrnament = ComponentType;

/**
 * WHETHER THIS EDITION HAS BANK FEEDS AT ALL — a fact, not furniture.
 *
 * The device edition's ledger is a file; there is no server to hold a bank
 * token, no cron to sync one, and never will be (the "NEVER_ON_A_DESKTOP"
 * class above). Yet the shared chrome offered "Bank Feeds" in its nav and
 * the Accounts page offered a "Bank connections" button, both opening
 * surfaces that could only apologise (owner, 26 Aug, item 4, from the first
 * real install). A control whose action cannot exist in this edition is not
 * furniture to stub — it is a menu item to NOT PRINT.
 *
 * A boolean rather than a stubbed component because the callers are not
 * mounting a thing, they are deciding whether to draw their OWN things (a
 * nav row, a toolbar button). The cloud half answers true, the device half
 * false, and the compiler holds both to this declaration.
 */
export type ChromeHasBankFeeds = boolean;

/**
 * WHETHER LIVE SHARE PRICES CAN BE ASKED FOR: a fact, not furniture.
 *
 * Prices come from the hosted site's own server (`/api/quotes`), and a desktop
 * window has no such server and no leave to call out. It asked anyway: adding
 * shares there answered "Could not reach the price service", in red, for a
 * request nobody had made and that could never succeed (found testing 0.1.9,
 * 27 Dec 2026). So the page does not ask, and "Update quotes" is not drawn.
 * Setting a price by hand is in both editions.
 */
export type ChromeHasLivePrices = boolean;

/**
 * WHETHER THIS EDITION HAS THE HOSTED SITE'S PAGES — a fact, not furniture.
 *
 * "What's new" and "Send feedback" (owner, 1 Dec 2026) are pages of the hosted
 * service: one lists what changed on the web app, the other posts a message to
 * its server. Both routes are in `NEVER_ON_A_DESKTOP`, so a link to either
 * from the shared frame would lead a desktop window nowhere. Same lesson as
 * the two facts above: such a link is not stubbed, it is NOT PRINTED. The
 * frame's help menu, the phone's menu and the Settings page ask this before
 * drawing theirs, and so does the menu entry for Subscription, which is billing
 * for the hosted service.
 */
export type ChromeHasHostedPages = boolean;

/**
 * WHERE THIS EDITION KEEPS AN ATTACHED FILE.
 *
 * With the account on the server (owner, 3 Dec 2026), or in a folder beside
 * the ledger file (31 Dec 2026). Neither is in a backup file, and what a
 * person should do about that differs, which is why the dialogs that erase a
 * ledger or save a copy of one ask.
 */
export type ChromeKeepsAttachments = 'account' | 'folder';

/**
 * WHETHER THE LEDGER IS A FILE ON THIS COMPUTER: a fact, not furniture.
 *
 * A desktop window has no login, so words written for one mislead there: a
 * restore offered to "erase everything in this device", and meant this ledger.
 */
export type ChromeLedgerIsAFile = boolean;
