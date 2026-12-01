import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { formatDate } from '../utils/dateFormatter';
import { DEMO_ENTRY_PATH } from '../utils/runtimeMode';
import PublicPageShell from './PublicPageShell';
import { backTarget } from './publicPages';
import { WHATS_NEW, type WhatsNewEntry } from './whatsNewEntries';

/**
 * WHAT'S NEW — a public page at /whats-new (owner, 1 Dec 2026).
 *
 * A competitor's review made the point: a stranger deciding whether to trust
 * an app with their accounts looks for evidence that somebody is still
 * working on it. This is that evidence, and it is only worth having if it is
 * true, so the entries are held to the landing page's gate (see
 * `whatsNewEntries.ts`).
 *
 * Grouped by month, newest first, because that is the question a reader
 * brings: what has happened lately. Each entry says where the change is, in a
 * small label, so somebody who only uses the web app can skip the phone's.
 */

const MONO = "font-['IBM_Plex_Mono',ui-monospace,monospace]";

const monthOf = (date: string): string => date.slice(0, 7);

function groupByMonth(entries: readonly WhatsNewEntry[]): Array<{ month: string; entries: WhatsNewEntry[] }> {
  const groups: Array<{ month: string; entries: WhatsNewEntry[] }> = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.month === monthOf(entry.date)) last.entries.push(entry);
    else groups.push({ month: monthOf(entry.date), entries: [entry] });
  }
  return groups;
}

function EntryLink({ link }: { link: NonNullable<WhatsNewEntry['link']> }): React.JSX.Element {
  const className = 'text-[14px] font-medium text-[#1a2332] underline underline-offset-2 hover:no-underline';
  // The demo is entered by a page load, never by a router link: its ledger is
  // seeded while the app boots (see pages/DemoEntry).
  if (link.to === DEMO_ENTRY_PATH) {
    return <a href={link.to} className={className}>{link.label}</a>;
  }
  return <Link to={link.to} className={className}>{link.label}</Link>;
}

export default function WhatsNew(): React.JSX.Element {
  const { search } = useLocation();
  const groups = groupByMonth(WHATS_NEW);

  return (
    <PublicPageShell
      documentTitle="What’s new in Reckley"
      eyebrow="What’s new"
      heading="What has changed, as it ships"
      lede="The changes a person using Reckley would notice, newest first. Repairs nobody outside would have met are left out."
      backTo={backTarget(search)}
    >
      <div className="flex flex-col gap-12">
        {groups.map(group => (
          <section key={group.month} aria-labelledby={`month-${group.month}`} className="flex flex-col gap-5">
            <h2
              id={`month-${group.month}`}
              className={`${MONO} m-0 text-[12px] tracking-[0.12em] uppercase text-[#64748b] pb-2 border-b border-[#e3e8f0]`}
            >
              {formatDate(`${group.month}-01`, { month: 'long', year: 'numeric' })}
            </h2>
            <ol className="m-0 p-0 list-none flex flex-col gap-7">
              {group.entries.map(entry => (
                <li key={`${entry.date}-${entry.title}`} className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-x-6 gap-y-1.5">
                  <div className="flex sm:flex-col gap-x-3 gap-y-1 text-[13px] text-[#64748b]">
                    <time dateTime={entry.date}>{formatDate(entry.date, { day: 'numeric', month: 'long' })}</time>
                    <span className={`${MONO} text-[11px] tracking-[0.08em] uppercase`}>{entry.area}</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <h3 className="m-0 text-[17px] leading-6 font-semibold tracking-[-0.01em]">{entry.title}</h3>
                    <p className="m-0 text-[15px] leading-6 text-[#475569] text-pretty">{entry.body}</p>
                    {entry.link && <div><EntryLink link={entry.link} /></div>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </PublicPageShell>
  );
}
