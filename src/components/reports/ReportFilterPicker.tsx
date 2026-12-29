import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDownIcon } from '../icons';
import type { FilterChoice, FilterGroup } from './reportFilterChoices';

/** Beyond this many a list is searched rather than read. */
const SEARCH_FROM = 12;

const INDENT = ['pl-3', 'pl-8', 'pl-12'] as const;

/**
 * One list a custom report can be narrowed by: a tick for each choice behind a
 * button that says what is chosen.
 *
 * Nothing ticked means everything, and says so, so an account opened next month
 * is in a report that was never narrowed. Ticking a group ticks what is beneath
 * it, which is how the report reads it.
 */
export default function ReportFilterPicker({ label, noun, everything, groups, chosen, onChange }: {
  label: string;
  /** One and several of them, for the button: account, accounts. */
  noun: readonly [string, string];
  everything: string;
  groups: FilterGroup[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  const byId = useMemo(
    () => new Map(groups.flatMap(group => group.choices).map(choice => [choice.id, choice])),
    [groups]
  );
  const ancestorsOf = (choice: FilterChoice): string[] => {
    const above: string[] = [];
    let parent = choice.parentId;
    while (parent !== undefined && !above.includes(parent)) {
      above.push(parent);
      parent = byId.get(parent)?.parentId;
    }
    return above;
  };

  const wanted = search.trim().toLowerCase();
  const matches = (choice: FilterChoice): boolean => choice.label.toLowerCase().includes(wanted);
  // A match brings its group and what is beneath it, so it is never out of place.
  const shown = new Set<string>();
  for (const choice of byId.values()) {
    const above = ancestorsOf(choice);
    if (matches(choice)) [choice.id, ...above].forEach(found => shown.add(found));
    else if (above.some(parent => { const found = byId.get(parent); return found !== undefined && matches(found); })) shown.add(choice.id);
  }
  const visible = groups
    .map(group => ({ ...group, choices: group.choices.filter(choice => shown.has(choice.id)) }))
    .filter(group => group.choices.length > 0);

  const summary = chosen.length === 0
    ? everything
    : chosen.length === 1
      ? byId.get(chosen[0])?.label ?? `1 ${noun[0]}`
      : `${chosen.length} ${noun[1]}`;

  const toggle = (choice: FilterChoice): void => {
    if (chosen.includes(choice.id)) {
      onChange(chosen.filter(other => other !== choice.id));
      return;
    }
    // What is beneath it is chosen with it, so those need no tick of their own.
    const kept = chosen.filter(other => {
      const found = byId.get(other);
      return found === undefined || !ancestorsOf(found).includes(choice.id);
    });
    onChange([...kept, choice.id]);
  };

  const close = (): void => {
    setOpen(false);
    setSearch('');
  };

  useEffect(() => {
    if (!open) return;
    const pressedElsewhere = (event: MouseEvent): void => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', pressedElsewhere);
    return () => document.removeEventListener('mousedown', pressedElsewhere);
  }, [open]);

  return (
    <div
      ref={containerRef}
      className="relative min-w-0"
      onKeyDown={event => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        close();
        triggerRef.current?.focus();
      }}
      onBlur={event => {
        const next = event.relatedTarget;
        if (next instanceof Node && !containerRef.current?.contains(next)) close();
      }}
    >
      <span id={`${id}-label`} className="block text-sm text-gray-700 dark:text-gray-300 mb-1">{label}</span>
      <button
        ref={triggerRef}
        id={`${id}-trigger`}
        type="button"
        aria-labelledby={`${id}-label ${id}-trigger`}
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-900 dark:text-white"
      >
        <span className="truncate">{summary}</span>
        <ChevronDownIcon size={16} className={`shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          id={`${id}-panel`}
          role="group"
          aria-labelledby={`${id}-label`}
          className="absolute left-0 z-30 mt-1 w-full sm:min-w-[20rem] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg"
        >
          <div className="p-3 space-y-2 border-b border-gray-100 dark:border-gray-700">
            {byId.size >= SEARCH_FROM && (
              <input
                type="search"
                value={search}
                onChange={event => setSearch(event.target.value)}
                aria-label={`Search ${noun[1]}`}
                placeholder="Search"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg"
              />
            )}
            <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span>{chosen.length === 0 ? `Nothing ticked: ${everything.toLowerCase()}` : 'Only what is ticked'}</span>
              {chosen.length > 0 && (
                <button type="button" onClick={() => onChange([])} className="font-medium text-primary hover:underline">
                  Clear
                </button>
              )}
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {visible.length === 0 && (
              <p className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400">No {noun[1]} match “{search.trim()}”.</p>
            )}
            {visible.map(group => (
              <div key={group.title} role="group" aria-label={group.title}>
                <div className="sticky top-0 z-10 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 border-b border-gray-300 dark:border-gray-500 text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                  {group.title}
                </div>
                {group.choices.map(choice => {
                  const withParent = ancestorsOf(choice).some(parent => chosen.includes(parent));
                  return (
                    <label
                      key={choice.id}
                      className={`flex items-center gap-2 pr-3 py-2 text-sm ${INDENT[Math.min(choice.depth, INDENT.length - 1)]} ${
                        withParent ? 'text-gray-500 dark:text-gray-400' : 'cursor-pointer text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={withParent || chosen.includes(choice.id)}
                        disabled={withParent}
                        onChange={() => toggle(choice)}
                        className="rounded border-gray-300 dark:border-gray-600 text-primary shrink-0"
                      />
                      <span className="min-w-0 truncate">{choice.label}</span>
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
