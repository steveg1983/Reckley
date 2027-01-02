/**
 * What's new: the entries, newest first.
 *
 * ── THE RULE FOR AN ENTRY ───────────────────────────────────────────────────
 *
 * The same gate as the landing page and the Money page: LITERALLY TRUE OF
 * WHAT IS SHIPPED, on the day it is added. Each entry below was written from
 * the change that shipped it and says what a person can now do, not what was
 * rebuilt underneath. Where something is not on general release it says where
 * it is (the iPhone app is in TestFlight; the Claude connection is Pro).
 *
 * WHAT IS LEFT OUT, ON PURPOSE:
 *  - prices. The plan catalogue is the one place a price is written
 *    (`services/stripeService`); a second copy here would drift from it.
 *  - the desktop edition. It is in testing and not on sale; the Money page
 *    says what is planned for it, in the future tense.
 *  - fixes nobody outside would have met, and anything about how the app is
 *    built. A changelog that lists every repair reads as a list of faults.
 *
 * ── ADDING ONE ──────────────────────────────────────────────────────────────
 *
 * Put it at the top, with the day it reached the live site. Keep the title to
 * what changed and the body to two or three sentences. `whatsNewEntries.test`
 * holds the order, the dates and the shape; the truth of the words is yours.
 */

/** Where the change is: the web app unless it says otherwise. */
export type WhatsNewArea = 'App' | 'Bank feeds' | 'Budgets' | 'Import' | 'Investments' | 'Reports' | 'iPhone app' | 'Claude' | 'Reckley';

export interface WhatsNewEntry {
  /** The day it reached the live site, YYYY-MM-DD. */
  date: string;
  area: WhatsNewArea;
  title: string;
  body: string;
  /** A page of this site that shows it, when there is one. */
  link?: { to: string; label: string };
}

