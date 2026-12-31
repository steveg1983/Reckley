import React from 'react';
import type { NarrowUntil } from './narrowColumns';

/** How each breakpoint in narrowColumns hides the line the columns replace. */
const LINE_UNTIL: Readonly<Record<NarrowUntil, string>> = {
  md: 'block md:hidden',
  lg: 'block lg:hidden',
};

/** What the hidden columns say, drawn only while they are hidden. */
export function NarrowLine({
  until,
  className = 'text-gray-500 dark:text-gray-400',
  children,
}: {
  until: NarrowUntil;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className={`${LINE_UNTIL[until]} mt-0.5 text-xs font-normal ${className}`}>
      {children}
    </span>
  );
}
