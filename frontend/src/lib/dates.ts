import type { DateRange } from '../api'

/** The local day as YYYY-MM-DD. Not toISOString(), which gives the UTC day. */
function isoDay(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** From the same weekday `weeks` weeks ago until today. */
export function lastWeeks(weeks: number, today = new Date()): DateRange {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - weeks * 7)
  return { start: isoDay(start), end: isoDay(today) }
}

/** "2026-12-09" as "09/12/2026", the format of every date in the app. */
export const formatDay = (day: string) => day.split('-').reverse().join('/')
