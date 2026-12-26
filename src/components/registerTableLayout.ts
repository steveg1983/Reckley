/**
 * How a holding's register is laid out, shared by its two tables
 * (SecurityRegisterTable, and HoldingRegisterModal's for a holding with no
 * recorded trades).
 *
 * SIX COLUMNS DO NOT FIT A PHONE, and the one pushed off the edge was the
 * Value (26 Dec 2026). Below `md` each row is two by two instead: the date
 * over the event on the left, the amount over the value on the right, and the
 * heading row is laid out the same way so it still names each figure. The
 * units and price, which have no column there, are said under the event.
 */
export const REGISTER_LAYOUT = {
  table: 'block md:table w-full text-sm',
  section: 'block md:table-row-group',
  head: 'block md:table-header-group',
  row: 'grid items-baseline grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2 md:table-row md:py-0',
  date: 'col-start-1 row-start-1 md:py-2 md:pr-3',
  event: 'col-start-1 row-start-2 md:py-2 md:px-3',
  wideOnly: 'hidden md:table-cell py-2 px-3 text-right',
  amount: 'col-start-2 row-start-1 md:py-2 md:px-3 text-right',
  value: 'col-start-2 row-start-2 md:py-2 md:pl-3 text-right'
} as const;
