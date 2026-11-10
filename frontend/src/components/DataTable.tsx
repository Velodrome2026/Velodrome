import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isMissing, sortRows, type Column, type SortState, type SortValue } from './table'
import styles from './DataTable.module.css'

type Props<T> = {
  columns: Column<T>[]
  rows: T[]
  getRowKey: (row: T) => string | number
  /** Read by screen readers; describes the table. */
  caption: string
  initialSort?: SortState
  /** Shown in place of rows when there are none. */
  empty?: ReactNode
  /** Scroll inside the table above this height; the header stays visible. */
  maxHeight?: string
}

/** A sortable table for lists of rides, riders, results. Click a header to sort; again to reverse. */
export function DataTable<T>({ columns, rows, getRowKey, caption, initialSort, empty, maxHeight }: Props<T>) {
  const [sort, setSort] = useState<SortState | undefined>(initialSort)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  // Does the table fit its container? Then it needs no scroll box of its own and its header can
  // stay pinned under the page's top bar. If not, it scrolls sideways with shadows at the edges.
  const [fits, setFits] = useState(true)

  useEffect(() => {
    const scroller = scrollerRef.current
    const table = tableRef.current
    if (!scroller || !table || maxHeight || typeof ResizeObserver === 'undefined') return
    const check = () => setFits(table.scrollWidth <= scroller.clientWidth + 1)
    const observer = new ResizeObserver(check)
    observer.observe(scroller)
    observer.observe(table)
    check()
    return () => observer.disconnect()
  }, [maxHeight])

  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.key === sort.key)
    return column && sort ? sortRows(rows, column, sort.direction) : rows
  }, [rows, columns, sort])

  function toggle(column: Column<T>) {
    setSort((current) => {
      // A new column starts with the most useful order: biggest numbers first, text A to Z.
      if (current?.key !== column.key) return { key: column.key, direction: column.numeric ? 'desc' : 'asc' }
      return { key: column.key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
    })
  }

  return (
    <div
      ref={scrollerRef}
      className={styles.scroller}
      style={maxHeight ? { maxHeight } : undefined}
      tabIndex={maxHeight ? 0 : undefined}
      role={maxHeight ? 'region' : undefined}
      data-contained={maxHeight ? true : undefined}
      data-fits={!maxHeight && fits ? true : undefined}
      aria-label={maxHeight ? caption : undefined}
    >
      <table ref={tableRef} className={styles.table}>
        <caption className="visually-hidden">{caption}</caption>
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={c.width ? { width: c.width } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => {
              const direction = sort?.key === column.key ? sort.direction : undefined
              const ariaSort = direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : 'none'
              const label = column.unit ? `${column.header} (${column.unit})` : column.header
              const sortable = column.sortable !== false
              return (
                <th key={column.key} scope="col" aria-sort={sortable ? ariaSort : undefined} data-numeric={column.numeric || undefined}>
                  {sortable ? (
                    <button
                      type="button"
                      className={styles.sortButton}
                      onClick={() => toggle(column)}
                      data-active={direction ? true : undefined}
                    >
                      <span>{label}</span>
                      <SortIcon state={direction} />
                    </button>
                  ) : (
                    label
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className={styles.emptyCell}>
                {empty ?? 'Nothing to show.'}
              </td>
            </tr>
          ) : (
            sorted.map((row) => (
              <tr key={getRowKey(row)}>
                {columns.map((column) => (
                  <td key={column.key} data-numeric={column.numeric || undefined} className={column.numeric ? 'num' : undefined}>
                    {column.render ? column.render(row) : formatCell(column.value(row))}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

function formatCell(value: SortValue): ReactNode {
  if (isMissing(value)) return <span className={styles.missing}>–</span>
  if (value instanceof Date) return value.toLocaleDateString('en-GB')
  if (typeof value === 'number') return value.toLocaleString('en-GB')
  return String(value)
}

function SortIcon({ state }: { state?: 'asc' | 'desc' }) {
  return (
    <svg className={styles.sortIcon} data-state={state} width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
      <path className={styles.up} d="M5 1 8.5 5h-7z" />
      <path className={styles.down} d="M5 11 1.5 7h7z" />
    </svg>
  )
}
