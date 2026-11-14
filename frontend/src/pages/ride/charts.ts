import type { RidePoint } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { formatNumber } from '../../lib/format'

export type ChannelKey = 'power' | 'heart_rate' | 'cadence' | 'speed_kmh' | 'altitude_m' | 'left_pct'

export type Channel = { key: ChannelKey; label: string; unit: string; decimals: number; area?: boolean; centre?: number }

/** The minute channels, top to bottom. Altitude last-but-one so the shape of the course sits under the effort. */
export const CHANNELS: Channel[] = [
  { key: 'power', label: 'Power', unit: 'W', decimals: 0 },
  { key: 'heart_rate', label: 'Heart rate', unit: 'bpm', decimals: 0 },
  { key: 'cadence', label: 'Cadence', unit: 'rpm', decimals: 0 },
  { key: 'speed_kmh', label: 'Speed', unit: 'km/h', decimals: 1 },
  { key: 'altitude_m', label: 'Altitude', unit: 'm', decimals: 0, area: true },
  { key: 'left_pct', label: 'Left leg share', unit: '%', decimals: 1, centre: 50 },
]

export const presentChannels = (points: RidePoint[]) => CHANNELS.filter((c) => points.some((p) => p[c.key] !== null))

/** "1:05" for 65 minutes. */
export function clock(minute: number): string {
  const total = Math.round(minute)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const ROW = 64 // plot height per channel
const GAP = 30 // room for the channel name above each plot
const TOP = 22
const BOTTOM = 64 // time labels and the zoom slider

export const stackHeight = (rows: number) => TOP + rows * ROW + (rows - 1) * GAP + BOTTOM

/**
 * One ECharts instance, one grid per channel, all on the same minute axis. Hovering any row shows
 * the same minute on every row (axisPointer link); the slider zooms all rows together.
 */
export function stackOption(points: RidePoint[], channels: Channel[], t: ChartTokens): ChartOption {
  const minutes = points.map((p) => clock(p.minute))
  const last = channels.length - 1
  const grids = channels.map((_, i) => ({
    left: 56,
    right: 16,
    top: TOP + i * (ROW + GAP),
    height: ROW,
    containLabel: false,
  }))

  return {
    animation: false,
    grid: grids,
    axisPointer: {
      link: [{ xAxisIndex: 'all' }],
      lineStyle: { color: t.accent, width: 1 },
      label: { show: false },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line' },
      formatter: (params: { dataIndex: number }[]) => {
        const p = points[params[0]?.dataIndex ?? 0]
        if (!p) return ''
        const rows = channels
          .map((c) => {
            const v = p[c.key]
            const text = v === null ? '–' : `${formatNumber(v, c.decimals)} ${c.unit}`
            return `<div style="display:flex;justify-content:space-between;gap:16px"><span>${c.label}</span><strong style="font-variant-numeric:tabular-nums">${text}</strong></div>`
          })
          .join('')
        const at = p.distance_km !== null ? `, ${formatNumber(p.distance_km, 1)} km` : ''
        return `<div style="margin-bottom:6px;font-weight:600">${clock(p.minute)}${at}</div>${rows}`
      },
    },
    xAxis: channels.map((_, i) => ({
      type: 'category',
      gridIndex: i,
      data: minutes,
      boundaryGap: false,
      axisLine: { show: true, lineStyle: { color: t.borderStrong } },
      axisTick: { show: false },
      axisLabel: { show: i === last, color: t.axis, hideOverlap: true },
      splitLine: { show: false },
    })),
    yAxis: channels.map((c, i) => ({
      type: 'value',
      gridIndex: i,
      name: `${c.label} (${c.unit})`,
      nameLocation: 'end',
      nameGap: 8,
      nameTextStyle: { align: 'left', color: t.textMuted, fontSize: 12, fontWeight: 500, padding: [0, 0, 0, -56] },
      scale: c.key !== 'power' && c.key !== 'cadence',
      splitNumber: 2,
      axisLabel: { color: t.axis, fontSize: 11, formatter: (v: number) => formatNumber(v) },
      splitLine: { lineStyle: { color: t.grid } },
    })),
    dataZoom: [
      {
        type: 'slider',
        xAxisIndex: channels.map((_, i) => i),
        bottom: 6,
        height: 18,
        borderColor: t.border,
        fillerColor: t.band,
        handleStyle: { color: t.surface, borderColor: t.borderStrong },
        moveHandleStyle: { color: t.borderStrong },
        textStyle: { color: t.axis, fontSize: 11 },
        labelFormatter: (index: number) => minutes[index] ?? '',
        brushSelect: false,
      },
    ],
    series: channels.map((c, i) => ({
      type: 'line',
      name: c.label,
      xAxisIndex: i,
      yAxisIndex: i,
      data: points.map((p) => p[c.key]),
      showSymbol: false,
      connectNulls: false,
      lineStyle: { color: t.neutral, width: 1.5 },
      itemStyle: { color: t.accent },
      emphasis: { disabled: true },
      ...(c.area ? { areaStyle: { color: t.bandStrong } } : {}),
      ...(c.centre !== undefined
        ? {
            markLine: {
              silent: true,
              symbol: 'none',
              label: { show: false },
              lineStyle: { color: t.borderStrong, type: 'dashed', width: 1 },
              data: [{ yAxis: c.centre }],
            },
          }
        : {}),
    })),
  }
}

export function stackSummary(points: RidePoint[], channels: Channel[]): string {
  const minutes = Math.round(points[points.length - 1]?.minute ?? 0)
  const parts = channels.map((c) => {
    const values = points.map((p) => p[c.key]).filter((v): v is number => v !== null)
    const avg = values.reduce((a, b) => a + b, 0) / values.length
    return `${c.label.toLowerCase()} averaging ${formatNumber(avg, c.decimals)} ${c.unit}`
  })
  return `Minute-by-minute data over ${clock(minutes)}: ${parts.join(', ')}. Use the arrow keys to step through the minutes.`
}
