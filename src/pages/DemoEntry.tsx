import React, { useEffect } from 'react';
import PageLoader from '../components/PageLoader';
import { DEMO_APP_ADDRESS } from '../utils/runtimeMode';

/**
 * `/demo`: the address people are given, and nothing but a hand-off.
 *
 * It sends the browser to the app with the demo flag on the address, BY A PAGE
 * LOAD and never by the router. The reason is when the demo's ledger is made:
 * the app seeds it while it boots, by reading the address it booted at
 * (editions/cloud/session → utils/demoSeed). A router navigation from here
 * would arrive in an app that had already booted, at an address that did not
 * say "demo", and had already loaded an empty signed-out ledger. The visitor
 * would get the banner and nothing under it.
 *
 * `replace`, so Back from the demo returns to wherever the visitor came from
 * and not to a page that forwards them straight in again.
 *
 * Somebody who is signed in ends up on their own dashboard: ProtectedRoute
 * takes the flag off a signed-in address.
 */
export default function DemoEntry(): React.JSX.Element {
  useEffect((): void => {
    window.location.replace(DEMO_APP_ADDRESS);
  }, []);

  return <PageLoader />;
}
