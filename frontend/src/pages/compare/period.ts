import { formatDateRange } from '../../lib/format'

/**
 * The time window on the Compare page: the whole season, one month, or chosen dates inside the
 * season (the roster is per season, so a window never crosses New Year). Kept in the address:
 * nothing for the season, `?period=month&month=3`, or `?period=dates&from=2023-02-03&to=2023-02-17`.
 */
export type PeriodMode = 'season' | 'month' | 'dates'

/** Both days are ISO dates ("2023-03-01") and both are included. */
export type Window = { mode: PeriodMode; from: string; to: string }

export const PERIOD_MODES: { value: PeriodMode; label: string }[] = [
  { value: 'season', label: 'Whole season' },
  { value: 'month', label: 'Month' },
  { value: 'dates', label: 'Dates' },
]

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** "January" … "December", 1-based. */
export const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1),
  label: new Date(2000, i, 1).toLocaleDateString('en-GB', { month: 'long' }),
}))

export const seasonWindow = (season: number): Window => ({ mode: 'season', from: iso(season, 1, 1), to: iso(season, 12, 31) })

export function monthWindow(season: number, month: number): Window {
  const last = new Date(season, month, 0).getDate() // day 0 of the next month = the last day of this one
  return { mode: 'month', from: iso(season, month, 1), to: iso(season, month, last) }
}

/** A real day of `season` ("2023-02-30" is not). */
function isDayOf(value: string | null, season: number): value is string {
  if (!value || !ISO_DAY.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return y === season && date.getMonth() === m - 1 && date.getDate() === d
}

/** The window in the address; anything unusable falls back to the whole season. */
export function readWindow(params: URLSearchParams, season: number): Window {
  const mode = params.get('period')
  if (mode === 'month') {
    const month = Number(params.get('month'))
    if (Number.isInteger(month) && month >= 1 && month <= 12) return monthWindow(season, month)
  }
  if (mode === 'dates') {
    const from = params.get('from')
    const to = params.get('to')
    if (isDayOf(from, season) && isDayOf(to, season) && from <= to) return { mode: 'dates', from, to }
  }
  return seasonWindow(season)
}

/** The month (1–12) a window starts in. */
export const monthOf = (w: Window) => Number(w.from.slice(5, 7))

/** The address parameters for a window (null removes one; the season is the default, so it has none). */
export function windowParams(w: Window): Record<string, string | null> {
  if (w.mode === 'season') return { period: null, month: null, from: null, to: null }
  if (w.mode === 'month') return { period: 'month', month: String(monthOf(w)), from: null, to: null }
  return { period: 'dates', month: null, from: w.from, to: w.to }
}

/** The window the API is asked for: none when it covers the whole season (so Dates on 1 Jan – 31 Dec reuses it). */
export function apiWindow(w: Window): { from: string; to: string } | null {
  const whole = seasonWindow(Number(w.from.slice(0, 4)))
  return w.from === whole.from && w.to === whole.to ? null : { from: w.from, to: w.to }
}

/**
 * The words for a span of days, as the page writes them: "2023" (the whole season), "March 2023"
 * (a whole month), else "3–17 Feb 2023".
 */
export function periodLabel(start: string, end: string): string {
  const year = Number(start.slice(0, 4))
  const s = seasonWindow(year)
  if (start === s.from && end === s.to) return String(year)
  const month = Number(start.slice(5, 7))
  const m = monthWindow(year, month)
  if (start === m.from && end === m.to) return `${MONTHS[month - 1].label} ${year}`
  return formatDateRange(start, end)
}
