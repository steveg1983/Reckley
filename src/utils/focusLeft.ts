/**
 * Has focus moved on to something else, so that an open list or calendar should
 * close?
 *
 * ⚠️ Not when it went nowhere, and not when it went to something AROUND the
 * control. Safari gives a pressed button or tick box no focus of its own: it
 * goes to the nearest thing outside that can hold it, which is the dialog's
 * panel or the page's main area. Closing on that takes the control away between
 * the press and the click, so nothing in it can be chosen with a mouse. No
 * browser we automate does it; measured in WebKit itself, 29 Dec 2026.
 */
export const focusLeft = (control: Node | null, next: EventTarget | null): boolean =>
  control !== null && next instanceof Node && !control.contains(next) && !next.contains(control);
