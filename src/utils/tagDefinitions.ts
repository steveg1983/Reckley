import { compareText } from './localeFormat';
import type { Tag } from '../types/app-state';
import type { Transaction } from '../types';

/**
 * What a person has said about their tags: the ones they made, with a colour
 * and a description. Kept with the account's settings, so it is in a backup
 * and the same on every device. Until 28 December 2026 it was kept nowhere: a
 * tag made on the Tags page was gone when the page was next loaded.
 *
 * WHICH TRANSACTIONS CARRY A TAG IS NOT HERE. That is on the transactions, by
 * the tag's name exactly as written, and the list of tags is these definitions
 * together with every name in use. So a tag's id is its name.
 */
export const TAGS_KEY = 'tags.defined.v1';

/** Grey, for a tag nobody has chosen a colour for. */
export const UNCHOSEN_TAG_COLOUR = '#6B7280';

export type TagDetails = Pick<Tag, 'name' | 'color' | 'description'>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const day = (value: unknown): Date => {
  const parsed = new Date(typeof value === 'string' ? value : 0);
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
};

/** Anything that cannot be read costs that one tag its colour, never the page. */
export function parseTagDefinitions(raw: string | null): Tag[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const byName = new Map<string, Tag>();
  for (const entry of parsed) {
    if (!isRecord(entry)) continue;
    const name = text(entry.name)?.trim();
    if (!name) continue;
    byName.set(name, {
      id: name,
      name,
      color: text(entry.color),
      description: text(entry.description),
      createdAt: day(entry.createdAt),
      updatedAt: day(entry.updatedAt)
    });
  }
  return [...byName.values()];
}

/** The definitions with this tag among them, replacing the one called `id`. */
export function withTag(definitions: readonly Tag[], id: string, details: TagDetails, now: Date): Tag[] {
  const existing = definitions.find(tag => tag.id === id);
  const next: Tag = {
    ...details,
    id: details.name,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  return [...definitions.filter(tag => tag.id !== id && tag.id !== next.id), next];
}

/** Every tag there is: the defined ones, and any name a transaction carries. */
export function listTags(definitions: readonly Tag[], transactions: readonly Pick<Transaction, 'tags'>[]): Tag[] {
  const byName = new Map(definitions.map(tag => [tag.name, tag]));
  for (const transaction of transactions) {
    for (const name of transaction.tags ?? []) {
      if (byName.has(name)) continue;
      byName.set(name, {
        id: name,
        name,
        color: UNCHOSEN_TAG_COLOUR,
        createdAt: new Date(0),
        updatedAt: new Date(0)
      });
    }
  }
  return [...byName.values()].sort((a, b) => compareText(a.name, b.name));
}

/** One transaction's tags with `from` renamed, or taken off when `to` is null. */
export function replaceTag(tags: readonly string[], from: string, to: string | null): string[] {
  return [...new Set(tags.flatMap(tag => (tag === from ? (to === null ? [] : [to]) : [tag])))];
}
