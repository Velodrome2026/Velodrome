// Number and date formatting used across the app. One place, so every screen writes numbers the
// same way: thousands separators, a real minus sign (−, not -), and a fixed number of decimals.

const MINUS = '−'

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  const text = Math.abs(value).toLocaleString('en-GB', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  // Don't show "−0" after rounding.
  const isZero = Number(Math.abs(value).toFixed(decimals)) === 0
  return value < 0 && !isZero ? `${MINUS}${text}` : text
}

/** A change, always with its sign: "+4", "−11", "0". */
export function formatSigned(value: number, decimals = 0): string {
  const text = formatNumber(value, decimals)
  return value > 0 && text !== formatNumber(0, decimals) ? `+${text}` : text
}

/** "2:35:10" from hours (TrainingPeaks stores ride time in hours). */
export function formatDuration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || Number.isNaN(hours)) return '–'
  const totalSeconds = Math.round(hours * 3600)
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** "12 Mar 2024". */
/** An ISO day ("2023-03-01") as a local date, so it never shifts a day with the time zone. */
function localDay(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '–'
  // A bare day is read as a local day (new Date("2023-03-01") is UTC midnight: the day before, west of UTC).
  const date = typeof value !== 'string' ? value : /^\d{4}-\d{2}-\d{2}$/.test(value) ? localDay(value) : new Date(value)
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * A span of whole days, both included, from ISO days: "3 Feb 2023", "3–17 Feb 2023",
 * "28 Feb – 3 Mar 2023", "20 Dec 2022 – 5 Jan 2023".
 */
export function formatDateRange(start: string, end: string): string {
  const a = localDay(start)
  const b = localDay(end)
  const day = (d: Date) => String(d.getDate())
  const month = (d: Date) => d.toLocaleDateString('en-GB', { month: 'short' })
  const full = (d: Date) => `${day(d)} ${month(d)} ${d.getFullYear()}`
  if (start === end) return full(a)
  if (a.getFullYear() !== b.getFullYear()) return `${full(a)} – ${full(b)}`
  if (a.getMonth() !== b.getMonth()) return `${day(a)} ${month(a)} – ${full(b)}`
  return `${day(a)}–${full(b)}`
}

/** "1 week", "3 weeks" (numbers formatted as everywhere else). */
export const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`

const ORDINAL_RULES = new Intl.PluralRules('en-GB', { type: 'ordinal' })
const ORDINAL_SUFFIX: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' }

/** A place: "1st", "2nd", "3rd", "4th", "11th", "21st", "1,001st". */
export function formatOrdinal(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isInteger(n)) return '–'
  return `${formatNumber(n)}${ORDINAL_SUFFIX[ORDINAL_RULES.select(n)] ?? 'th'}`
}

/** Text typed into the team forms goes into chart tooltips (HTML): never as markup. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Seconds behind as "+0:12", "+1:02:03"; 0 as "s.t." (same time). */
export function formatGap(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '–'
  if (seconds === 0) return 's.t.'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `+${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}
