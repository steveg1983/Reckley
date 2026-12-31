/** What both bank screens say when a sync did not happen: the consequence, then the remedy. */
export interface BankNotice {
  title: string;
  body: string;
}

export const SYNC_NOT_STARTED: BankNotice = {
  title: 'The sync did not run',
  body: 'Nothing was brought in, so this account may be behind. Nothing has been lost. Try again.'
};

export const FIRST_SYNC_FAILED: BankNotice = {
  title: 'Your accounts are linked, but their transactions did not all come through',
  body: 'Some or all of them may be missing. Press Sync beside the bank to try again.'
};
