/**
 * What the small public pages share that is not a component: the footer's
 * links, and where "Back" goes.
 */

/** The site's own pages, in the order every public footer lists them. */
export const SITE_LINKS: ReadonlyArray<{ to: string; label: string }> = [
  { to: '/whats-new', label: 'What’s new' },
  { to: '/feedback', label: 'Feedback' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/terms', label: 'Terms' },
];

/**
 * Where "Back" goes, from `?from=`: an app path a link inside the app put
 * there, or the front door. Only a path of this site is honoured: the value
 * comes from the address bar, and a link that sent a reader somewhere else
 * under this page's name is exactly what it must not become.
 */
export function backTarget(search: string): { to: string; label: string } {
  const from = fromPath(search);
  return from === null ? { to: '/', label: 'Home' } : { to: from, label: 'Back to the app' };
}

/** The app path in `?from=`, or null when there is none worth trusting. */
export function fromPath(search: string): string | null {
  const from = new URLSearchParams(search).get('from');
  if (from === null || !/^\/[a-z0-9/_-]+$/i.test(from) || from.startsWith('//')) return null;
  return from;
}
