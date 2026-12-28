import { describe, expect, it } from 'vitest';
import { listTags, parseTagDefinitions, replaceTag, UNCHOSEN_TAG_COLOUR, withTag } from '../tagDefinitions';

const NOW = new Date('2026-12-28T10:00:00.000Z');
const LATER = new Date('2026-12-29T10:00:00.000Z');

describe('tag definitions', () => {
  it('survive being written and read back', () => {
    const made = withTag([], 'Holiday', { name: 'Holiday', color: '#EF4444', description: 'Trips' }, NOW);
    expect(parseTagDefinitions(JSON.stringify(made))).toEqual(made);
  });

  it('a rename replaces the old name and keeps the day it was made', () => {
    const made = withTag([], 'Holiday', { name: 'Holiday', color: '#EF4444' }, NOW);
    const renamed = withTag(made, 'Holiday', { name: 'Trips', color: '#EF4444' }, LATER);
    expect(renamed).toEqual([{ id: 'Trips', name: 'Trips', color: '#EF4444', createdAt: NOW, updatedAt: LATER }]);
  });

  it('what cannot be read is left out, and never throws', () => {
    expect(parseTagDefinitions(null)).toEqual([]);
    expect(parseTagDefinitions('not json')).toEqual([]);
    expect(parseTagDefinitions('{"a":1}')).toEqual([]);
    expect(parseTagDefinitions('[null, 4, {"name":" "}, {"name":"Kept","color":7}]').map(tag => [tag.name, tag.color]))
      .toEqual([['Kept', undefined]]);
  });

  it('the list is the defined tags and every one in use, by name', () => {
    const made = withTag([], 'Work', { name: 'Work', color: '#EF4444' }, NOW);
    const listed = listTags(made, [{ tags: ['Work', 'Bills'] }, {}, { tags: ['Bills'] }]);
    expect(listed.map(tag => [tag.id, tag.color])).toEqual([['Bills', UNCHOSEN_TAG_COLOUR], ['Work', '#EF4444']]);
  });

  it('replaces a tag in place, never twice, or takes it off', () => {
    expect(replaceTag(['a', 'b', 'c'], 'b', 'z')).toEqual(['a', 'z', 'c']);
    expect(replaceTag(['a', 'b'], 'b', 'a')).toEqual(['a']);
    expect(replaceTag(['a', 'b'], 'b', null)).toEqual(['a']);
  });
});
