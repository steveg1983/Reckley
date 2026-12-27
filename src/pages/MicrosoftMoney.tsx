import React, { useEffect } from 'react';
import { SignInButton, SignUpButton } from '@clerk/clerk-react';
import { DEMO_ENTRY_PATH } from '../utils/runtimeMode';
import { Link } from 'react-router-dom';
import { ReckleyLockup } from '../components/brand/ReckleyLockup';
import { SAFE_AREA_TOP, SIDE_INSET_LEFT, SIDE_INSET_RIGHT } from '../components/layout/chromeOffsets';
import StripeService from '../services/stripeService';
import { plansAreSoldHere } from '../utils/plansOnSale';
import { TRIAL_DAYS } from '../utils/subscriptionLive';
import { CARRY_ROWS, type Carried, type CarryRow } from './microsoftMoneyRows';

/**
 * RECKLEY FOR MICROSOFT MONEY USERS — a public page at /microsoft-money.
 *
 * Asked for by the owner on 30 Nov 2026, after a competitor review: the people
 * most likely to want this app are the ones still keeping a Money file, and
 * the landing page only gives them a paragraph.
 *
 * EVERY CLAIM HERE WAS CHECKED AGAINST THE IMPORTER'S CODE (30 Nov 2026), under
 * the same gate as the landing page: literally true today. The check found
 * that the honest answer is "partly" or "no" for a good deal of a Money file,
 * and the owner's ruling was to publish that as it is: the table's value to a
 * Money user is that they can believe it. So the table has three marks, and
 * the second and third are not softened. When the importer closes a gap, the
 * row moves up in the same change; MicrosoftMoney.test.tsx pins the rows that
 * would be easiest to overstate.
 *
 * WHAT IS DELIBERATELY NOT SAID:
 *  - "verified against Money". Balances are REBUILT from opening balances and
 *    transactions. Nothing compares the result with a figure Money showed.
 *  - "investments included". The main import brings investment ACCOUNTS and
 *    their cash; trades and prices are a second import, on the web edition.
 *  - that an offline program is something Money lacked. Money WAS a program
 *    bought once and kept on your own machine (owner, 30 Nov). The desktop
 *    edition is described as being like Money in that, not unlike it.
 *  - that Money never had bank downloads. It did (owner, 30 Nov, and checked):
 *    Money's online services connected to banks that offered it, until
 *    Microsoft switched them off in January 2011, and it imported OFX and QIF
 *    statement files. So the section is "what the years since have added",
 *    and the bank card says what Money had before it says what is here now.
 *
 * THE OPENING SAYS WHAT THE APP DOES, NOT WHAT THE READER NEEDS. The first
 * draft said "Your ledger carries on", and the owner's answer was that it has
 * been carrying on all along, in Money Plus Sunset: the reader is not rescued,
 * they are comfortable. The second asked "Still keeping your accounts in
 * Microsoft Money?", which he called a placeholder. This one states the single
 * thing no other route offers, the file read as it is, and names the step a
 * Money user expects to be asked for and is not: an export to QIF. It makes no
 * claim about what a QIF export loses; nobody measured that.
 *
 * THE DESKTOP EDITION is in testing and not yet on sale. The owner's rulings
 * (30 Nov): it is SOLD BY VERSION, as Money was. One payment buys a version,
 * yours to keep; fixes to it are free; the next version is a new purchase.
 * Fixes are owed for the current version and the one before it, no further
 * back, and the card says so, because "fixes are free" alone would promise
 * them for ever. Every sentence is in the future tense: the updater has one
 * channel today and a licence names no version, so this is the policy a copy
 * will be sold under, not a mechanism anyone can watch working yet.
 *
 * THE MARKS are drawn as small tinted discs, stronger than the landing page's
 * bare mono characters, because here the marks ARE the table: a reader sorts
 * seventeen rows by them, and the "in part" dot was the faintest of the
 * three. Decoration only: each group is named in words above its rows, and
 * that name is what a screen reader hears.
 *
 * The visual language is the landing page's (Welcome.tsx): its dark and light
 * bands, its mono eyebrows, its +/−/· marks, no shadows. The prices are read
 * from the plan catalogue, so this page cannot quote a figure checkout does
 * not charge.
 */

