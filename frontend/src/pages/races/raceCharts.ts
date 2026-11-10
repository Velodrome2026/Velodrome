import type { RaceResult } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { escapeHtml, formatGap } from '../../lib/format'

export const MAX_GC_RIDERS = 6 // one rider colour each; more would need colours people can't tell apart

export type GcLine = { rider: string; riderId: number | null; points: (number | null)[] }

/** Days of a stage race in order, and each rider's GC rank on them (best final GC first). */
type Day = { date: string; stage: string | null; number: number | null }

export function gcLines(results: RaceResult[]): { days: Day[]; lines: GcLine[] } {
  const dayMap = new Map<string, Day>()
  for (const r of results) if (!dayMap.has(r.date)) dayMap.set(r.date, { date: r.date, stage: r.stage, number: r.stage_number })
  const days = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date))
  const byRider = new Map<string, { id: number | null; ranks: Map<string, number> }>()
  for (const r of results) {
    if (!r.gc_rank) continue
    const entry = byRider.get(r.rider_name) ?? { id: r.rider_id, ranks: new Map() }
    entry.ranks.set(r.date, r.gc_rank)
    byRider.set(r.rider_name, entry)
  }
  const lines = [...byRider.entries()]
    .filter(([, v]) => v.ranks.size >= 2)
    .map(([rider, v]) => ({ rider, riderId: v.id, points: days.map((d) => v.ranks.get(d.date) ?? null) }))
    .sort((a, b) => last(a.points) - last(b.points))
    .slice(0, MAX_GC_RIDERS)
  return { days, lines }
}

const last = (points: (number | null)[]) => [...points].reverse().find((p) => p !== null) ?? Infinity

/** GC position after each stage, one line per rider; 1st at the top. */
export function gcOption(results: RaceResult[], t: ChartTokens): ChartOption | null {
  const { days, lines } = gcLines(results)
  if (!lines.length || days.length < 2) return null
  const gaps = new Map(results.map((r) => [`${r.rider_name}|${r.date}`, r.gc_gap_s]))
  return {
    grid: { top: 40, left: 8, right: 16, bottom: 28, containLabel: true },
    // One line that scrolls on narrow screens, so it never covers the plot.
    legend: { type: 'scroll', top: 0, left: 0, right: 0, data: lines.map((l) => l.rider) },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { seriesName: string; value: number | null; dataIndex: number; color: string }[]) => {
        const day = days[params[0]?.dataIndex ?? 0]
        let html = `<div style="margin-bottom:6px;font-weight:600">${escapeHtml(day.stage ?? day.date)}</div>`
        for (const p of params) {
          if (p.value === null || p.value === undefined) continue
          const gap = gaps.get(`${p.seriesName}|${day.date}`)
          html += `<div style="display:flex;justify-content:space-between;gap:16px"><span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${p.color};margin-right:6px"></span>${escapeHtml(p.seriesName)}</span><strong style="font-variant-numeric:tabular-nums">${p.value}${gap ? ` (${formatGap(gap)})` : ''}</strong></div>`
        }
        return html
      },
    },
    xAxis: {
      type: 'category',
      data: days.map((d) => (d.number === 0 ? 'P' : d.number !== null ? String(d.number) : d.date.slice(5))),
      name: 'Stage',
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: t.textMuted },
      axisTick: { show: false },
    },
    yAxis: { type: 'value', inverse: true, min: 1 }, // 1st at the top
    series: lines.map((l, i) => ({
      type: 'line',
      name: l.rider,
      data: l.points,
      connectNulls: false,
      symbolSize: 6,
      lineStyle: { width: 2, color: t.series[i] },
      itemStyle: { color: t.series[i] },
    })),
  }
}

export function gcSummary(results: RaceResult[]): string {
  const { lines } = gcLines(results)
  return `GC position after each stage for ${lines.length} riders: ${lines.map((l) => `${l.rider} ended ${last(l.points)}`).join(', ')}.`
}
