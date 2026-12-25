import type { DateRange, Granularity } from '../api'

/** The team's first season: there is no data before it. */
export const FIRST_DAY = '2015-01-01'

export const MAX_WEEKS = 12

/** What the user chose. Weeks back have no fixed days: they follow the season and today (`rangeOf`). */
export type DateChoice = { weeks: number } | DateRange

/** The local day as YYYY-MM-DD. Not toISOString(), which gives the UTC day. */
export function isoDay(date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export const tomorrow = (today = new Date()) =>
  isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))

/** From the same weekday `weeks` weeks before the last day, until that day. */
export function lastWeeks(weeks: number, lastDay = new Date()): DateRange {
  const start = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() - weeks * 7)
  return { start: isoDay(start), end: isoDay(lastDay) }
}

export const isPastSeason = (season: number, today = new Date()) => season < today.getFullYear()

/** "2026-12-09" as "09/12/2026", the format of every date in the app. */
export const formatDay = (day: string) => day.split('-').reverse().join('/')

/** "2026-12-09T08:51:30" as "08:51". Times have no timezone: they are local to the rider, so never convert them. */
export const formatTime = (time: string) => time.slice(11, 16)

/** "2026-12-09T08:51:30" as "09/12/2026 08:51". */
export const formatDayTime = (time: string) => `${formatDay(time.slice(0, 10))} ${formatTime(time)}`

/** "9/12/2026" as "2026-12-09". null: not a real day. */
export function parseDay(text: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim())
  if (!match) return null
  const [, day, month, year] = match
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  return isDay(iso) ? iso : null
}

/** Weeks back end on the last day of the season, or today when the season isn't over. Chosen days stay as they are. */
export function rangeOf(choice: DateChoice, season?: number, today = new Date()): DateRange {
  if (!('weeks' in choice)) return choice
  const isOver = season !== undefined && isPastSeason(season, today)
  return lastWeeks(choice.weeks, isOver ? new Date(season, 11, 31) : today)
}

/**
 * The same days and months in the year of another season; the end decides the year of a range across New Year.
 * It never ends after today. When all its days are still to come, it is the last weeks instead.
 */
export function moveToSeason(range: DateRange, season: number, today = new Date()): DateRange {
  const years = season - Number(range.end.slice(0, 4))
  if (years === 0) return range
  const start = addYears(range.start, years)
  const end = addYears(range.end, years)
  const lastDay = isoDay(today)
  if (start > lastDay) return rangeOf({ weeks: MAX_WEEKS }, season, today)
  return { start: start < FIRST_DAY ? FIRST_DAY : start, end: end > lastDay ? lastDay : end }
}

/** The same day of another month, or that month's last day when it is shorter: 31 May minus a month is 30 April. */
function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number)
  const lastDay = new Date(year, month + months, 0).getDate()
  return isoDay(new Date(year, month - 1 + months, Math.min(date, lastDay)))
}

const addYears = (day: string, years: number) => addMonths(day, 12 * years)

/** A range this far back. A year back is the same dates one year earlier; 29 February becomes the 28th. */
export function earlierRange({ start, end }: DateRange, amount: number, unit: Exclude<Granularity, 'range'>): DateRange {
  const move = {
    day: (day: string) => addDays(day, -amount),
    week: (day: string) => addDays(day, -7 * amount),
    month: (day: string) => addMonths(day, -amount),
    year: (day: string) => addYears(day, -amount),
  }[unit]
  return { start: move(start), end: move(end) }
}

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

/**
 * A period's label under a chart. `periods` are first days, oldest first. When their days cross New Year, every
 * label has its year, on a second line.
 */
export function axisLabel(day: string, granularity: Granularity, periods: string[]): string {
  const [year, month, date] = day.split('-')
  if (granularity === 'year') return year
  if (granularity === 'month') return `${month}/${year}`
  const last = periods[periods.length - 1]
  const lastDay = granularity === 'week' ? addDays(last, 6) : last
  const crossesNewYear = periods[0].slice(0, 4) !== lastDay.slice(0, 4)
  return crossesNewYear ? `${date}/${month}\n${year}` : `${date}/${month}`
}

export function addDays(day: string, count: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return isoDay(new Date(year, month - 1, date + count))
}

/** A period in full: "10/11/2026", "09/11/2026 · week", "11/2026", "2026". */
export function periodName(day: string, granularity: Granularity): string {
  if (granularity === 'week') return `${formatDay(day)} · week`
  if (granularity === 'month' || granularity === 'year') return axisLabel(day, granularity, [day])
  return formatDay(day)
}