const DARK_GROUND = 'bg-[#101826]';
const DARK_CARD = 'bg-[#18202e]';
const DARK_HAIRLINE = 'border-[#23304a]';
const MONO = "font-['IBM_Plex_Mono',ui-monospace,monospace]";

function Eyebrow({ children, tone }: { children: React.ReactNode; tone: 'dark' | 'light' }): React.JSX.Element {
  return (
    <span className={`${MONO} text-[11px] tracking-[0.12em] uppercase ${tone === 'dark' ? 'text-[#7c8ba3]' : 'text-[#64748b]'}`}>
      {children}
    </span>
  );
}

const MARK_MEANING: ReadonlyArray<{ mark: Carried; text: string }> = [
  { mark: '+', text: 'Comes across' },
  { mark: '·', text: 'Comes across in part' },
  { mark: '−', text: 'Does not come across' },
];

const FAMILIAR: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: 'A register for every account',
    body: 'One line per transaction with a running balance, entered and edited in place, the way you already work.',
  },
  {
    title: 'Reconciling to your statement',
    body: 'Tick what the bank shows, agree the closing balance, and C becomes R. The marks from your Money file are where you left them.',
  },
  {
    title: 'Splits and transfers that stay what they are',
    body: 'A split is one transaction with its lines. A transfer is one movement with two sides. Neither is flattened into something simpler.',
  },
  {
    title: 'Owned, if you want it that way',
    body: 'A desktop edition is in testing. Like Money, it keeps your ledger in a file on your own machine, and it will be sold the way Money was: one payment for a version that is yours to keep, with no subscription and no bank feeds. Fixes to your version will be free, for as long as it is the current one or the one before. A later version will be a new purchase, and only if you want it.',
  },
];

const NEW_SINCE_MONEY: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: 'Bank feeds that still work',
    body: 'Money could fetch statements from a bank that offered it, until Microsoft switched its online services off in 2011. Here your UK banks connect through Open Banking and new transactions arrive by themselves, ready for you to review. Read-only: nothing can move your money.',
  },
  {
    title: 'Statement files, as before',
    body: 'If you would sooner fetch a file from your bank and import it yourself, OFX, QIF and CSV all work, as they did in Money.',
  },
  {
    title: 'Your ledger wherever you are',
    body: 'The same accounts in a browser on any computer or phone, with nothing to install and no file to carry about.',
  },
  {
    title: 'Claude, connected to your ledger',
    body: 'Ask about your money in plain words and have it file transactions for you, with you confirming what it suggests.',
  },
];

const STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: 'Choose your .mny file',
    body: 'It is decoded on your own computer. The file itself is never uploaded.',
  },
  {
    title: 'Read the preview',
    body: 'Before anything is written you see what was found: accounts open and closed, transactions, transfers, splits, and a note of anything unusual.',
  },
  {
    title: 'Back up, then confirm',
    body: 'The import is a fresh start. It replaces whatever the account already holds, so it asks you to download a backup and confirm before it begins.',
  },
  {
    title: 'Carry on',
    body: 'Your accounts, categories and history are there. Set up your budgets and bills again, and connect a bank if you want one.',
  },
];

const MARK_DISC: Record<Carried, string> = {
  '+': 'bg-[#e3f3ec] text-income',
  '·': 'bg-[#e8ecf2] text-[#475569]',
  '−': 'bg-[#fbe9e9] text-expense',
};

function Mark({ mark }: { mark: Carried }): React.JSX.Element {
  return (
    <span
      className={`${MONO} inline-flex items-center justify-center w-[18px] h-[18px] rounded-full text-[13px] leading-none font-semibold ${MARK_DISC[mark]}`}
      aria-hidden="true"
    >
      {mark}
    </span>
  );
}

