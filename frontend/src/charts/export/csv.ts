import { datesText, type Cell, type Heading, type Table } from './table'

/** Dates are YYYY-MM-DD, which every program reads the same way. Numbers are not rounded. */
export function toCsv({ title, subtitle, dates }: Heading, { columns, rows }: Table): Blob {
  const lines: Cell[][] = [[title], [subtitle], [`Dates: ${datesText(dates)}`], [], columns, ...rows]
  const csv = lines.map((line) => line.map(csvCell).join(',')).join('\r\n')
  return new Blob(['\uFEFF', csv, '\r\n'], { type: 'text/csv' }) // without the first mark, Excel misreads accents
}

function csvCell(cell: Cell): string {
  if (cell === null) return ''
  if (typeof cell === 'number') return String(cell)
  if (typeof cell === 'object') return cell.day
  // Excel would run text that starts like a formula.
  const text = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
