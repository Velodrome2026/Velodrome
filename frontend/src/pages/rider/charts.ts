import type { Week } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatDate, formatNumber } from '../../lib/format'

export type VolumeMeasure = 'hours' | 'tss' | 'distance_km'

export const MEASURES: Record<VolumeMeasure, { label: string; unit: string; decimals: number }> = {
  hours: { label: 'Hours', unit: 'h', decimals: 1 },
  tss: { label: 'TSS', unit: '', decimals: 0 },
  distance_km: { label: 'Distance', unit: 'km', decimals: 0 },
}

function row(label: string, value: string) {
  return (
    `<div style="display:flex;gap:12px;justify-content:space-between;min-width:140px">` +
    `<span>${label}</span><strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
  )
}

/** One bar per week of the season. Weeks without rides are drawn as gaps (zero), not skipped. */
export function weeklyVolumeOption(weeks: Week[], measure: VolumeMeasure, t: ChartTokens): ChartOption {
  const m = MEASURES[measure]
  const withUnit = (v: number, decimals: number, unit: string) => `${formatNumber(v, decimals)}${unit ? ` ${unit}` : ''}`
  return {
    grid: { top: 12, bottom: 4 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.band } },
      formatter: (params: { dataIndex: number }[]) => {
        const w = weeks[params[0].dataIndex]
        return (
          `<div style="margin-bottom:6px;font-weight:600">Week of ${formatDate(w.start)}</div>` +
          row('Rides', formatNumber(w.rides)) +
          row('Hours', withUnit(w.hours, 1, 'h')) +
          row('TSS', formatNumber(w.tss)) +
          row('Distance', withUnit(w.distance_km, 0, 'km'))
        )
      },
    },
    xAxis: {
      type: 'category',
      data: weeks.map((w) => w.start),
      axisLabel: {
        hideOverlap: true, // narrow screens drop labels that would collide
        // One label per month: the first week that starts in it.
        interval: (i: number) => i === 0 || weeks[i].start.slice(5, 7) !== weeks[i - 1].start.slice(5, 7),
        formatter: (v: string) => new Date(v).toLocaleDateString('en-GB', { month: 'short' }),
      },
    },
    yAxis: { type: 'value', splitNumber: 4, axisLabel: { formatter: (v: number) => formatNumber(v) } },
    series: [
      {
        type: 'bar',
        name: m.label,
        barWidth: '62%',
        data: weeks.map((w) => +w[measure].toFixed(m.decimals)),
        itemStyle: { color: t.neutral },
        emphasis: { itemStyle: { color: t.accent } },
      },
    ],
  }
}

/** One sentence for screen readers. */
export function volumeSummary(weeks: Week[], measure: VolumeMeasure): string {
  const m = MEASURES[measure]
  const active = weeks.filter((w) => w.rides > 0)
  if (!active.length) return 'No rides this season.'
  const top = active.reduce((a, b) => (b[measure] > a[measure] ? b : a))
  const avg = active.reduce((sum, w) => sum + w[measure], 0) / active.length
  const unit = m.unit ? ` ${m.unit}` : ''
  return (
    `${m.label} per week: ${active.length} weeks with rides, average ${formatNumber(avg, m.decimals)}${unit}, ` +
    `highest ${formatNumber(top[measure], m.decimals)}${unit} in the week of ${formatDate(top.start)}.`
  )
}