function CarryLine({ row, last }: { row: CarryRow; last: boolean }): React.JSX.Element {
  return (
    <div
      className={`grid grid-cols-[22px_1fr] md:grid-cols-[22px_240px_1fr] gap-x-[11px] gap-y-1 px-[18px] py-[13px] text-[13.5px] leading-5 items-center ${last ? '' : 'border-b border-[#eef1f6]'}`}
    >
      <Mark mark={row.mark} />
      <span className="font-medium text-[#1a2332]">{row.what}</span>
      <span className="col-start-2 md:col-start-3 text-[#475569]">{row.how}</span>
    </div>
  );
}

export default function MicrosoftMoney(): React.JSX.Element {
  useEffect(() => {
    const previous = document.title;
    document.title = 'Reckley for Microsoft Money users';
    return () => {
      document.title = previous;
    };
  }, []);

  const plans = StripeService.getSubscriptionPlans();
  const premium = plans.find(plan => plan.tier === 'premium');
  const pro = plans.find(plan => plan.tier === 'pro');
  const year = new Date().getFullYear();

  return (
    <div
      className={`min-h-screen ${DARK_GROUND} text-[#f1f3f7] [font-feature-settings:'tnum','cv11']`}
      style={{ paddingLeft: SIDE_INSET_LEFT, paddingRight: SIDE_INSET_RIGHT }}
    >
      <header
        className={`flex items-center justify-between px-6 sm:px-12 py-[18px] border-b border-[#1e2838] sticky top-0 ${DARK_GROUND} z-10`}
        style={{ paddingTop: `calc(18px + ${SAFE_AREA_TOP})` }}
      >
        <Link to="/" aria-label="Reckley home">
          <ReckleyLockup layout="horizontal" width={96} />
        </Link>
        <div className="flex items-center gap-2.5">
          <SignInButton mode="modal">
            <button
              type="button"
              className="px-3.5 py-2 text-sm font-medium text-[#cbd5e1] rounded-md hover:bg-[#1a2332] hover:text-[#f1f3f7] transition-colors"
            >
              Sign in
            </button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button
              type="button"
              className="hidden sm:inline-flex px-4 py-2 text-sm font-medium text-[#101826] bg-[#f1f3f7] rounded-md hover:bg-white transition-colors"
            >
              Create an account
            </button>
          </SignUpButton>
        </div>
      </header>

      {/* Hero */}
      <section className="px-6 sm:px-12 pt-16 sm:pt-24 pb-16 sm:pb-[72px] flex flex-col items-center text-center gap-[26px]">
        <Eyebrow tone="dark">For Microsoft Money users</Eyebrow>
        <h1 className="m-0 max-w-[900px] text-[clamp(32px,6vw,58px)] leading-[1.07] font-semibold tracking-[-0.035em] text-balance">
          Reckley opens your Microsoft Money file.
          <br className="hidden md:inline" /> No export to QIF first.
        </h1>
        <p className="m-0 max-w-[640px] text-lg leading-7 text-[#a9b6c9] text-pretty">
          It reads the .mny file as it is: your accounts, your splits, your transfers and the
          reconciliation marks you earned. Then it gives you a register you already know how to
          use.
        </p>
        {/* A plain link, not a router one: see pages/DemoEntry. */}
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">
          <SignUpButton mode="modal">
            <button
              type="button"
              className="px-[26px] py-[13px] text-[15px] font-medium text-[#101826] bg-[#f1f3f7] rounded-md hover:bg-white transition-colors"
            >
              Create an account and import
            </button>
          </SignUpButton>
          <a
            href={DEMO_ENTRY_PATH}
            className="px-[18px] py-[13px] text-[15px] font-medium text-[#cbd5e1] rounded-md hover:bg-[#1a2332] hover:text-[#f1f3f7] transition-colors"
          >
            Try the demo
          </a>
        </div>
        <span className="text-[13px] text-[#7c8ba3]">
          {TRIAL_DAYS} days free, with everything in Pro · no card · your ledger exports in full
          whenever you want it
        </span>
      </section>

      {/* 01 What comes across — the audited table. */}
      <section className="bg-white text-[#1a2332] px-6 sm:px-12 py-[84px]">
        <div className="max-w-[1000px] mx-auto flex flex-col gap-8">
          <div className="flex flex-col gap-3.5 max-w-[680px]">
            <Eyebrow tone="light">01 · What comes across</Eyebrow>
            <h2 className="m-0 text-[34px] leading-10 font-semibold tracking-[-0.028em]">
              What your Money file brings with it, and what it does not
            </h2>
            <p className="m-0 text-[15.5px] leading-6 text-[#475569] text-pretty">
              Checked against the importer line by line. Where the honest answer is “in part” or
              “no”, the table says so, because you are about to trust it with years of your own
              records.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[12.5px] text-[#64748b]">
            {MARK_MEANING.map(({ mark, text }) => (
              <span key={text} className="inline-flex items-center gap-2">
                <Mark mark={mark} />
                {text}
              </span>
            ))}
          </div>

          <div className="border border-[#e2e6ed] rounded-lg overflow-hidden" role="table" aria-label="What a Microsoft Money file carries into Reckley">
            {MARK_MEANING.map(({ mark, text }) => {
              const rows = CARRY_ROWS.filter(row => row.mark === mark);
              return (
                <div key={text} role="rowgroup" aria-label={text}>
                  <div className="flex items-center gap-[11px] px-[18px] py-3 bg-[#f1f3f7] text-[10.5px] tracking-[0.07em] uppercase text-[#475569] font-semibold border-b border-[#e2e6ed] border-t first:border-t-0">
                    <Mark mark={mark} />
                    {text}
                  </div>
                  {rows.map((row, i) => (
                    <CarryLine key={row.what} row={row} last={i === rows.length - 1} />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 02 Familiar — dark band. */}
      <section className={`px-6 sm:px-12 py-[88px] ${DARK_GROUND}`}>
        <div className="max-w-[1160px] mx-auto flex flex-col gap-10">
          <div className="flex flex-col gap-3.5 max-w-[680px]">
            <Eyebrow tone="dark">02 · What you already know</Eyebrow>
            <h2 className="m-0 text-[34px] leading-10 font-semibold tracking-[-0.028em]">
              It works the way Money did
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {FAMILIAR.map(({ title, body }) => (
              <div key={title} className={`${DARK_CARD} border ${DARK_HAIRLINE} rounded-lg p-6 flex flex-col gap-2`}>
                <h3 className="m-0 text-[16px] leading-6 font-semibold text-[#f1f3f7]">{title}</h3>
                <p className="m-0 text-[14px] leading-[22px] text-[#a9b6c9] text-pretty">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 03 New since Money — light band. */}
      <section className="bg-[#f8f9fb] text-[#1a2332] px-6 sm:px-12 py-[88px]">
        <div className="max-w-[1160px] mx-auto flex flex-col gap-10">
          <div className="flex flex-col gap-3.5 max-w-[680px]">
            <Eyebrow tone="light">03 · What has changed since</Eyebrow>
            <h2 className="m-0 text-[34px] leading-10 font-semibold tracking-[-0.028em]">
              What the years since have added
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {NEW_SINCE_MONEY.map(({ title, body }) => (
              <div key={title} className="bg-white border border-[#e2e6ed] rounded-lg p-6 flex flex-col gap-2">
                <h3 className="m-0 text-[16px] leading-6 font-semibold">{title}</h3>
                <p className="m-0 text-[14px] leading-[22px] text-[#475569] text-pretty">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 04 The move — white band, numbered steps. */}
      <section className="bg-white text-[#1a2332] px-6 sm:px-12 py-[84px] border-t border-[#e2e6ed]">
        <div className="max-w-[1000px] mx-auto flex flex-col gap-10">
          <div className="flex flex-col gap-3.5 max-w-[680px]">
            <Eyebrow tone="light">04 · Moving across</Eyebrow>
            <h2 className="m-0 text-[34px] leading-10 font-semibold tracking-[-0.028em]">
              Four steps, and you see everything before it happens
            </h2>
          </div>
          <ol className="m-0 p-0 list-none grid sm:grid-cols-2 gap-x-10 gap-y-8">
            {STEPS.map(({ title, body }, i) => (
              <li key={title} className="grid grid-cols-[34px_1fr] gap-3 items-baseline">
                <span className={`${MONO} text-[13px] text-[#64748b]`} aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="m-0 text-[16px] leading-6 font-semibold">{title}</h3>
                  <p className="m-0 text-[14px] leading-[22px] text-[#475569] text-pretty">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 05 What it costs — dark band. Not in the iPhone app, which sells
          nothing and names no price (utils/plansOnSale). */}
      {plansAreSoldHere() && (
        <section className={`${DARK_GROUND} px-6 sm:px-12 py-[84px] border-t border-[#1e2838]`}>
          <div className="max-w-[760px] mx-auto flex flex-col gap-4">
            <Eyebrow tone="dark">05 · What it costs</Eyebrow>
            <h2 className="m-0 text-[32px] leading-[38px] font-semibold tracking-[-0.028em]">
              Two plans, and {TRIAL_DAYS} days to find out
            </h2>
            {premium && pro && (
              <p className="m-0 text-[15.5px] leading-6 text-[#a9b6c9] text-pretty">
                {premium.name} is £{premium.price} a month or £{premium.yearlyPrice} a year, and it is
                the whole ledger: every account, the Money import, reconciling, budgets, reports and
                investments. {pro.name} is £{pro.price} a month or £{pro.yearlyPrice} a year and adds
                bank feeds and the Claude connection.
              </p>
            )}
            <p className="m-0 text-[15.5px] leading-6 text-[#a9b6c9] text-pretty">
              Every new account starts with {TRIAL_DAYS} days of everything in Pro, with no card. If
              you stop paying, nothing is deleted: your ledger stays readable and exportable.
            </p>
          </div>
        </section>
      )}

      {/* Final CTA */}
      <section className="bg-white text-[#1a2332] px-6 sm:px-12 py-[84px] text-center">
        <div className="max-w-[620px] mx-auto flex flex-col items-center gap-[18px]">
          <h2 className="m-0 text-[34px] leading-10 font-semibold tracking-[-0.028em] text-balance">
            Bring the file. See what it finds.
          </h2>
          <p className="m-0 text-[15.5px] leading-6 text-[#475569] text-pretty">
            The preview costs nothing and writes nothing. You decide after you have read it.
          </p>
          <div className="mt-1.5">
            <SignUpButton mode="modal">
              <button
                type="button"
                className="px-[26px] py-[13px] text-[15px] font-medium text-white bg-[#1a2332] rounded-md hover:bg-[#2d3a4d] transition-colors"
              >
                Create an account and import
              </button>
            </SignUpButton>
          </div>
        </div>
      </section>

      <footer className={`${DARK_GROUND} px-6 sm:px-12 py-[30px] border-t border-[#1e2838]`}>
        <div className="max-w-[1160px] mx-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <span className="text-[13px] text-[#7c8ba3]">© {year} Reckley</span>
          <nav aria-label="Site" className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/" className="text-[13px] text-[#93a1b6] hover:text-[#f1f3f7]">
              Home
            </Link>
            <Link to="/whats-new" className="text-[13px] text-[#93a1b6] hover:text-[#f1f3f7]">
              What’s new
            </Link>
            <Link to="/feedback" className="text-[13px] text-[#93a1b6] hover:text-[#f1f3f7]">
              Feedback
            </Link>
            <Link to="/privacy" className="text-[13px] text-[#93a1b6] hover:text-[#f1f3f7]">
              Privacy
            </Link>
            <Link to="/terms" className="text-[13px] text-[#93a1b6] hover:text-[#f1f3f7]">
              Terms
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
