import type { CurvePoint, PowerCurve } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatDate, formatNumber } from '../../lib/format'

export type PowerUnit = 'wkg' | 'w'

export const DURATIONS = [5, 10, 12, 20, 30, 60, 120, 300, 360, 600, 720, 1200, 1800, 3600, 5400, 10800]

export const durationLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${s / 3600} h`)

export const valueOf = (p: CurvePoint | undefined, unit: PowerUnit) => (p ? (unit === 'wkg' ? p.wkg : p.watts) : null)

export const formatPower = (v: number | null, unit: PowerUnit) =>
  v === null ? '–' : unit === 'wkg' ? `${formatNumber(v, 2)} W/kg` : `${formatNumber(v)} W`

const byDuration = (points: CurvePoint[]) => new Map(points.map((p) => [p.seconds, p]))

function row(color: string, dashed: boolean, label: string, value: string) {
  const mark = dashed
    ? `border-top:2px dashed ${color};height:0`
    : `background:${color};height:3px`
  return (
    `<div style="display:flex;align-items:center;gap:8px;min-width:200px">` +
    `<span style="width:14px;border-radius:2px;${mark}"></span><span style="flex:1">${label}</span>` +
    `<strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`
  )
}

/**
 * This season's best per duration (rider colour), the season before (dashed, neutral) and, in W/kg,
 * the team's middle half (shaded) with its median (thin dashed). Durations are evenly spaced, as in
 * TrainingPeaks' mean-max view, so short efforts get the room they need.
 */
export function powerCurveOption(data: PowerCurve, unit: PowerUnit, t: ChartTokens): ChartOption {
  const labels = DURATIONS.map(durationLabel)
  const now = byDuration(data.season.points)
  const before = data.previous ? byDuration(data.previous.points) : null
  const team = new Map(data.team.map((b) => [b.seconds, b]))
  const showTeam = unit === 'wkg' && data.team.length > 0
  const thisName = String(data.season.season)
  const beforeName = data.previous ? String(data.previous.season) : ''

  const series: Record<string, unknown>[] = []
  if (showTeam) {
    series.push(
      {
        type: 'line', name: 'Team, middle half', stack: 'band', silent: true, symbol: 'none',
        data: DURATIONS.map((s) => team.get(s)?.p25_wkg ?? null), lineStyle: { opacity: 0 }, itemStyle: { color: t.bandStrong },
      },
      {
        type: 'line', name: 'Team, middle half', stack: 'band', silent: true, symbol: 'none',
        data: DURATIONS.map((s) => {
          const b = team.get(s)
          return b ? +(b.p75_wkg - b.p25_wkg).toFixed(2) : null
        }),
        lineStyle: { opacity: 0 }, areaStyle: { color: t.bandStrong }, itemStyle: { color: t.bandStrong },
      },
      {
        type: 'line', name: 'Team median', silent: true, symbol: 'none',
        data: DURATIONS.map((s) => team.get(s)?.p50_wkg ?? null),
        lineStyle: { color: t.axis, width: 1, type: [2, 3] }, itemStyle: { color: t.axis },
      },
    )
  }
  if (before) {
    series.push({
      type: 'line', name: beforeName, symbol: 'none', connectNulls: true,
      data: DURATIONS.map((s) => valueOf(before.get(s), unit)),
      lineStyle: { color: t.neutral, width: 1.5, type: 'dashed' }, itemStyle: { color: t.neutral },
    })
  }
  series.push({
    type: 'line', name: thisName, connectNulls: true, symbol: 'circle', symbolSize: 6, showSymbol: true,
    data: DURATIONS.map((s) => valueOf(now.get(s), unit)),
    lineStyle: { color: t.series[0], width: 2.5 }, itemStyle: { color: t.series[0] }, z: 5,
    cursor: 'pointer',
  })

  return {
    legend: { data: [thisName, ...(before ? [beforeName] : []), ...(showTeam ? ['Team, middle half', 'Team median'] : [])] },
    grid: { top: 36 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { dataIndex: number }[]) => {
        const seconds = DURATIONS[params[0]?.dataIndex ?? 0]
        const p = now.get(seconds)
        let html = `<div style="margin-bottom:6px;font-weight:600">Best ${durationLabel(seconds)}</div>`
        html += row(t.series[0], false, thisName, formatPower(valueOf(p, unit), unit))
        if (p) html += `<div style="color:${t.textMuted};margin:2px 0 4px 22px">${formatDate(p.date)}</div>`
        if (before) html += row(t.neutral, true, beforeName, formatPower(valueOf(before.get(seconds), unit), unit))
        const b = team.get(seconds)
        if (showTeam && b) html += row(t.bandStrong, false, 'Team, middle half', `${formatNumber(b.p25_wkg, 2)}–${formatNumber(b.p75_wkg, 2)}`)
        if (p) html += `<div style="color:${t.textMuted};margin-top:6px">Click to open that ride</div>`
        return html
      },
    },
    xAxis: { type: 'category', data: labels, boundaryGap: false, axisLabel: { hideOverlap: true } },
    yAxis: {
      type: 'value', scale: true, splitNumber: 4,
      // Whole numbers on the axis; exact values are in the tooltip and the table.
      axisLabel: { formatter: (v: number) => formatNumber(v, Number.isInteger(v) ? 0 : 1) },
      minInterval: 1,
    },
    // The rider's line is drawn last so it sits on top; its points are what clicks open.
    series: series.map((s) => ({ ...s, emphasis: { disabled: true } })),
  }
}

export function powerCurveSummary(data: PowerCurve, unit: PowerUnit): string {
  const points = data.season.points
  if (!points.length) return `No power curve for ${data.season.season}.`
  const pick = (s: number) => points.find((p) => p.seconds === s)
  const parts = [5, 60, 1200, 3600]
    .map((s) => [s, pick(s)] as const)
    .filter(([, p]) => p)
    .map(([s, p]) => `${durationLabel(s)} ${formatPower(valueOf(p, unit), unit)}`)
  return `Power curve, ${data.season.season} season bests: ${parts.join(', ')}.`
}