export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    date: '2027-01-02',
    area: 'Reports',
    title: 'Spending reports you can put in order',
    body: 'Spending by category now sits under your own groups, with a total for each, as the monthly report does. On that report and on Spending by payee, press a heading to order the table by it, and press it again to turn it round. When you open the transactions behind a spending figure, money that came back to you is green.',
  },
  {
    date: '2027-01-02',
    area: 'App',
    title: 'Search says which payment is which',
    body: 'Each payment in the search box now shows its date and its account as well as the amount, so one visit to a shop can be told from the next. The arrow keys keep the line you are on in view. The Settings page also leads straight to App Settings, Data Management and Security.',
  },
  {
    date: '2027-01-02',
    area: 'App',
    title: 'More room for payment names on a small iPad',
    body: 'On an iPad held sideways, or in a narrow window, an account’s transactions now give more of the line to the description. The Tags column waits until a payment in the account has a tag.',
  },
  {
    date: '2027-01-01',
    area: 'Claude',
    title: 'Claude’s net worth matches your Dashboard',
    body: 'Ask, and Claude when you connect it, now count your investments at the last recorded prices when you ask what you are worth, today or over time, and give one figure in your own currency. They used to count investments at what you paid, and each currency apart.',
  },
  {
    date: '2027-01-01',
    area: 'Claude',
    title: 'Ask about your investments',
    body: 'Ask, and Claude when you connect it, can now read what you hold, what it cost and what it was worth at the last recorded prices, today or on a past day, and your trades with the gain on each sale. Try “which of my holdings has done best?” or “how much did I get in dividends this year?”. They can only read, and they do not give investment advice.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Changing an opening balance changes the balance',
    body: 'Correcting an account\'s opening balance in Account Settings now moves the account\'s balance with it, and says by how much before you save. It used to leave the balance where it was.',
  },
  {
    date: '2027-01-01',
    area: 'Reports',
    title: 'A Cashflow report',
    body: 'Did your cash go up or down, and why? It follows your current and savings accounts month by month. Money moved between them is left out, a transfer to any other account is cash out, and a credit card counts when you pay it. Untick anything you don\'t want counted, such as transfers to your other accounts. Every figure opens the payments behind it.',
  },
  {
    date: '2027-01-01',
    area: 'Claude',
    title: 'Ask about what is coming up',
    body: 'Ask, and Claude when you connect it, can now read an account’s forecast, the payments you are expecting and the recurring payments you have confirmed. Try “what bills are due this week?” or “what do my subscriptions cost a year?”. They can only read these, and a forecast does not include everyday spending.',
  },
  {
    date: '2027-01-01',
    area: 'Reports',
    title: 'Plan and the reports give the same income and spending',
    body: 'Plan was adding refunds to your spending instead of taking them off, and counting the whole of a split payment. Its figures now match the income and expenses report for the same months, and payments with no category are listed beneath the totals. The Calendar’s week by category is put right too.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Accounts, reconciling and budgets, on an iPad held upright',
    body: 'Accounts shows each account\'s balance again at that size, with its name in full. The reconcile lists have room for whole descriptions and put each figure under its own heading, and a budget\'s buttons are behind its dots.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Duplicates and bank connections, on a phone',
    body: 'On a phone, Find duplicates opens with the payments, and the explanation, days apart and order are behind More. Each connected bank shows its name in full, with named buttons beneath.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Settings, tags and the Trash, on a phone',
    body: 'On a phone, the Trash, Past imports, attached files and the Archive settings show each name in full, with the buttons beneath. Tag colours and the quick amounts for large payment warnings no longer run off the edge.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Categorising and tidying payees, on a phone',
    body: 'Suggested categories are named in full, with Confirm and Not these underneath. Payee cleanup shows each name with its number of transactions and its total, which used to run off the edge.',
  },
  {
    date: '2027-01-01',
    area: 'iPhone app',
    title: 'Open with Face ID or your fingerprint',
    body: 'The iPhone app can now lock when you leave it, and open with Face ID, your fingerprint or your passcode instead of signing you out each time. Choose "Lock when I leave the app" in Security Settings, in the newest version. The iPhone app is in TestFlight.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'The Calendar fits a phone',
    body: 'On a phone, the Calendar now opens with the month and puts what is due below it. Amounts in the month are rounded so they can be read, and tapping a day opens its payments with the exact figures. The display choices are behind More.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Plan opens with the answer, on a phone',
    body: 'On a phone, Plan now opens with your income, your expenditure and what is left, with the months they cover chosen from a list just above. Category and payee names are shown in full, and the other ways of showing the figures are behind More.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Recurring Payments and Investments, on a phone',
    body: 'On a phone, each recurring payment is now its name, its cost, when it is next due and any change in price, with its history behind the dots. Investments opens with its four figures, a line each, and the period and portfolio they cover are chosen just above them. On a tablet, the amounts on Recurring Payments line up down the right-hand side.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'A search result opens at the payment, on a phone',
    body: 'Choosing a payment from a search or a notice on a phone now takes you to that payment in its account, open and ready to change, however old it is. Saving a payment a long way down the list keeps your place, and tapping one on a tablet, or with the phone on its side, opens it.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Reviewing and reconciling, on a phone',
    body: 'Opening the payments to review on a phone now shows those payments and little else, and a payment opens on its description and category. Reconciling keeps the closing balance and the difference in a small box at the top, and each transaction takes two lines, so you can see and tick several at once. The other balances, search and Mark all are a press away.',
  },
  {
    date: '2027-01-01',
    area: 'Budgets',
    title: 'Budgets sooner, on a phone',
    body: 'The Budget page on a phone shows what you budgeted, spent and have left in one small table, with your budgets straight after it. Each budget takes less room, and its Active, Edit and Delete buttons open from the three dots beside its name. How longer budgets are read and the display choices are behind More.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Net worth first, on a phone',
    body: 'The Dashboard on a phone opens with your net worth, then anything that needs your attention, then what came in and went out. The period is one list above the figures it applies to, instead of three rows of buttons, and the two display choices are behind More. Reports choose their period from the same list.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Accounts first, on a phone',
    body: 'The Accounts page now gets to your accounts sooner on a phone. Net worth, what you own and what you owe take less room, and grouping, sorting and the display choices are behind More. Each account’s settings, reconcile and close buttons open from its ⋯ button. Anything that needs your attention stays in view.',
  },
  {
    date: '2027-01-01',
    area: 'Import',
    title: 'Statement files that import more reliably',
    body: 'One amount that cannot be read no longer stops a whole CSV or QIF file: the other rows go in, and the one left out is counted. Amounts written the European way, such as 12,50, are read correctly. Before a CSV import you are told how many rows will go in and why any will not, and on a phone each amount sits beside its payment.',
  },
  {
    date: '2027-01-01',
    area: 'App',
    title: 'Lists that read properly on a phone',
    body: 'The payments behind a budget, a report or a Dashboard figure now show each amount on the same line as the payment. Find says which account each result is in. Match transfers fits the screen, amounts and buttons included.',
  },
  {
    date: '2027-01-01',
    area: 'Reports',
    title: 'Reports that fit a phone',
    body: 'Net worth, account balances, holdings, and spending by payee and by category used to run off the side of a phone, with the money on the part you could not see. Each row now shows the name and its figure, with the rest on a small line underneath. On the Calendar, what is due next keeps each amount beside the payment it is for.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'Easier amounts, and more file types, on a phone',
    body: 'A phone’s number pad has no minus key, so an amount that can be negative now has a +/− button while you type it: a card’s balance, a split line, the closing balance when you reconcile. The box you are typing in stays above the keyboard. Batch Import on an iPhone lets you choose OFX, QFX and QIF files as well as CSV.',
  },
  {
    date: '2026-12-31',
    area: 'iPhone app',
    title: 'Exports and backups can be saved from the iPhone app',
    body: 'An export, a report or a full backup now opens the phone’s own share sheet, so you can save it to Files or send it on. The iPhone app is in TestFlight.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'More you can do with receipts and invoices',
    body: 'You can choose files while you are adding a transaction, and they are attached when it is saved. A paperclip marks a transaction that has one, and a PDF opens in the app as a picture does. Documents, under Manage, has Download all, which saves every attached file in one zip, and counts files in the Trash in the space you have used.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'Escape goes back one step',
    body: 'Pressing Escape now closes only what is on top. In a form, it closes an open category or account list and leaves the form as you had it; in a payment opened from a list, it takes you back to the list.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'Adding a payment on a phone works as it should',
    body: 'The Add Transaction form keeps your place as you type; before, a phone could lose the box after one letter. The bottom bar no longer covers the buttons of a form, a slow tap opens a payment as a quick one does, and swiping a payment shows the whole of its Edit button.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'The search box looks in notes, tags and split payments',
    body:
      'Search now finds a payment by its notes, its tags, or the group its category is in, and a split payment by any of the categories it is split into. Claude, on Pro, finds split payments by category too.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'Every answer you have given is remembered',
    body: 'If you had answered more than a thousand suggestions, the oldest answers were not read: pairs you had said are not duplicates came back, and some payments you had confirmed as regular were missing from your forecast. All of them are now used. If they cannot be loaded, the app says so.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'Split payments are named by their categories',
    body: 'A payment split between several categories now lists them, in an account, in Find, on the Calendar and when you reconcile. Before, some lists called it uncategorised or left it blank. Searching an account for one of those categories finds the split too.',
  },
  {
    date: '2026-12-31',
    area: 'Investments',
    title: 'Net worth says when it could not value your investments',
    body: 'If your holdings or their prices cannot be loaded, pages that include them now say that the figures may be wrong and offer to try again. Before, investments were counted at what you paid for them and nothing said so. A long history of prices is also read in full.',
  },
  {
    date: '2026-12-31',
    area: 'Import',
    title: 'Import rules say when a change was not saved',
    body: 'A rule you add, change or delete is now confirmed with your account before the form closes. If it cannot be saved, the app says so and keeps what you typed. If your rules cannot be loaded, it says that instead of showing none.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'A lost connection no longer empties the screen',
    body: 'If your accounts cannot be refreshed, the app keeps what was on screen, says that it may be out of date and offers to try again. Before, a refresh that failed could leave your accounts looking empty until you reloaded the page. Nothing was lost from your account. Holdings and past trades that cannot be loaded also say so.',
  },
  {
    date: '2026-12-31',
    area: 'Bank feeds',
    title: 'Bank connections say when something went wrong',
    body: 'If your bank cannot be opened when you connect or renew it, the page now says so, and that nothing was connected or renewed. If your list of banks cannot be loaded, it says that and offers to try again. Before, it said that you had no banks. Budgets and custom reports that cannot be loaded say so too.',
  },
  {
    date: '2026-12-31',
    area: 'Reports',
    title: 'Regular payments from a closed account have stopped',
    body: 'On Recurring Payments, a regular payment from an account you have closed is now listed under Stopped and marked as such. It is no longer in the yearly total, and no next payment is expected from it.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'The app says when something did not load',
    body: 'If the lines of a split payment cannot be loaded, the form says so, offers to try again and saves nothing until they are there. Before, it showed an empty split. If your closed accounts cannot be loaded, the Accounts page says so, and the page of a closed account no longer says that the account does not exist.',
  },
  {
    date: '2026-12-31',
    area: 'App',
    title: 'Three keyboard shortcuts put right',
    body: 'Pressing / opens the search from any page. N and then B opens the form for a new budget, not only the Budget page. The list of shortcuts shows each key once, and names the Option key on a Mac.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Payments in accounts you have closed are shown in full',
    body: 'Find, the Calendar and the Forecast page name the closed account a payment was in, and a transfer to a closed account says which account it went to. Opening one of those payments shows its account and currency. Before, the account was missing or read "Unknown". Closing an account also no longer takes its payments out of your reports until the page is reloaded. The Calendar no longer lists payments as due in an account that is closed.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Dates are right when you are west of the UK',
    body: 'With a phone or computer set to a time zone west of the UK, such as New York, every date was shown a day early, and a payment on the 1st was counted in the month before. Dates now read the same wherever you are. Nothing stored has changed, and nothing changes in the UK.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Keyboard shortcuts with Alt work on a Mac',
    body: 'On a Mac, Option with N opens the form for a new transaction from any page, and Option with B, R and the other letters go to their pages. Before, those shortcuts did nothing there.',
  },
  {
    date: '2026-12-30',
    area: 'Reports',
    title: 'Rolling 12 months includes its first day',
    body: 'A payment dated exactly a year ago today is now counted. It was left out before, and so was the first day of the date presets on an account’s page.',
  },
  {
    date: '2026-12-30',
    area: 'Import',
    title: 'The backup taken before a Microsoft Money import can be restored',
    body: 'A Microsoft Money import replaces everything, so it asks you to download a backup first. That file is now a full backup, which Restore accepts, and the import stays off until it has been made. Files it saved before, named money-tracker-export, cannot be restored.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Searching finds an amount as it is written',
    body: 'Typing 42.50 or 1,042.50 now finds that payment in the search box at the top, on an account’s page and while reconciling. In the search box, each result is shown in its own account’s currency, and choosing an account opens it.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'A payment with no exchange rate is left out of a total, and said to be',
    body: 'When there is no exchange rate for a payment’s day, totals of income and spending now leave it out and name its currency. Before, it was added in as if it were pounds.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Every list of payments shows each one in its own currency',
    body: 'The lists for matching transfers, finding duplicates, filing by payee, the Calendar and the Forecast now show a payment from a dollar account in dollars, and convert it only where they add up. Reports and custom reports can also be narrowed to an account you have closed.',
  },
  {
    date: '2026-12-30',
    area: 'Reports',
    title: 'Exports and Recurring Payments keep each currency',
    body: 'A payment from a dollar account is now shown in dollars on Recurring Payments and in every file you export, and the totals convert it into your own currency. Exports also name your closed accounts, leave transfers between your own accounts out of income and spending, and set each budget beside its own period.',
  },
  {
    date: '2026-12-30',
    area: 'Claude',
    title: 'Spending answers convert other currencies',
    body: 'When you ask Claude what you spent, by category, by month or by payee, spending in other currencies is now converted at the rate of the day it was spent, and the answer says so.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Choose which period your budget warnings are about',
    body: 'In Settings, under Budget Alerts, you can now be warned about this month, the year so far or the whole year, whichever way the Budget page is set to read. Each warning says which one it means, such as "You have overspent on Food this month".',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Budgets count what you spend in other currencies',
    body: 'Spending from a dollar or euro account now counts towards your budgets, at the exchange rate of the day you spent it. Until now it was left out, and the page said so.',
  },
  {
    date: '2026-12-30',
    area: 'App',
    title: 'Merge one category group into another',
    body: 'In Settings, Categories, a whole group can now be merged into another. You see what will happen to every category inside it first: ones with the same name are joined, the rest move across, and you can change any of them. If a category would end up with two budgets, you choose which to keep.',
  },
  {
    date: '2026-12-29',
    area: 'App',
    title: 'Expected transfers between currencies',
    body: 'A transfer with a date after today can now be between accounts in different currencies. You say about how much will arrive, with the current rate filled in for you when there is one, and each account’s forecast uses its own amount. When it happens, Enter it now asks for what really moved on each side.',
  },
  {
    date: '2026-12-29',
    area: 'Investments',
    title: 'Overnight prices are kept',
    body: 'The price fetched for each holding overnight is now kept in its price history, as it is when you press Update quotes. A price that could not be fetched is asked for again twice more that morning, and a price you set yourself is never replaced by one from the same day or earlier.',
  },
  {
    date: '2026-12-29',
    area: 'Reports',
    title: 'Custom report charts for short periods',
    body: 'A chart covering one or two months is drawn day by day, so This Month is a line and no longer a single dot. Months and days when nothing happened are shown as nothing, not left out. And a link to one transaction, such as a notice in the bell, now always takes you to it, even when a filter was hiding it.',
  },
  {
    date: '2026-12-29',
    area: 'App',
    title: 'Add Transaction, put right',
    body: 'The full Add Transaction form lists your categories again, in one list you can search, and includes changes in value such as an account adjustment. In Safari, days in the calendar and accounts in a report’s account list can be picked with a mouse again.',
  },
  {
    date: '2026-12-28',
    area: 'Reports',
    title: 'Custom reports are easier to build',
    body: 'Accounts, categories and tags are now lists you tick and can search, with categories under their own groups. Each part of a report asks plain questions, such as which figures to show or whether to list the largest or the newest first, and settings that changed nothing are gone. Charts can now show income, spending or the difference between them.',
  },
  {
    date: '2026-12-28',
    area: 'App',
    title: 'Your pages look the same on every device',
    body: 'How you sort and group your holdings, whether closed portfolios are open, how the Watchlist is laid out, the account buttons on a phone and the daily net worth on the Calendar used to be remembered by one browser. They are now kept with your account, so choose once and every device follows.',
  },
  {
    date: '2026-12-28',
    area: 'Reports',
    title: 'Custom reports, put right',
    body: 'Budget vs Actual now shows what you spent, the budget and what is left, and Year-over-Year sets this year so far beside the same days last year. Before today neither showed any figures. A split payment now counts under each of its categories, and choosing a category includes the ones beneath it.',
  },
  {
    date: '2026-12-28',
    area: 'App',
    title: 'Signing out leaves less behind',
    body: 'Signing out already removed your transactions from the browser. It now removes your account names, your balances and what the bell was showing as well, so the next person to use that computer or phone does not find them. Your settings stay.',
  },
  {
    date: '2026-12-28',
    area: 'App',
    title: 'Large payment warnings, wherever the payment came from',
    body: 'Choose an amount in Settings, and the bell now tells you about any payment out of that size or more, whether you typed it, imported it or your bank sent it, including one that arrived while Reckley was closed. When a lot of transactions arrive together, the bell says so in one line instead of one for each.',
  },
  {
    date: '2026-12-28',
    area: 'Budgets',
    title: 'Mute the warnings on one budget',
    body: 'Spending alerts, at the foot of the Budget page, lists every budget that has reached your warning point, with the same figures as its card. Mute one there and it stays quiet in the bell and on your phone too, on every device, until you unmute it.',
  },
  {
    date: '2026-12-28',
    area: 'App',
    title: 'Tags you can rename and delete',
    body: 'Give a tag a colour and a description and they stay with your account, on every device. Rename a tag and every transaction, import rule and saved report that uses it follows. Delete one and it comes off every transaction that had it.',
  },
  {
    date: '2026-12-27',
    area: 'App',
    title: 'See what changed, and what it was before',
    body: 'Audit Logs, under Security in Settings, now lists changes to your transactions, accounts and categories, with what each was before and after. That includes changes made by your bank feed and by files you import. You can search it, or narrow it to what was added, changed or deleted between two dates.',
  },
  {
    date: '2026-12-27',
    area: 'Investments',
    title: 'Your watchlist follows you',
    body: 'The shares on your Watchlist, and any practice holding beside them, used to stay in the one browser you added them on. They are now kept with your account, so they are the same on every device you sign in on, and a full backup includes them. Open the Watchlist once on each device where you made a list and it is added to the others.',
  },
  {
    date: '2026-12-27',
    area: 'Import',
    title: 'Finish a transfer that has only one side',
    body: 'An imported file often carries one half of a transfer. Transfer Links, under Manage, now lists each one. It looks in the other account for the matching transaction and links the two, or adds the missing one if it is not there. Adding it changes that account\'s balance, so you are shown the balance and asked first.',
  },
  {
    date: '2026-12-27',
    area: 'Investments',
    title: 'Backups carry your trades and past prices',
    body: 'A full backup used to hold what you own and leave out how you came to own it. It now includes every purchase, sale, dividend taken as shares and share split, and the price of each share on each day, and restoring it puts them all back. A backup made before today does not have them, so take a new one if you keep investments. Deleting all your data now also deletes past prices, which used to be left behind.',
  },
  {
    date: '2026-12-27',
    area: 'Investments',
    title: 'Tax on dividends, and cash for part shares',
    body: 'A dividend can now say how much tax was taken off before it was paid. It is recorded as one transaction for the money you received, split into the dividend before tax and the tax, so it still matches your statement. If new shares did not use the whole dividend, enter the cash left over and it is recorded as dividend income too. And when a share split leaves you with part of a share that was paid out in cash, enter the cash with the split and that piece is recorded as sold.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Holdings called by their names',
    body: 'A holding you typed in by hand is shown once, as you typed it, and a fund is listed by its name with its code underneath. When you buy more of a share priced in another currency, or sell some, the total in your own money is worked out from the published rate for that day, for you to replace with the figure on your contract note. And if no live price comes back when you add a holding, the form now says so and lets you try again.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'One total across currencies',
    body: 'When your holdings are in more than one currency, the Portfolio tab and the Holdings report now add them up in your own currency too, marked as approximate and saying which exchange rates were used. The report uses the rates for the date you are looking at. And a share you hold in several accounts now shows the same price, the latest one, in all of them.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Fewer interruptions when you record a trade',
    body: 'Adding a holding opens the form alone and leaves your list of holdings as it was. The bell no longer announces the rows and balances written by a purchase, sale, dividend or removal you have just made yourself. And everywhere in Reckley, the calendar closes once you have typed a full date, so it no longer covers the buttons below.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Holdings priced as soon as you add them',
    body: 'Adding a holding or buying more of one now looks up its live price straight away, so its gain is right without pressing Update quotes. For a share priced in another currency, the form offers the published exchange rate for the day you bought it, not today’s. Removing a holding also names any rows its trades wrote that were later given another date, so nothing is left in the balance without you knowing.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Add many holdings at once',
    body: 'On the Portfolio tab, Add several takes the lines you copy from a spreadsheet or a statement’s CSV file. It works out which column is which for you to check, looks up each ticker, and shows what is missing before anything is saved. A line that is not ready stays on the list with the reason, and the total cost is shown so you can compare it with your statement.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Old prices are pointed out',
    body: 'When a holding’s live price is more than a week old, the Portfolio tab now names it above the list and says how many days old it is, because its value there and in your net worth may be wrong. Holdings with no live price, such as structured products you entered by hand, say that you set the price and are no longer reported as failures. A holding’s register shows its Value column in full, on a phone too, and its dates follow your date format.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'More currencies, and more stock exchanges',
    body: 'You can now choose from 25 currencies, for a holding and as your base currency. New to the list are the Danish, Norwegian and Swedish crowns, the Icelandic króna, Polish złoty, Czech koruna, Hungarian forint and Romanian leu, and the money of Hong Kong, Singapore, South Korea, South Africa, Israel, Brazil and Mexico. The share search now also finds shares listed in the Nordic countries, Vienna, Warsaw, Prague, Budapest, Singapore, India, mainland China, New Zealand, South Africa, Israel, Brazil and Mexico.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Trades in shares priced in another currency',
    body: 'Buy more, Sell, Dividend and Split now work on a holding priced in another currency than its portfolio, such as a US share in a sterling account. You enter the price in the share’s own currency and what was paid or received in yours, as the contract note gives them, and the exchange rate the two come to is shown so you can check it. A sale’s gain is worked out in your own money.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'Overseas shares count at market value',
    body: 'A share priced in dollars, euros or another currency, held in an account that counts in pounds, now counts at its market value in that account and in your net worth. It used to count there at what you paid for it. Each price is converted at the European Central Bank reference rate for the day of the price, so past values keep their own day’s rate.',
  },
  {
    date: '2026-12-26',
    area: 'Investments',
    title: 'UK fund prices put right, and securities easier to find',
    body: 'Some UK funds added by their fund code were given a price a hundred times too small. They are now priced in pounds, as they should be. The search also finds a share by the ticker you see in the app, such as VOD.L, offers share classes and shares on the Amsterdam, Brussels and Lisbon exchanges in a form that can be priced, and lists warrants last. When no price comes back, the currency is filled in from the listing.',
  },
  {
    date: '2026-12-04',
    area: 'Investments',
    title: 'Share splits',
    body: 'A holding’s register can now record a share split or a consolidation: so many new shares for every so many held. The units change, what they cost you does not, no money moves, and the holding is worth what it was. It is recorded in each of your portfolios that holds the security, and you are told of any where it could not be. A split entered by mistake can be deleted.',
  },
  {
    date: '2026-12-04',
    area: 'Investments',
    title: 'Dividends, as cash or as new shares',
    body: 'A holding’s register now has a Dividend button. Each time, you say whether it came as cash or as new shares, and it starts on what that holding did last time. Cash is recorded as dividend income in the portfolio’s cash. New shares are added to the holding at what they cost, with the same amount recorded as dividend income, and your cash is not touched.',
  },
  {
    date: '2026-12-04',
    area: 'Import',
    title: 'Undo an import',
    body: 'Each CSV, OFX or QIF file you import is now listed under Manage, Past imports, and can be undone as one thing. Transactions you have not touched since are ticked for removal; any you have edited, re-filed, ticked, reconciled or linked are listed apart, each saying what changed, for you to decide. What is removed goes to the Trash. Imports made before today are not listed.',
  },
  {
    date: '2026-12-04',
    area: 'App',
    title: 'A deleted transaction can be put back',
    body: 'A transaction you delete now goes to the Trash, under Manage, and is kept for 30 days. Putting it back restores it exactly as it was: its split lines, its attached files, its tick and reconciled state, and the account’s balance, and a transfer is linked to its other side again if that side is still there. After 30 days it is removed for good. Delete all my data is still permanent.',
  },
  {
    date: '2026-12-03',
    area: 'App',
    title: 'Attach a receipt or an invoice to a transaction',
    body: 'Open a transaction and choose Attach a file to keep a picture or a PDF with it, up to 10 MB each. The file is saved as soon as you choose it and kept with your account, so it is there on every device you sign in on. Documents, under Manage, lists every attached file with a link to its transaction. An account can hold 1 GB of attachments.',
  },
  {
    date: '2026-12-03',
    area: 'Bank feeds',
    title: 'Review names the payment you may have entered already',
    body: 'When a payment you entered from an expected item is not matched to the bank’s own copy, that copy comes in for review. Open it from To Review and, if your entered payment is within five days at the same amount or under the same name, the row says so, gives its date and offers to open it so you can compare the two. Nothing is merged or deleted for you.',
  },
  {
    date: '2026-12-03',
    area: 'App',
    title: 'When a loan will be paid off',
    body: 'A loan, a mortgage or a liability now says how its interest is charged, in Account Settings or when you add the account. Added as it goes (most mortgages and bank loans): give the rate, and the account’s page estimates the day it will be paid off and the interest still to come, and the Forecast tab draws a second, dotted line with that interest added. Added in full at the start (most car finance): give what you borrowed, the monthly payment and either the number of payments or the total to repay, and the page shows the payoff day, the interest over the whole loan, its flat rate and its APR. Every figure is an estimate: no interest is added to the account from it, and your lender’s own figures will differ a little. A loan also asks whether it is money you owe or money you are owed, and takes the amount without a minus sign. Account Settings asks the same, and says what changing the answer will do before you save.',
  },
  {
    date: '2026-12-03',
    area: 'App',
    title: 'Add or take off a tag on many transactions at once',
    body: 'The filter-and-tick lists under Manage, Categories and under Accounts, Categorisation can now give the ticked transactions a tag, or take one off. It asks first, changes only the tags, and can be undone straight afterwards.',
  },
  {
    date: '2026-12-03',
    area: 'Reckley',
    title: 'The demo opens with a forecast',
    body: 'The sample household has confirmed its regular payments, so the demo’s Forecast tab and the Expected list under each register show its salary, bills, standing orders and card payments from the first look.',
  },
  {
    date: '2026-12-03',
    area: 'iPhone app',
    title: 'A notification before the forecast crosses your alert level',
    body: 'With Low balances switched on in Settings, your phone is told when an account’s forecast is due to go past its alert level in the next 30 days. It names the account and the day, never an amount, and is sent once for each warning. Forecasts are checked every hour. The iPhone app is in TestFlight.',
  },
  {
    date: '2026-12-03',
    area: 'App',
    title: 'A warning before the forecast crosses your alert level',
    body: 'When an account has a Low Balance Alert or a Spending Alert and its forecast goes past that level in the next 30 days, Needs Your Attention on the Dashboard names the account and the first day. Select it to open the Forecast tab on that account. An account already past its level keeps the warning it had.',
  },
  {
    date: '2026-12-02',
    area: 'App',
    title: 'Enter an expected payment once it has happened',
    body: 'Options on an expected item due today or earlier now has Enter it now: it records the payment as a transaction, unticked, on its date or any earlier day, at its amount or the one you type. An expected transfer is recorded in both accounts. When the bank’s own copy arrives up to five days from the date you chose, at the same amount, it takes that transaction’s place instead of being added twice; if two could match, or the amount is out by pennies, nothing is merged and you are asked.',
  },
  {
    date: '2026-12-02',
    area: 'App',
    title: 'Skip a payment, change one, or add what you expect',
    body: 'Options on a row of the Expected list, under a register or on the Forecast tab, lets you skip that one payment, change its amount, or put back one that was dropped, and undo any of them. Give Quick Add or Add Transaction a date after today and it is saved as expected, not as a transaction, and it can repeat weekly, every 2 or 4 weeks, monthly, quarterly or yearly. When the real payment arrives, it takes the expected one’s place.',
  },
  {
    date: '2026-12-02',
    area: 'App',
    title: 'What is expected, and a forecast balance',
    body: 'Under each account’s register, the regular payments, income and transfers you have confirmed are listed for the next 30 days, faded: they are not in your ledger or any balance. The Plan page’s Forecast tab draws the balance forward day by day, names its lowest point, and lists every item the line is made from.',
  },
  {
    date: '2026-12-02',
    area: 'App',
    title: 'Regular income and transfers on Recurring Payments',
    body: 'Recurring Payments now shows a salary and the standing orders and card payments between your own accounts beside what you are committed to. Confirm them there and they join the forecast. Every screen now gives the same next date for a bill.',
  },
  {
    date: '2026-12-02',
    area: 'App',
    title: 'A transaction cannot be dated after today',
    body: 'A transaction records money that has moved, so no form saves a transaction dated after today. A statement import or a Microsoft Money import leaves such a row out and lists it. When the other side of a Money transfer has already happened, that side is still imported, as a transfer whose other side is not in yet.',
  },
  {
    date: '2026-12-02',
    area: 'Import',
    title: 'One duplicate rule for CSV, OFX and QIF files',
    body: 'A row matching one already in the account to the penny, on the same day or the day either side, is left out and listed. One two or three days apart is shown before the import as possibly already there, and is imported if you tick it.',
  },
  {
    date: '2026-12-01',
    area: 'Reckley',
    title: 'This page, and a way to tell us what you think',
    body: 'What has changed is now written down here as it ships. And there is a feedback form, open to anybody, signed in or not. It goes to the person who builds Reckley.',
    link: { to: '/feedback', label: 'Send feedback' },
  },
  {
    date: '2026-12-01',
    area: 'Reckley',
    title: 'A demo you can open without an account',
    body: 'A sample household’s ten years: accounts, registers, budgets, reports and two investment portfolios with their holdings and trades. Change anything you like. It lives in the page’s memory, nothing is saved, and a reload starts it again.',
    link: { to: '/demo', label: 'Try the demo' },
  },
  {
    date: '2026-11-30',
    area: 'Import',
    title: 'A page for Microsoft Money users',
    body: 'What a .mny file brings across, what comes in part and what does not, checked against the importer line by line and published as it is.',
    link: { to: '/microsoft-money', label: 'Coming from Microsoft Money' },
  },
  {
    date: '2026-11-30',
    area: 'Import',
    title: 'Money loans, savings accounts and cheque numbers',
    body: 'A Money loan now arrives as a loan and a Money savings account as a savings account. Cheque numbers are kept. A statement memo that only repeats the description is no longer filed as a note.',
  },
  {
    date: '2026-11-30',
    area: 'Reckley',
    title: 'Thirty days of Pro for every new account, and nothing deleted afterwards',
    body: 'A new account starts with thirty days of everything in Pro, with no card asked for. An account with no plan becomes read-only: every figure can still be read and exported, and nothing is deleted.',
  },
  {
    date: '2026-11-19',
    area: 'iPhone app',
    title: 'Passkeys in the iPhone app',
    body: 'A passkey made for your account now signs you in inside the iPhone app as it does in a browser. The iPhone app is in TestFlight.',
  },
  {
    date: '2026-11-15',
    area: 'iPhone app',
    title: 'Notifications for low balances and budgets',
    body: 'Set a line for an account and your phone is told when the balance goes past it, once per crossing. A budget can do the same when it reaches its alert level. The iPhone app is in TestFlight.',
  },
  {
    date: '2026-11-15',
    area: 'App',
    title: 'Tags open their transactions, and suggestions take “Not these”',
    body: 'Clicking a tag shows the transactions that carry it. A suggested group of transactions can be turned down as a whole with “Not these”. Wide reports use the width of the window.',
  },
  {
    date: '2026-11-14',
    area: 'App',
    title: 'Negatives in red',
    body: 'One tick box, beside “Hide decimals”, for the whole app: plain figures below zero are drawn in red. Figures that already carry a colour with a meaning, such as gains and losses, keep theirs.',
  },
  {
    date: '2026-11-14',
    area: 'Budgets',
    title: 'The transactions behind a budget’s “Spent”',
    body: 'Click the Spent line on a budget card and the transactions that make it up open, for whichever reading the card is showing.',
  },
  {
    date: '2026-11-14',
    area: 'Bank feeds',
    title: 'Re-read a bank from a day you choose',
    body: 'If a feed has left a gap, a bank can be read again from any day, as far back as the bank will serve. It says what it found.',
  },
  {
    date: '2026-11-11',
    area: 'iPhone app',
    title: 'Budget widgets for the home screen and the lock screen',
    body: 'Key Budgets on the home screen, and one budget of your choosing as a ring on the lock screen. They can say what is used or what is left, and can be switched off on every phone from anywhere. A lock-screen widget shows percentages only, never an amount. The iPhone app is in TestFlight.',
  },
  {
    date: '2026-11-11',
    area: 'Budgets',
    title: 'A long budget read by its months',
    body: 'A yearly budget can be read as so far this year, as this month’s share, or whole. One setting, on the Budget page and the Dashboard’s Key Budgets, and budget alerts measure by the same reading.',
  },
  {
    date: '2026-11-10',
    area: 'Bank feeds',
    title: 'What the bank says is pending on a card',
    body: 'When a bank reports card transactions that have not yet posted, they are shown, faded, under the register and under the reconcile list. That is usually what explains a difference between the bank’s balance and the posted transactions.',
  },
  {
    date: '2026-11-07',
    area: 'Budgets',
    title: 'Budgets that keep their own time',
    body: 'A budget is an allowance for a cycle that starts on its own start date, and its card says which days, how far through and the pace. It can repeat every so many weeks or months, end on a date, or run once. What is left over can roll forward, or go to another budget. Past periods are kept on the card, and a bill paid in one go reads “not yet paid” and never “behind”.',
  },
  {
    date: '2026-11-07',
    area: 'App',
    title: 'Key Budgets on the Dashboard',
    body: 'The Dashboard’s budget card has a cog, like the key accounts beside it: choose which budgets it shows.',
  },
  {
    date: '2026-10-23',
    area: 'Reckley',
    title: 'A privacy policy and terms that say what Reckley does',
    body: 'Both were written against the code and say what is stored, where, and what you can ask for.',
    link: { to: '/privacy', label: 'Privacy' },
  },
  {
    date: '2026-10-22',
    area: 'Claude',
    title: 'Claude, connected to your ledger',
    body: 'A Pro account can connect Claude to its ledger. Ask about your money in plain words: balances, spending by category or payee, budgets, net worth over time. It can also file transactions for you, and what it files is a suggestion until you confirm it.',
  },
  {
    date: '2026-10-22',
    area: 'App',
    title: 'Budget Status on the Dashboard, over each budget’s own period',
    body: 'The Dashboard’s Budget Status shows the same figure as the Budget page, names the period it covers, and opens the transactions behind it. “Last 12 months” means twelve whole calendar months; “Rolling 12 months” is the other one.',
  },
  {
    date: '2026-10-13',
    area: 'Reckley',
    title: 'WealthTracker is now Reckley',
    body: 'A new name and a new mark, at reckley.co.uk. Your ledger, your sign-in and your backups carried over; backups made under the old name still restore.',
  },
  {
    date: '2026-10-01',
    area: 'App',
    title: 'A review round that moves on by itself',
    body: 'Working through transactions to review, Save and Confirm now move to the next one. A suggested category stays readable while you decide, and Reconcile waits at the end.',
  },
  {
    date: '2026-09-11',
    area: 'Bank feeds',
    title: 'A bank feed that refreshes while you are away',
    body: 'A connected bank can be set to refresh by itself every hour, so new transactions are waiting for review when you open the app.',
  },
];
