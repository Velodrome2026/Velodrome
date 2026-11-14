import type { Wellness, WellnessDay } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatDate, formatNumber } from '../../lib/format'

type RowKey = 'hrv' | 'resting_hr' | 'sleep_hours' | 'weight_kg'

export type WellnessRow = { key: RowKey; label: string; unit: string; decimals: number; avg: keyof WellnessDay }

/** HRV is "ms" from most apps, a score from HRV4Training (values around 10). */
export const hrvUnit = (w: Wellness) => ((w.measures.hrv.median ?? 50) < 20 ? 'score' : 'ms')

export function wellnessRows(w: Wellness): WellnessRow[] {
  const all: WellnessRow[] = [
    { key: 'hrv', label: 'HRV', unit: hrvUnit(w), decimals: 0, avg: 'hrv_7d' },
    { key: 'resting_hr', label: 'Resting heart rate', unit: 'bpm', decimals: 0, avg: 'resting_hr_7d' },
    { key: 'sleep_hours', label: 'Sleep', unit: 'h', decimals: 1, avg: 'sleep_hours_7d' },
    { key: 'weight_kg', label: 'Weight', unit: 'kg', decimals: 1, avg: 'weight_kg_7d' },
  ]
  return all.filter((r) => w.measures[r.key].days > 0)
}

const ROW = 70
const GAP = 34
const TOP = 30
const BOTTOM = 30
export const wellnessHeight = (rows: number) => TOP + rows * ROW + (rows - 1) * GAP + BOTTOM

const hm = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')} min`

/**
 * One row per measure on a real date axis, so unmeasured days are gaps, not zeros. Dots are the
 * day's readings; the line is the 7-day average (shown once there are 3 readings in the week).
 */
export function wellnessOption(w: Wellness, rows: WellnessRow[], t: ChartTokens): ChartOption {
  const byDate = new Map(w.days.map((d) => [d.date, d]))
  const start = `${w.season}-01-01`
  const end = `${w.season}-12-31`
  const last = rows.length - 1

  return {
    animation: false,
    grid: rows.map((_, i) => ({ left: 48, right: 16, top: TOP + i * (ROW + GAP), height: ROW })),
    axisPointer: { link: [{ xAxisIndex: 'all' }], lineStyle: { color: t.accent }, label: { show: false } },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { value: [string, number | null] }[]) => {
        const date = params[0]?.value?.[0]
        const d = date ? byDate.get(date.slice(0, 10)) : undefined
        if (!d) return date ? `<div style="font-weight:600">${formatDate(date)}</div><div>No readings</div>` : ''
        const line = (label: string, value: string) =>
          `<div style="display:flex;justify-content:space-between;gap:16px"><span>${label}</span><strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
        let html = `<div style="margin-bottom:6px;font-weight:600">${formatDate(d.date)}</div>`
        for (const r of rows) {
          const v = d[r.key]
          html += line(r.label, v === null ? '–' : r.key === 'sleep_hours' ? hm(v) : `${formatNumber(v, r.decimals)} ${r.unit}`)
        }
        if (d.deep_h !== null || d.light_h !== null || d.rem_h !== null) {
          const part = (v: number | null) => (v === null ? '–' : hm(v))
          html += `<div style="margin-top:4px;color:${t.textMuted}">Deep ${part(d.deep_h)}, light ${part(d.light_h)}, REM ${part(d.rem_h)}${d.awake_h !== null ? `, awake ${part(d.awake_h)}` : ''}</div>`
        }
        if (d.spo2 !== null) html += line('SpO2', `${formatNumber(d.spo2)} %`)
        return html
      },
    },
    xAxis: rows.map((_, i) => ({
      type: 'time',
      gridIndex: i,
      min: start,
      max: end,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: t.borderStrong } },
      axisLabel: {
        show: i === last,
        color: t.axis,
        hideOverlap: true,
        formatter: (v: number) => new Date(v).toLocaleDateString('en-GB', { month: 'short' }),
      },
      splitLine: { show: false },
      minInterval: 28 * 24 * 3600 * 1000,
    })),
    yAxis: rows.map((r, i) => ({
      type: 'value',
      gridIndex: i,
      scale: true,
      splitNumber: 2,
      name: `${r.label} (${r.unit})`,
      nameLocation: 'end',
      nameGap: 8,
      nameTextStyle: { align: 'left', color: t.textMuted, fontSize: 12, fontWeight: 500, padding: [0, 0, 0, -48] },
      axisLabel: { color: t.axis, fontSize: 11, formatter: (v: number) => formatNumber(v, r.key === 'sleep_hours' || r.key === 'weight_kg' ? (Number.isInteger(v) ? 0 : 1) : 0) },
      splitLine: { lineStyle: { color: t.grid } },
    })),
    series: rows.flatMap((r, i) => [
      {
        type: 'scatter',
        name: r.label,
        xAxisIndex: i,
        yAxisIndex: i,
        symbolSize: 4,
        itemStyle: { color: t.neutral, opacity: 0.55 },
        data: w.days.filter((d) => d[r.key] !== null).map((d) => [d.date, d[r.key]]),
        emphasis: { disabled: true },
      },
      {
        type: 'line',
        name: `${r.label}, 7-day average`,
        xAxisIndex: i,
        yAxisIndex: i,
        showSymbol: false,
        connectNulls: false,
        lineStyle: { color: t.text, width: 1.75 },
        itemStyle: { color: t.text },
        data: w.days.map((d) => [d.date, d[r.avg] as number | null]),
        emphasis: { disabled: true },
      },
    ]),
  }
}

export function wellnessSummary(w: Wellness, rows: WellnessRow[]): string {
  const parts = rows.map((r) => {
    const m = w.measures[r.key]
    return `${r.label.toLowerCase()} on ${m.days} days, typically ${formatNumber(m.median, r.decimals)} ${r.unit}`
  })
  return `Wellness in ${w.season}: ${parts.join('; ')}.`
}
