import { isNativeShell } from '../services/push/nativeShell';

/**
 * ARE PLANS SOLD ON THIS SURFACE? Everywhere but inside the iPhone app.
 *
 * The iPhone app is the website in a shell, so without this it would carry
 * the website's checkout: a card payment through Stripe for a digital
 * subscription, inside an app distributed by the App Store. Apple's review
 * rules ask such a purchase to go through its own in-app purchase, and allow
 * an app to be a free companion to a service paid for elsewhere only while it
 * neither sells nor points at where to buy (owner, 4 Dec 2026: "we need to
 * check and hide from the app").
 *
 * So in the app there is no price, no plan to choose, no door to billing and
 * no link that leads to one. What a person HOLDS is still said, and so is
 * what an ended plan means for their ledger: those are facts about their
 * account, not an offer.
 *
 * Every screen that offers a plan asks this one question. A new one that
 * does not will sell inside the app.
 */
export const plansAreSoldHere = (): boolean => !isNativeShell();

/** What the app says where the website would offer a plan. It names no place to buy. */
export const NOT_SOLD_HERE = 'Plans cannot be bought or changed in the iPhone app.';
