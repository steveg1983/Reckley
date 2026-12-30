/** The lists a custom report can be narrowed by, as the picker draws them. */
import type { Account, Category } from '../../types';
import { groupAccountsClosedLast } from '../../utils/accountGrouping';
import { compareText } from '../../utils/localeFormat';

export interface FilterChoice {
  id: string;
  label: string;
  /** How far under its group it sits. */
  depth: number;
  /** Choosing this one's parent chooses it too. */
  parentId?: string;
}

export interface FilterGroup {
  title: string;
  choices: FilterChoice[];
}

export const accountChoices = (accounts: Account[]): FilterGroup[] =>
  groupAccountsClosedLast(accounts).map(section => ({
    title: section.title,
    choices: section.accounts.map(account => ({ id: account.id, label: account.name, depth: 0 }))
  }));

/**
 * The category tree, a group for each kind (Income, Expenses, Transfers), each
 * opening with a choice for the whole of it. A category switched off is left out
 * unless the report already uses it, so that it can be taken off.
 */
export function categoryChoices(categories: Category[], chosen: readonly string[]): FilterGroup[] {
  const listed = categories.filter(category => category.isActive !== false || chosen.includes(category.id));
  const known = new Set(listed.map(category => category.id));
  const parentOf = (category: Category): string | null =>
    category.parentId && known.has(category.parentId) ? category.parentId : null;
  const inOrder = (list: Category[]): Category[] => [...list].sort((a, b) => compareText(a.name, b.name));

  const placed = new Set<string>();
  const beneath = (parentId: string, depth: number): FilterChoice[] =>
    inOrder(listed.filter(category => parentOf(category) === parentId)).flatMap(category => {
      if (placed.has(category.id)) return [];
      placed.add(category.id);
      return [{ id: category.id, label: category.name, depth, parentId }, ...beneath(category.id, depth + 1)];
    });

  const groups = listed.filter(category => category.level === 'type').map((kind): FilterGroup => {
    placed.add(kind.id);
    return {
      title: kind.name,
      choices: [{ id: kind.id, label: `All ${kind.name}`, depth: 0 }, ...beneath(kind.id, 0)]
    };
  });

  const loose = inOrder(listed.filter(category => !placed.has(category.id) && parentOf(category) === null))
    .flatMap(category => {
      placed.add(category.id);
      return [{ id: category.id, label: category.name, depth: 0 }, ...beneath(category.id, 1)];
    });
  return loose.length > 0 ? [...groups, { title: 'Other', choices: loose }] : groups;
}

export const tagChoices = (tags: ReadonlyArray<{ name: string }>): FilterGroup[] => [{
  title: 'Tags',
  choices: [...tags].sort((a, b) => compareText(a.name, b.name)).map(tag => ({ id: tag.name, label: tag.name, depth: 0 }))
}];
