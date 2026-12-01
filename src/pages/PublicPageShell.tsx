import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ReckleyLockup } from '../components/brand/ReckleyLockup';
import { SAFE_AREA_TOP, SIDE_INSET_LEFT, SIDE_INSET_RIGHT } from '../components/layout/chromeOffsets';
import { SITE_LINKS } from './publicPages';

/**
 * The frame of a small public page: the landing page's dark ground, the mark
 * that leads home, a light band for the page's own content, and the site's
 * footer links.
 *
 * `/whats-new` and `/feedback` share it. The landing page and the Money page
 * each carry their own header, because theirs hold sign-in buttons and a
 * hero; these two are reached from inside the app as often as from outside
 * it, by somebody already signed in or in the demo, so the header is the mark
 * and one way back and nothing else.
 *
 * `backTo` is where "Back" goes: the app page a person came from when they
 * came from one, and the front door when they did not.
 */

const DARK_GROUND = 'bg-[#101826]';
const MONO = "font-['IBM_Plex_Mono',ui-monospace,monospace]";

interface PublicPageShellProps {
  /** The browser tab's title while the page is open. */
  documentTitle: string;
  eyebrow: string;
  heading: string;
  lede: string;
  backTo: { to: string; label: string };
  children: React.ReactNode;
}

export default function PublicPageShell({
  documentTitle,
  eyebrow,
  heading,
  lede,
  backTo,
  children,
}: PublicPageShellProps): React.JSX.Element {
  useEffect(() => {
    const previous = document.title;
    document.title = documentTitle;
    return () => {
      document.title = previous;
    };
  }, [documentTitle]);

  const year = new Date().getFullYear();

  return (
    <div
      className={`min-h-screen flex flex-col ${DARK_GROUND} text-[#f1f3f7] [font-feature-settings:'tnum','cv11']`}
      style={{ paddingLeft: SIDE_INSET_LEFT, paddingRight: SIDE_INSET_RIGHT }}
    >
      <header
        className={`flex items-center justify-between px-6 sm:px-12 py-[18px] border-b border-[#1e2838] sticky top-0 ${DARK_GROUND} z-10`}
        style={{ paddingTop: `calc(18px + ${SAFE_AREA_TOP})` }}
      >
        <Link to="/" aria-label="Reckley home">
          <ReckleyLockup layout="horizontal" width={96} />
        </Link>
        <Link
          to={backTo.to}
          className="px-3.5 py-2 text-sm font-medium text-[#cbd5e1] rounded-md hover:bg-[#1a2332] hover:text-[#f1f3f7] transition-colors"
        >
          {backTo.label}
        </Link>
      </header>

      {/* Padded outside the measure, as <main> is, so the heading and the
          page beneath it start on the same line. */}
      <section className="px-6 sm:px-12 pt-14 pb-12">
        <div className="max-w-[860px] mx-auto flex flex-col gap-4">
          <span className={`${MONO} text-[11px] tracking-[0.12em] uppercase text-[#7c8ba3]`}>{eyebrow}</span>
          <h1 className="m-0 text-[clamp(30px,5vw,44px)] leading-[1.1] font-semibold tracking-[-0.03em] text-balance">
            {heading}
          </h1>
          <p className="m-0 max-w-[640px] text-[17px] leading-7 text-[#a9b6c9] text-pretty">{lede}</p>
        </div>
      </section>

      <main className="flex-1 bg-white text-[#1a2332] px-6 sm:px-12 py-14">
        <div className="max-w-[860px] mx-auto">{children}</div>
      </main>

      <footer className={`${DARK_GROUND} px-6 sm:px-12 py-[30px] border-t border-[#1e2838]`}>
        <div className="max-w-[1160px] mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <span className="text-[13px] text-[#7c8ba3]">© {year} Reckley</span>
          <nav aria-label="Site" className="flex flex-wrap gap-x-5 gap-y-2">
            {SITE_LINKS.map(link => (
              <Link key={link.to} to={link.to} className="text-[13px] text-[#93a1b6] hover:text-[#f1f3f7]">
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
