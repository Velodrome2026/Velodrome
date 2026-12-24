import type { DateRange } from '../api'

/** The team's first season: there is no data before it. */
export const FIRST_DAY = '2015-01-01'

export const MAX_WEEKS = 12

/** What the user chose. Weeks back always end today, also when the page is opened again on another day. */
export type DateChoice = { weeks: number } | DateRange

/** The local day as YYYY-MM-DD. Not toISOString(), which gives the UTC day. */
export function isoDay(date = new Date()): string {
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

/** "9/12/2026" as "2026-12-09". null: not a real day. */
export function parseDay(text: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim())
  if (!match) return null
  const [, day, month, year] = match
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  return isDay(iso) ? iso : null
}

export const rangeOf = (choice: DateChoice): DateRange => ('weeks' in choice ? lastWeeks(choice.weeks) : choice)

/** Checks a choice that was read from the browser's storage. */
export function isDateChoice(value: unknown): value is DateChoice {
  if (typeof value !== 'object' || value === null) return false
  if ('weeks' in value) {
    const { weeks } = value
    return typeof weeks === 'number' && Number.isInteger(weeks) && weeks >= 1 && weeks <= MAX_WEEKS
  }
  return 'start' in value && 'end' in value && isDay(value.start) && isDay(value.end) && value.start <= value.end
}

/** Date rolls 31 February over to March, so a real day is one that comes back unchanged. */
function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  return isoDay(new Date(year, month - 1, day)) === value
}
