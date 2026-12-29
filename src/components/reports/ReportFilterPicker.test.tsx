import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ReportFilterPicker from './ReportFilterPicker';
import { categoryChoices } from './reportFilterChoices';
import type { Category } from '../../types';

const CATEGORIES: Category[] = [
  { id: 'exp', name: 'Expenses', type: 'expense', level: 'type' },
  { id: 'inc', name: 'Income', type: 'income', level: 'type' },
  { id: 'food', name: 'Food', type: 'expense', level: 'sub', parentId: 'exp' },
  { id: 'car', name: 'Car', type: 'expense', level: 'sub', parentId: 'exp' },
  { id: 'food-other', name: 'Other', type: 'expense', level: 'detail', parentId: 'food' },
  { id: 'car-other', name: 'Other', type: 'expense', level: 'detail', parentId: 'car' },
  { id: 'old', name: 'Retired', type: 'expense', level: 'sub', parentId: 'exp', isActive: false },
  { id: 'stray', name: 'Stray', type: 'expense', level: 'detail', parentId: 'gone' },
  ...Array.from({ length: 6 }, (_, i): Category => (
    { id: `pay${i}`, name: `Pay ${i}`, type: 'income', level: 'sub', parentId: 'inc' }
  ))
];

function Picker({ start }: { start: string[] }): React.JSX.Element {
  const [chosen, setChosen] = useState<string[]>(start);
  return (
    <>
      <ReportFilterPicker
        label="Categories" noun={['category', 'categories']} everything="All categories"
        groups={categoryChoices(CATEGORIES, chosen)} chosen={chosen} onChange={setChosen}
      />
      <output>{chosen.join(',')}</output>
    </>
  );
}

const open = (start: string[] = []): void => {
  render(<Picker start={start} />);
  fireEvent.click(screen.getByRole('button', { name: /Categories/ }));
};
const stored = (): string | null => screen.getByRole('status').textContent;

describe('categoryChoices', () => {
  it('puts each category under its own group, in order, and loses none', () => {
    const groups = categoryChoices(CATEGORIES, []);
    expect(groups.map(group => group.title)).toEqual(['Expenses', 'Income', 'Other']);
    expect(groups[0].choices.map(choice => `${choice.depth} ${choice.id}`))
      .toEqual(['0 exp', '0 car', '1 car-other', '0 food', '1 food-other']);
    expect(groups[2].choices.map(choice => choice.id)).toEqual(['stray']);
  });

  it('keeps a switched-off category only while the report uses it', () => {
    const ids = (chosen: string[]): string[] => categoryChoices(CATEGORIES, chosen).flatMap(group => group.choices.map(choice => choice.id));
    expect(ids([])).not.toContain('old');
    expect(ids(['old'])).toContain('old');
  });
});

describe('ReportFilterPicker', () => {
  it('says everything until something is ticked, then what', () => {
    open();
    const trigger = screen.getByRole('button', { name: 'Categories All categories' });
    fireEvent.click(screen.getByLabelText('Food'));
    expect(trigger).toHaveTextContent('Food');
    fireEvent.click(screen.getByLabelText('Car'));
    expect(trigger).toHaveTextContent('2 categories');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(trigger).toHaveTextContent('All categories');
    expect(stored()).toBe('');
  });

  it('ticks what is beneath a group and stores the group alone', () => {
    open(['food-other', 'car-other']);
    fireEvent.click(screen.getByLabelText('Food'));
    expect(stored()).toBe('car-other,food');
    const [, foodOther] = screen.getAllByLabelText('Other');
    expect(foodOther).toBeChecked();
    expect(foodOther).toBeDisabled();
  });

  it('finds a category and shows the group it is in', () => {
    open();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'food' } });
    expect(screen.getByLabelText('Food')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Other')).toHaveLength(1);
    expect(screen.queryByLabelText('Car')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zebra' } });
    expect(screen.getByText('No categories match “zebra”.')).toBeInTheDocument();
  });

  it('closes on Escape', () => {
    open();
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('stays open when Safari gives a pressed box’s focus to the page around it', () => {
    render(<main tabIndex={-1}><Picker start={[]} /></main>);
    fireEvent.click(screen.getByRole('button', { name: /Categories/ }));
    fireEvent.blur(screen.getByRole('searchbox'), { relatedTarget: screen.getByRole('main') });
    fireEvent.click(screen.getByLabelText('Food'));
    expect(stored()).toBe('food');
  });
});
