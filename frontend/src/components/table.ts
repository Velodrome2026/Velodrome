import type { ReactNode } from 'react'

// Column definition and sorting for DataTable, kept apart from the component.

export type SortValue = string | number | Date | null | undefined

export type Column<T> = {
  key: string
  header: string
  /** The value used for sorting (and shown, when there is no render). */
  value: (row: T) => SortValue
  /** Custom cell content. Defaults to the value as text. */
  render?: (row: T) => ReactNode
  /** Numbers: right-aligned, same-width digits. */
  numeric?: boolean
  sortable?: boolean
  /** CSS width, e.g. "120px" or "20%". */
  width?: string
  /** Unit shown in the header after the name, e.g. "W" gives "Avg power (W)". */
  unit?: string
}

export type SortState = { key: string; direction: 'asc' | 'desc' }

export const isMissing = (v: SortValue) => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v))

function compare(a: SortValue, b: SortValue): number {
  if (a instanceof Date) a = a.getTime()
  if (b instanceof Date) b = b.getTime()
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' })
}

/** Sort rows by a column. Missing values always go last, whatever the direction. */
export function sortRows<T>(rows: T[], column: Column<T>, direction: 'asc' | 'desc'): T[] {
  const sign = direction === 'asc' ? 1 : -1
  return [...rows].sort((ra, rb) => {
    const a = column.value(ra)
    const b = column.value(rb)
    if (isMissing(a) && isMissing(b)) return 0
    if (isMissing(a)) return 1
    if (isMissing(b)) return -1
    return sign * compare(a, b)
  })
}
