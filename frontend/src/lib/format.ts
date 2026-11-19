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

/** A 0-1 share as "84%". */
export function formatPercent(share: number | null | undefined, decimals = 0): string {
  if (share === null || share === undefined || Number.isNaN(share)) return '–'
  return `${formatNumber(share * 100, decimals)}%`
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

/**
 * "12 Mar 2024". A date-only string ("2024-03-12") is read as that calendar day: `new Date()` would
 * read it as UTC midnight, which is the day before west of Greenwich.
 */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '–'
  const day = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null
  const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : typeof value === 'string' ? new Date(value) : value
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** "1 week", "3 weeks" (numbers formatted as everywhere else). */
export const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`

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
