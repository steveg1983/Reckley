import { tellUser } from './askUser';

/** What named a category that has just been joined to another, and could not be changed to follow it. */
export interface LeftBehind {
  /** The import rules in the account could not be read, or a change to one was not saved. */
  importRules: boolean;
  /** The names of the saved reports that were not changed. */
  reports: string[];
}

/** The join itself worked, so this comes after the message that says so. */
export function tellLeftBehind({ importRules, reports }: LeftBehind): void {
  const sentences = [
    importRules
      ? 'Your import rules could not be updated. Open Import Rules and check any that file under the category that has gone.'
      : '',
    reports.length > 0
      ? `These saved reports could not be updated, so choose their categories again: ${reports.join(', ')}.`
      : ''
  ].filter(sentence => sentence !== '');
  if (sentences.length === 0) return;
  tellUser('Something still needs changing', `The categories were joined. ${sentences.join(' ')}`);
}
