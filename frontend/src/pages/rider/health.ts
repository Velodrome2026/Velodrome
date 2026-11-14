import type { HealthCell, HealthKind, RiderHealth } from '../../api'
import type { ChartOption } from '../../charts/Chart'
import type { ChartTokens } from '../../charts/theme'
import { escapeHtml, formatDate, formatNumber, plural } from '../../lib/format'
import { seasonDates } from './questionnaire'

export const KIND_LABELS: Record<HealthKind, { one: string; many: string; row: string; stat: string }> = {
  illness: { one: 'illness', many: 'illnesses', row: 'Illness', stat: 'Illnesses' },
  injury: { one: 'injury', many: 'injuries', row: 'Injury', stat: 'Injuries' },
  crash: { one: 'crash', many: 'crashes', row: 'Crash', stat: 'Crashes' },
  equipment: { one: 'equipment issue', many: 'equipment issues', row: 'Equipment', stat: 'Equipment issues' },
}
export const KINDS: HealthKind[] = ['illness', 'injury', 'crash', 'equipment']

const ROW = 22
const TOP = 4
const AXIS = 24
const LABELS = 150 // same label room as the questionnaire grid, so the two line up
export const healthHeight = () => TOP + KINDS.length * ROW + AXIS

const line = (label: string, value: string) =>
  `<div style="display:flex;justify-content:space-between;gap:16px"><span>${label}</span><strong style="font-variant-numeric:tabular-nums">${value}</strong></div>`

function cellTooltip(cell: HealthCell, t: ChartTokens): string {
  let html = `<div style="margin-bottom:6px;font-weight:600">${KIND_LABELS[cell.kind].row}, ${formatDate(cell.date)}</div>`
  html += `<div style="max-width:280px;white-space:normal">${cell.items.map(escapeHtml).join(', ')}</div>`
  if (cell.severity !== null) html += line('Severity', `${formatNumber(cell.severity, 1)} / 10`)
  if (cell.disrupted !== null) html += line('Training disrupted', cell.disrupted ? 'Yes' : 'No')
  else if (cell.kind !== 'crash') html += `<div style="color:${t.textMuted}">Disruption not asked yet</div>`
  return html
}

/**
 * A season strip per kind, one column per day, on the same days as the questionnaire grid.
 * Illness and injury days are coloured by severity (grey mild → red worst); crashes and
 * equipment issues have no usable score and are drawn in one colour.
 */
export function healthOption(h: RiderHealth, t: ChartTokens): ChartOption {
  const dates = seasonDates(h.season)
  const index = new Map(dates.map((d, i) => [d, i]))
  const byKey = new Map(h.cells.map((c) => [`${c.date}|${c.kind}`, c]))
  const scored: [number, number, number][] = []
  const plain: [number, number, number][] = []
  for (const c of h.cells) {
    const x = index.get(c.date)
    if (x === undefined) continue
    const y = KINDS.indexOf(c.kind)
    if (c.severity !== null && (c.kind === 'illness' || c.kind === 'injury')) scored.push([x, y, c.severity])
    else plain.push([x, y, 0])
  }
  const shared = { type: 'heatmap', xAxisIndex: 0, yAxisIndex: 0, progressive: 0, emphasis: { itemStyle: { borderColor: t.text, borderWidth: 1 } } }
  return {
    animation: false,
    grid: { left: LABELS, right: 8, top: TOP, height: KINDS.length * ROW, containLabel: false },
    tooltip: {
      trigger: 'item',
      formatter: (p: { value: [number, number, number] }) => {
        const cell = byKey.get(`${dates[p.value[0]]}|${KINDS[p.value[1]]}`)
        return cell ? cellTooltip(cell, t) : ''
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: t.borderStrong } },
      splitLine: { show: false },
      axisLabel: {
        color: t.axis,
        interval: (n: number) => dates[n].endsWith('-01'),
        formatter: (v: string) => new Date(v).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
      },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: KINDS.map((k) => KIND_LABELS[k].row),
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: true, lineStyle: { color: t.grid } },
      axisLabel: { color: t.textMuted, fontSize: 12 },
    },
    // Heatmaps take their colour from a visual map: severity for the first layer, one colour for the second.
    visualMap: [
      { show: false, type: 'continuous', min: 0, max: 10, dimension: 2, seriesIndex: 0, inRange: { color: [t.scaleMid, t.scaleLow] } },
      { show: false, type: 'continuous', min: 0, max: 10, dimension: 2, seriesIndex: 1, inRange: { color: [t.neutral, t.neutral] } },
    ],
    series: [
      { ...shared, name: 'Severity', data: scored },
      { ...shared, name: 'Reported', data: plain },
    ],
  }
}

export function healthSummary(h: RiderHealth): string {
  const parts = KINDS.map((k) => {
    const n = h.counts[k].episodes
    return `${n} ${n === 1 ? KIND_LABELS[k].one : KIND_LABELS[k].many}`
  })
  return `Health in ${h.season}: ${parts.join(', ')}; training disrupted on ${plural(h.days_disrupted, 'day')}.`
}
